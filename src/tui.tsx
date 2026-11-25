import { Plugin, usePlugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import { Show, createEffect, createSignal, onCleanup, untrack } from "solid-js"
import { displayText, fingerprint, parseReport, preparePrompt } from "./review"
import type { FileDiff, Report, SortMode } from "./review"
import { generateInProject } from "./generate"
import { ReviewStream } from "./stream"

const PANEL = "guided-review.walkthrough"
const sortLabels = { guided: "Lesereihenfolge", path: "Dateipfad", impact: "Änderungsumfang" }
type DiffMode = "working" | "branch" | "committed"
const modeLabels: Record<DiffMode, string> = {
  working: "HEAD → Arbeitskopie",
  branch: "Merge-Base → Arbeitskopie",
  committed: "Merge-Base → HEAD",
}

function ReviewView(props: { panel?: PanelInput; close?: () => void }) {
  const ctx = usePlugin()
  const [prefs, savePrefs] = ctx.storage.store<{ sort: SortMode }>("preferences", { initial: { sort: "guided" } })
  const [files, setFiles] = createSignal<FileDiff[]>([])
  const [report, setReport] = createSignal<Report>()
  const [busy, setBusy] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")
  const [notice, setNotice] = createSignal("")
  const [snapshot, setSnapshot] = createSignal("")
  const [mode, setMode] = createSignal<DiffMode>("working")
  const [base, setBase] = createSignal<string>()
  let loadController: AbortController | undefined
  let generationController: AbortController | undefined
  let selectionController: AbortController | undefined
  let disposed = false
  const location = () => {
    const session = props.panel ? ctx.data.session.get(props.panel.sessionID) : undefined
    return session ? { directory: session.location.directory } : ctx.location ?? ctx.data.location.default()
  }
  const readDiffs = async (signal: AbortSignal) => {
    const response = await ctx.client.vcs.diff({ location: location(), mode: mode(),
      ...(mode() !== "working" && base() ? { base: base() } : {}), context: 3, untracked: "files" }, { signal })
    return [...response.data]
  }

  async function refresh() {
    loadController?.abort()
    generationController?.abort()
    setBusy(false)
    const controller = loadController = new AbortController()
    setLoading(true)
    setError("")
    try {
      const next = await readDiffs(controller.signal)
      const hash = await fingerprint(next)
      if (controller.signal.aborted || disposed) return
      if (snapshot() && snapshot() !== hash) {
        setReport(undefined)
        setNotice("Änderungsstand aktualisiert. Alte KI-Summaries wurden verworfen.")
      }
      setSnapshot(hash)
      setFiles(next)
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) setError(errorMessage(cause))
    } finally {
      if (loadController === controller && !disposed) setLoading(false)
    }
  }

  async function generate() {
    if (busy() || loading()) return
    const initialHash = snapshot()
    const initialSession = props.panel?.sessionID
    let prepared: ReturnType<typeof preparePrompt>
    try {
      prepared = preparePrompt(files(), typeof ctx.options.language === "string" ? ctx.options.language : "Deutsch")
    } catch (cause) {
      setError(errorMessage(cause))
      return
    }
    if (!prepared.hunks.length) { setError("Keine vollständigen, geeigneten Code-Stellen für die KI-Generierung vorhanden."); return }
    setBusy(true)
    const controller = generationController = new AbortController()
    try {
      let model = ctx.ui.model.current()
      if (!model) {
        const response = await ctx.client.model.default({ location: location() }, { signal: controller.signal })
        if (response.data) model = { providerID: response.data.providerID, modelID: response.data.id }
      }
      if (controller.signal.aborted || disposed) return
      if (!model) throw new Error("Kein Modell verfügbar. Bitte ein Default-Modell in OpenCode konfigurieren.")
      const confirmed = await ctx.ui.dialog.confirm({
        title: "KI-Walkthrough generieren?",
        message: `${prepared.hunks.length} Code-Stellen aus ${prepared.included.length} Dateien werden an ${model.providerID}/${model.modelID} gesendet. Das verursacht Modellkosten. Eine temporäre Projekt-Session wird erstellt und anschließend gelöscht; keine bestehende Chat-Historie wird übertragen. Konfigurierte Projekt-/Agent-Anweisungen können mitgesendet werden. ${prepared.excluded} Dateien ausgeschlossen, ${prepared.incomplete} Datei-Diffs unvollständig. Bekannte Secret-Dateinamen sind ausgeschlossen; Secrets in anderen Dateien werden nicht automatisch erkannt.`,
        label: { confirm: "Generieren", cancel: "Abbrechen" },
      })
      if (!confirmed || controller.signal.aborted || disposed) return
      setError("")
      const directory = location().directory
      if (!directory) throw new Error("Kein Projektverzeichnis für die Generierung verfügbar.")
      const response = await generateInProject(ctx.client, directory,
        { providerID: model.providerID, id: model.modelID, variant: model.variant },
        prepared.prompt, controller.signal)
      const nextReport = parseReport(response.text, prepared.included, prepared.hunks)
      // Re-read the worktree: never show a completed summary against a newer diff.
      const current = await readDiffs(controller.signal)
      const hash = await fingerprint(current)
      if (controller.signal.aborted || disposed || props.panel?.sessionID !== initialSession) return
      if (hash !== initialHash) {
        setFiles(current)
        setSnapshot(hash)
        setReport(undefined)
        setNotice("Dateien haben sich während der Generierung geändert. Bitte erneut generieren.")
        return
      }
      setReport(nextReport)
      setNotice(`KI-Walkthrough · ${nextReport.steps.length} Aspekte · ${nextReport.steps.reduce((count, step) => count + step.hunks.length, 0)}/${prepared.hunks.length} gesendete Code-Stellen erklärt`)
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) setError(errorMessage(cause))
    } finally {
      if (generationController === controller && !disposed) setBusy(false)
    }
  }

  function cycleSort() {
    const modes: SortMode[] = ["guided", "path", "impact"]
    void savePrefs((draft) => { draft.sort = modes[(modes.indexOf(draft.sort) + 1) % modes.length] })
      .catch((cause) => setError(errorMessage(cause)))
  }

  function comparisonChanged() {
    setReport(undefined)
    setSnapshot("")
    setFiles([])
    setNotice("Vergleich geändert. KI-Summaries wurden zurückgesetzt.")
    void refresh()
  }

  async function chooseMode() {
    selectionController?.abort()
    const controller = selectionController = new AbortController()
    try {
      const value = await ctx.ui.dialog.select<DiffMode>({
        title: "Diff-Umfang", current: mode(), options: [
          { title: "Arbeitskopie", value: "working", description: "HEAD → staged, unstaged und neue Dateien" },
          { title: "Branch + lokale Änderungen", value: "branch", description: "Merge-Base der gewählten Base → Arbeitskopie" },
          { title: "Nur Branch-Commits", value: "committed", description: "Merge-Base der gewählten Base → HEAD" },
        ],
      })
      if (!value || controller.signal.aborted || disposed || value === mode()) return
      setMode(value)
      comparisonChanged()
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) setError(errorMessage(cause))
    }
  }

  async function chooseBase() {
    selectionController?.abort()
    const controller = selectionController = new AbortController()
    try {
      // A failed branch list must not prevent entering a ref manually.
      const [info, branches] = await Promise.allSettled([
        ctx.client.vcs.get({ location: location() }, { signal: controller.signal }),
        ctx.client.vcs.branch.list({ location: location(), limit: 200 }, { signal: controller.signal }),
      ])
      if (controller.signal.aborted || disposed) return
      const defaultBranch = info.status === "fulfilled" ? info.value.data.branch.default : undefined
      const refs = branches.status === "fulfilled" ? branches.value.data : []
      const options = [
        { title: "Repository-Base automatisch", value: "auto", description: "OpenCodes Repository-Vergleich verwenden" },
        { title: "Ref manuell eingeben …", value: "manual", description: "Branch, Tag oder Commit, z. B. origin/main" },
        ...[...new Set([...(defaultBranch ? [defaultBranch] : []), ...refs])].map((ref) => ({
          title: displayText(ref), value: `ref:${ref}`, description: ref === defaultBranch ? "Default-Branch" : "Branch",
        })),
      ]
      const value = await ctx.ui.dialog.select({ title: "Vergleichs-Base", current: base() ? `ref:${base()}` : "auto", options })
      if (!value || controller.signal.aborted || disposed) return
      let ref: string | undefined
      if (value === "manual") {
        const input = await ctx.ui.dialog.prompt({ title: "Base-Ref", placeholder: "origin/main" })
        if (!input?.trim() || controller.signal.aborted || disposed) return
        ref = input.trim()
      } else if (value.startsWith("ref:")) ref = value.slice(4)
      if (ref === base() && mode() !== "working") return
      setBase(ref)
      if (mode() === "working") setMode("branch")
      comparisonChanged()
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) setError(errorMessage(cause))
    }
  }

  createEffect(() => {
    props.panel?.sessionID
    location().directory
    selectionController?.abort()
    setReport(undefined)
    setSnapshot("")
    setFiles([])
    setNotice("")
    setMode("working")
    setBase(undefined)
    untrack(() => { void refresh() })
  })
  onCleanup(() => {
    disposed = true
    loadController?.abort()
    generationController?.abort()
    selectionController?.abort()
  })
  ctx.keymap.layer(() => ({
    commands: [
      { id: "guided-review.sort", bind: "s", run: cycleSort },
      { id: "guided-review.refresh", bind: "r", run: refresh },
      { id: "guided-review.generate", bind: "g", run: generate },
      { id: "guided-review.mode", bind: "d", run: chooseMode },
      { id: "guided-review.base", bind: "b", run: chooseBase },
      { id: "guided-review.fullscreen", bind: "f", run: () => props.panel?.toggleFullscreen() },
      { id: "guided-review.close", bind: "escape", run: () => props.panel ? props.panel.close() : props.close?.() },
    ],
  }))

  return (
    <box flexDirection="column" flexGrow={1} padding={1} onMouseDown={() => props.panel?.focus()}>
      <box flexDirection="column" flexShrink={0}>
        <text height={1} fg={ctx.theme.text.base} content={`Guided Review · ${files().length} Dateien · ${sortLabels[prefs.sort]}`} />
        <text fg={ctx.theme.text.base}>↑↓ Scrollen · n/p Aspekt · Enter Code · e Alles aufklappen · Leertaste Gelesen</text>
        <text fg={ctx.theme.text.base}>g Walkthrough · r Aktualisieren · d Umfang · b Base · s Rohdiff-Sortierung · Esc Zurück</text>
        <Show when={props.panel}><text>f Fullscreen / Seitenpanel</text></Show>
        <text content={`${modeLabels[mode()]}${mode() === "working" ? " inkl. untracked" : ` · Base: ${displayText(base() ?? "Repository automatisch")}`} · r neu laden`} />
        <Show when={loading()}><text>Diffs werden geladen …</text></Show>
        <Show when={busy()}><text>KI-Walkthrough wird vorbereitet / generiert …</text></Show>
        <Show when={error()}><text fg="red">{error()}</text></Show>
        <Show when={notice()}><text>{notice()}</text></Show>
      </box>
      <ReviewStream files={files()} report={report()} sort={prefs.sort} snapshot={snapshot()} />
    </box>
  )
}

function errorMessage(cause: unknown): string {
  return displayText(cause instanceof Error ? cause.message : String(cause)).slice(0, 1000)
}

export default Plugin.define({
  id: "guided-review",
  setup(ctx) {
    ctx.ui.router.register({ name: "review", render: () => (
      <ReviewView close={() => ctx.ui.router.navigate({ type: "home" })} />
    ) })
    ctx.ui.slot({ append: "session.panel", render: (panel) => (
      <Show when={panel.name === PANEL}><ReviewView panel={panel} /></Show>
    ) })
    ctx.ui.slot({ append: "app", render: () => {
      ctx.keymap.layer(() => ({ mode: "global", commands: [{
        id: "guided-review.open",
        title: "Guided Review öffnen",
        group: "Review",
        palette: true,
        slash: { name: "review" },
        run: () => {
          if (!ctx.ui.panel.open(PANEL, { presentation: "fullscreen" })) {
            ctx.ui.router.navigate({ type: "plugin", name: "review" })
          }
        },
      }] }))
      return null
    } })
  },
})
