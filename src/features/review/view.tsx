import { usePlugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { fingerprint } from "../diff/model"
import type { FileDiff } from "../diff/model"
import { preparePrompt } from "../walkthrough/analysis"
import type { Report } from "../walkthrough/model"
import type { SortMode } from "./ordering"
import { displayText } from "../../shared/text"
import { generateInProject } from "../walkthrough/generate"
import { ReviewStream } from "./stream"
import { generateWalkthrough } from "../walkthrough/walkthrough"
import { TextAttributes } from "@opentui/core"
import { reviewColors } from "../../shared/ui/appearance"
import { RunningStatus } from "../../shared/ui/spinner"

const sortLabels = { guided: "Lesereihenfolge", path: "Dateipfad", impact: "Änderungsumfang" }
type DiffMode = "working" | "branch" | "committed"
const modeLabels: Record<DiffMode, string> = {
  working: "HEAD → Arbeitskopie",
  branch: "Merge-Base → Arbeitskopie",
  committed: "Merge-Base → HEAD",
}

export function ReviewView(props: { panel?: PanelInput; close?: () => void }) {
  const ctx = usePlugin()
  const colors = () => reviewColors(ctx.theme)
  const [prefs, savePrefs] = ctx.storage.store<{ sort: SortMode }>("preferences", { initial: { sort: "guided" } })
  const [files, setFiles] = createSignal<FileDiff[]>([])
  const [report, setReport] = createSignal<Report>()
  // The diff a report was generated from, so it stays readable while the worktree changes.
  const [reportBasis, setReportBasis] = createSignal<{ snapshot: string; files: FileDiff[] }>()
  const [provisional, setProvisional] = createSignal(false)
  const [reviewRevision, setReviewRevision] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [progress, setProgress] = createSignal("")
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")
  const [notice, setNotice] = createSignal("")
  // snapshot is the loaded diff, diskSnapshot the latest known state of the worktree.
  const [snapshot, setSnapshot] = createSignal("")
  const [diskSnapshot, setDiskSnapshot] = createSignal("")
  const [mode, setMode] = createSignal<DiffMode>("working")
  const [base, setBase] = createSignal<string>()
  // Cleared together with the report. Reading report() here would reset the stream on every partial result.
  const clearReport = () => {
    setReport(undefined)
    setReportBasis(undefined)
  }
  const changedOnDisk = () => !!diskSnapshot() && diskSnapshot() !== snapshot()
  const outdated = () => {
    const basis = reportBasis()
    return !!report() && !!basis && !!diskSnapshot() && basis.snapshot !== diskSnapshot()
  }
  const staleNotice = () => {
    if (changedOnDisk()) return `Dateien haben sich geändert · r neu laden${report() ? " · g neu generieren" : ""}`
    if (outdated()) return "Walkthrough basiert auf einem älteren Diff-Stand · g neu generieren"
    return ""
  }
  let loadController: AbortController | undefined
  let generationController: AbortController | undefined
  let selectionController: AbortController | undefined
  let diskController: AbortController | undefined
  let diskTimer: ReturnType<typeof setTimeout> | undefined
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

  async function checkDisk() {
    diskController?.abort()
    const controller = diskController = new AbortController()
    try {
      const hash = await fingerprint(await readDiffs(controller.signal))
      if (!controller.signal.aborted && !disposed) setDiskSnapshot(hash)
    } catch {
      // The next file event or an explicit reload checks again.
    }
  }

  function scheduleDiskCheck() {
    clearTimeout(diskTimer)
    diskTimer = setTimeout(() => void checkDisk(), 400)
  }

  async function refresh() {
    loadController?.abort()
    generationController?.abort()
    diskController?.abort()
    clearTimeout(diskTimer)
    if (provisional()) {
      clearReport()
      setProvisional(false)
      setNotice("Generierung abgebrochen. Vorläufige Teilanalysen wurden verworfen.")
    }
    setBusy(false)
    setProgress("")
    const controller = loadController = new AbortController()
    setLoading(true)
    setError("")
    try {
      const next = await readDiffs(controller.signal)
      const hash = await fingerprint(next)
      if (controller.signal.aborted || disposed) return
      setSnapshot(hash)
      setDiskSnapshot(hash)
      setFiles(next)
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) setError(errorMessage(cause))
    } finally {
      if (loadController === controller && !disposed) setLoading(false)
    }
  }

  async function generate() {
    if (busy() || loading()) return
    if (changedOnDisk()) await refresh()
    const initialHash = snapshot()
    const basisFiles = files()
    const initialSession = props.panel?.sessionID
    let prepared: ReturnType<typeof preparePrompt>
    try {
      prepared = preparePrompt(basisFiles, typeof ctx.options.language === "string" ? ctx.options.language : "Deutsch")
    } catch (cause) {
      setError(errorMessage(cause))
      return
    }
    if (!prepared.hunks.length) { setError("Keine vollständigen, geeigneten Code-Stellen für die KI-Generierung vorhanden."); return }
    setBusy(true)
    setProgress("Modell und Generierungsplan vorbereiten …")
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
        message: `${prepared.hunks.length} Code-Stellen aus ${prepared.included.length} Dateien werden an ${model.providerID}/${model.modelID} gesendet. ${prepared.batches.length} Code-Analyse-Request(s)${prepared.batches.length > 1 ? " plus zusätzliche Zusammenführungs-Requests (bis zu 3 Ebenen)" : ""}, nacheinander. ${prepared.splitHunks} große Hunks werden verlustfrei in Teilstücke aufgeteilt. Jeder Request verursacht Modellkosten und nutzt eine temporäre Projekt-Session, die anschließend gelöscht wird; keine bestehende Chat-Historie wird übertragen. Konfigurierte Projekt-/Agent-Anweisungen können mitgesendet werden. ${prepared.excluded} Dateien ausgeschlossen, ${prepared.incomplete} Datei-Diffs unvollständig. Bekannte Secret-Dateinamen sind ausgeschlossen; Secrets in anderen Dateien werden nicht automatisch erkannt.`,
        label: { confirm: "Generieren", cancel: "Abbrechen" },
      })
      if (!confirmed || controller.signal.aborted || disposed) return
      setError("")
      const directory = location().directory
      if (!directory) throw new Error("Kein Projektverzeichnis für die Generierung verfügbar.")
      const chosenModel = { providerID: model.providerID, id: model.modelID, variant: model.variant }
      clearReport()
      setNotice("")
      setReviewRevision((value) => value + 1)
      const result = await generateWalkthrough(prepared,
        (prompt) => generateInProject(ctx.client, directory, chosenModel, prompt, controller.signal),
        controller.signal, (message) => {
          if (!controller.signal.aborted && !disposed) setProgress(displayText(message).slice(0, 500))
        }, (partialReport) => {
          if (controller.signal.aborted || disposed || generationController !== controller
            || props.panel?.sessionID !== initialSession) return
          setProvisional(true)
          setReportBasis((basis) => basis?.snapshot === initialHash ? basis : { snapshot: initialHash, files: basisFiles })
          setReport(partialReport)
        })
      const nextReport = result.report
      setProgress("Änderungsstand prüfen …")
      // A changed diff only marks the finished report as outdated; it stays readable.
      const current = await readDiffs(controller.signal)
      const hash = await fingerprint(current)
      if (controller.signal.aborted || disposed || props.panel?.sessionID !== initialSession) return
      setDiskSnapshot(hash)
      setReportBasis((basis) => basis?.snapshot === initialHash ? basis : { snapshot: initialHash, files: basisFiles })
      setReport(nextReport)
      setProvisional(false)
      setNotice(`${result.combined ? "KI-Walkthrough" : "Teilanalysen ohne gemeinsame KI-Zusammenführung"} · ${result.requests} Requests · ${nextReport.steps.length} Aspekte · ${nextReport.steps.reduce((count, step) => count + step.hunks.length, 0)}/${prepared.hunks.length} gesendete Code-Stellen erklärt`)
    } catch (cause) {
      if (!controller.signal.aborted && !disposed) {
        if (provisional()) {
          clearReport()
          setProvisional(false)
          setNotice("Generierung fehlgeschlagen. Vorläufige Teilanalysen wurden verworfen.")
        }
        setError(errorMessage(cause))
      }
    } finally {
      if (generationController === controller && !disposed) {
        setBusy(false)
        setProgress("")
      }
    }
  }

  function cycleSort() {
    const modes: SortMode[] = ["guided", "path", "impact"]
    void savePrefs((draft) => { draft.sort = modes[(modes.indexOf(draft.sort) + 1) % modes.length] })
      .catch((cause) => setError(errorMessage(cause)))
  }

  function comparisonChanged() {
    clearReport()
    setSnapshot("")
    setDiskSnapshot("")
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

  // Only a real change of session or directory resets the review. Session updates such as a sent prompt do not.
  const scope = createMemo(() => `${props.panel?.sessionID ?? ""}\n${location().directory ?? ""}`)
  createEffect(() => {
    scope()
    selectionController?.abort()
    clearReport()
    setSnapshot("")
    setDiskSnapshot("")
    setFiles([])
    setNotice("")
    setMode("working")
    setBase(undefined)
    untrack(() => { void refresh() })
  })
  const unsubscribe = ctx.data.on("filesystem.changed", () => {
    if (!disposed) scheduleDiskCheck()
  })
  onCleanup(() => {
    disposed = true
    unsubscribe()
    clearTimeout(diskTimer)
    diskController?.abort()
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
    <box flexDirection="column" flexGrow={1} minHeight={0} padding={1} backgroundColor={colors().background} onMouseDown={() => props.panel?.focus()}>
      <box flexDirection="column" flexShrink={0} marginBottom={1} paddingX={2}
        backgroundColor={colors().card} border={["left"]} borderColor={colors().accent}>
        <text fg={colors().accent} attributes={TextAttributes.BOLD}
          content={`Guided Review · ${files().length} Dateien · ${sortLabels[prefs.sort]}`} />
        <text fg={colors().muted} content={`${modeLabels[mode()]}${mode() === "working" ? " inkl. untracked" : ` · Base: ${displayText(base() ?? "Repository automatisch")}`} · r neu laden`} />
        <Show when={staleNotice()}><text fg={colors().warning} bg={colors().warningBackground}>{staleNotice()}</text></Show>
        <Show when={loading()}><RunningStatus label="Diffs werden geladen …" /></Show>
        <Show when={busy()}><RunningStatus label="KI-Walkthrough läuft" message={progress()} /></Show>
        <Show when={provisional()}><text fg={colors().warning} bg={colors().warningBackground}>Vorläufige Teilanalysen · weitere Ergebnisse folgen; Diff-Stand wird am Ende geprüft.</text></Show>
        <Show when={error()}><text fg={colors().error} bg={colors().errorBackground}>{error()}</text></Show>
        <Show when={notice()}><text fg={colors().info} bg={colors().infoBackground}>{notice()}</text></Show>
      </box>
      <ReviewStream files={reportBasis()?.files ?? files()} report={report()} sort={prefs.sort} snapshot={reportBasis()?.snapshot ?? snapshot()} reviewRevision={reviewRevision()} />
      <box flexDirection="column" flexShrink={0} marginTop={1} paddingX={1} backgroundColor={colors().card}>
        <text fg={colors().muted}><b>↑↓</b> Scrollen · <b>n/p</b> Aspekt · <b>Enter</b> Code · <b>e</b> Alles aufklappen · <b>Leertaste</b> Gelesen</text>
        <text fg={colors().muted}><b>g</b> Walkthrough · <b>r</b> Aktualisieren · <b>d</b> Umfang · <b>b</b> Base · <b>s</b> Sortierung · <b>Esc</b> Zurück</text>
        <Show when={props.panel}><text fg={colors().muted}>f Fullscreen / Seitenpanel</text></Show>
      </box>
    </box>
  )
}

function errorMessage(cause: unknown): string {
  return displayText(cause instanceof Error ? cause.message : String(cause)).slice(0, 1000)
}
