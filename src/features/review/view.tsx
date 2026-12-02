import { usePlugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import { Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { fingerprint, indexHunks } from "../diff/model"
import type { FileDiff, Hunk } from "../diff/model"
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
import { annotationAnchor, annotationStale, reviewMessage, sameEvidence } from "./annotations"
import type { Annotation } from "./annotations"
import { sendFeedback } from "./feedback"
import { FeedbackPreview } from "./feedback-preview"
import { CommentEditor } from "./comment-editor"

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
  const [collection, updateCollection] = ctx.storage.memory<{ scopes: Record<string, Annotation[]> }>("annotations", { initial: { scopes: {} } })
  const [sending, setSending] = createSignal(false)
  const [editing, setEditing] = createSignal<Annotation>()
  const [commentText, setCommentText] = createSignal("")
  let editingKey = ""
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
  let previewOpen = false
  const location = () => {
    const session = props.panel ? ctx.data.session.get(props.panel.sessionID) : undefined
    return session ? { directory: session.location.directory } : ctx.location ?? ctx.data.location.default()
  }
  const readDiffs = async (signal: AbortSignal) => {
    const response = await ctx.client.vcs.diff({ location: location(), mode: mode(),
      ...(mode() !== "working" && base() ? { base: base() } : {}), context: 3, untracked: "files" }, { signal })
    return [...response.data]
  }
  const collectionKey = () => `${props.panel?.sessionID ?? ""}\n${location().directory ?? ""}`
  const annotations = () => collection.scopes[collectionKey()] ?? []
  const comparison = () => JSON.stringify({ mode: mode(), base: mode() === "working" ? undefined : base() })

  function annotate(hunk: Hunk) {
    if (sending() || disposed) return
    if (editing()) return
    editingKey = collectionKey()
    setCommentText("")
    setEditing({ id: crypto.randomUUID(), hunk: { ...hunk }, comment: "",
      snapshot: reportBasis()?.snapshot ?? snapshot(), comparison: comparison() })
  }

  function editAnnotation(note: Annotation) {
    if (sending() || editing() || disposed) return
    editingKey = collectionKey()
    setCommentText(note.comment)
    setEditing({ ...note, hunk: { ...note.hunk } })
  }

  function removeAnnotation(note: Annotation) {
    if (sending() || editing() || disposed) return
    const key = collectionKey()
    updateCollection((draft) => { draft.scopes[key] = (draft.scopes[key] ?? []).filter((entry) => entry.id !== note.id) })
  }

  function cancelComment() {
    setEditing(undefined)
    props.panel?.focus()
  }

  function saveComment(comment: string) {
    const note = editing()
    if (!note || disposed || editingKey !== collectionKey() || !comment.trim()) return
    updateCollection((draft) => {
      const notes = draft.scopes[editingKey] ??= []
      const index = notes.findIndex((entry) => entry.id === note.id)
      const saved = { ...note, comment: comment.trim() }
      if (index < 0) notes.push(saved)
      else notes[index] = saved
    })
    cancelComment()
  }

  const editor = createMemo(() => {
    const annotation = editing()
    return annotation ? { annotation, save: saveComment, cancel: cancelComment,
      get value() { return commentText() }, change: setCommentText } : undefined
  })
  const editorInStream = () => {
    const note = editing()
    return !!note && indexHunks(reportBasis()?.files ?? files()).some((hunk) => sameEvidence(note.hunk, hunk))
  }

  async function manageAnnotations() {
    if (sending() || editing()) return
    const key = collectionKey()
    selectionController?.abort()
    const controller = selectionController = new AbortController()
    const valid = () => !disposed && !controller.signal.aborted && key === collectionKey()
    try {
      const id = await ctx.ui.dialog.select({ title: `Kommentare · ${annotations().length}`, options: [
        { title: "Kommentare an Agent übergeben …", value: "send", disabled: !annotations().length },
        ...annotations().map((note) => ({ title: displayText(note.hunk.file), value: note.id,
          description: displayText(`${annotationAnchor(note)} · ${note.comment}`), footer: annotationStale(note, files(), comparison()) || changedOnDisk() ? "Möglicherweise veraltet · Original-Code bleibt erhalten" : "Original-Code verankert" })),
      ] })
      if (!id || !valid()) return
      if (id === "send") { await handoff(); return }
      const note = annotations().find((note) => note.id === id)
      if (!note) return
      const action = await ctx.ui.dialog.select({ title: "Kommentar", options: [
        { title: "Bearbeiten", value: "edit", description: displayText(note.comment) },
        { title: "Entfernen", value: "delete" },
      ] })
      if (!action || !valid()) return
      if (action === "delete") removeAnnotation(note)
      else editAnnotation(note)
    } catch (cause) { if (valid()) setError(errorMessage(cause)) }
  }

  async function handoff() {
    if (sending() || editing() || !annotations().length) return
    setSending(true)
    setError("")
    const key = collectionKey(), source = comparison(), directory = location().directory
    const notes = annotations().map((note) => ({ ...note, hunk: { ...note.hunk } }))
    selectionController?.abort()
    const controller = selectionController = new AbortController()
    const valid = () => !disposed && !controller.signal.aborted && key === collectionKey() && source === comparison()
    try {
      if (!directory) throw new Error("Kein Projektverzeichnis für die Review-Session verfügbar.")
      const target = await ctx.ui.dialog.select({ title: "Review-Ziel", current: props.panel ? "current" : "new", options: [
        { title: "Aktuelle Unterhaltung (Standard)", value: "current", disabled: !props.panel },
        { title: "Separate Review-Session", value: "new", description: "Bleibt gespeichert · keine Chat-Historie · Tools gesperrt" },
      ] })
      if (!target || !valid()) return
      const currentFiles = await readDiffs(controller.signal)
      const hash = await fingerprint(currentFiles)
      if (!valid()) return
      setDiskSnapshot(hash)
      const feedback = reviewMessage(notes, currentFiles, source)
      const text = feedback.text
      const selected = ctx.ui.model.current()
      let model = target === "new" && selected ? { providerID: selected.providerID, id: selected.modelID, variant: selected.variant }
        : target === "current" && props.panel ? ctx.data.session.get(props.panel.sessionID)?.model : undefined
      if (target === "new" && !model) {
        const response = await ctx.client.model.default({ location: { directory } }, { signal: controller.signal })
        if (!valid()) return
        if (!response.data) throw new Error("Kein Default-Modell für die Review-Session verfügbar.")
        model = { providerID: response.data.providerID, id: response.data.id }
      }
      const modelLabel = model ? `${model.providerID}/${model.id}${model.variant ? ` · ${model.variant}` : ""}` : "Aktuelles Session-Modell / konfigurierter Default"
      const accepted = await new Promise<boolean>((resolve) => {
        previewOpen = true
        ctx.ui.dialog.set({ size: "xlarge" })
        ctx.ui.dialog.show(() => <FeedbackPreview feedback={feedback} model={modelLabel} target={target === "current" ? "Aktuelle Unterhaltung" : "Separate Review-Session"}
          send={() => { resolve(true); ctx.ui.dialog.clear() }} cancel={() => ctx.ui.dialog.clear()} />,
        () => { previewOpen = false; resolve(false) })
      })
      if (!accepted || !valid()) return
      const finalHash = await fingerprint(await readDiffs(controller.signal))
      if (!valid()) return
      setDiskSnapshot(finalHash)
      if (hash !== finalHash) throw new Error("Der Diff hat sich während der Vorschau geändert. Sammlung erneut öffnen und den neuen Stand prüfen.")
      const sessionID = await sendFeedback(ctx.client, { directory, text,
        sessionID: target === "current" ? props.panel?.sessionID : undefined,
        model: target === "new" ? model : undefined,
      })
      const sent = new Set(notes.map((note) => note.id))
      updateCollection((draft) => { draft.scopes[key] = (draft.scopes[key] ?? []).filter((note) => !sent.has(note.id)) })
      if (!valid()) return
      setNotice(`${notes.length} Kommentare als eine Nachricht übergeben (bei laufendem Agenten eingereiht).`)
      if (target === "new") ctx.ui.router.navigate({ type: "session", sessionID })
    } catch (cause) { if (valid()) setError(errorMessage(cause)) }
    finally { if (!disposed) setSending(false) }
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
    setEditing(undefined)
    selectionController?.abort()
    if (previewOpen) ctx.ui.dialog.clear()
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
    if (previewOpen) ctx.ui.dialog.clear()
    unsubscribe()
    clearTimeout(diskTimer)
    diskController?.abort()
    loadController?.abort()
    generationController?.abort()
    selectionController?.abort()
  })
  ctx.keymap.layer(() => ({
    enabled: () => !editing(),
    commands: [
      { id: "guided-review.sort", bind: "s", run: cycleSort },
      { id: "guided-review.refresh", bind: "r", run: refresh },
      { id: "guided-review.generate", bind: "g", run: generate },
      { id: "guided-review.mode", bind: "d", run: chooseMode },
      { id: "guided-review.base", bind: "b", run: chooseBase },
      { id: "guided-review.annotations", bind: "c", run: manageAnnotations },
      { id: "guided-review.send-feedback", run: handoff },
      { id: "guided-review.fullscreen", bind: "f", run: () => props.panel?.toggleFullscreen() },
      { id: "guided-review.close", bind: "escape", run: () => props.panel ? props.panel.close() : props.close?.() },
    ],
  }))

  return (
    <box flexDirection="column" flexGrow={1} minHeight={0} padding={1} backgroundColor={colors().background} onMouseDown={() => props.panel?.focus()}>
      <box flexDirection="column" flexShrink={0} marginBottom={1} paddingX={2}
        backgroundColor={colors().card} border={["left"]} borderColor={colors().accent}>
        <text fg={colors().accent} attributes={TextAttributes.BOLD}
          onMouseDown={() => void manageAnnotations()}>Guided Review</text>
        <text fg={colors().muted} onMouseDown={() => void manageAnnotations()}
          content={`${modeLabels[mode()]}${mode() === "working" ? " inkl. untracked" : ` · Base: ${displayText(base() ?? "Repository automatisch")}`} · ${sortLabels[prefs.sort]} · ${annotations().length} Kommentare`} />
        <Show when={staleNotice()}><text fg={colors().warning} bg={colors().warningBackground}>{staleNotice()}</text></Show>
        <Show when={loading()}><RunningStatus label="Diffs werden geladen …" /></Show>
        <Show when={busy()}><RunningStatus label="KI-Walkthrough läuft" message={progress()} /></Show>
        <Show when={provisional()}><text fg={colors().warning} bg={colors().warningBackground}>Vorläufige Teilanalysen · weitere Ergebnisse folgen; Diff-Stand wird am Ende geprüft.</text></Show>
        <Show when={error()}><text fg={colors().error} bg={colors().errorBackground}>{error()}</text></Show>
        <Show when={notice()}><text fg={colors().info} bg={colors().infoBackground}>{notice()}</text></Show>
        <Show when={sending()}><RunningStatus label="Review-Übergabe vorbereiten …" /></Show>
      </box>
      <Show when={!editorInStream() ? editor() : undefined} keyed>{(draft) => <CommentEditor {...draft} />}</Show>
      <ReviewStream files={reportBasis()?.files ?? files()} report={report()} sort={prefs.sort} snapshot={reportBasis()?.snapshot ?? snapshot()} reviewRevision={reviewRevision()} annotations={annotations()} annotate={annotate} editAnnotation={editAnnotation} removeAnnotation={removeAnnotation} editor={editor()} />
      <box flexDirection="column" flexShrink={0} marginTop={1} paddingX={1} backgroundColor={colors().card}>
        <text fg={colors().muted}><b>↑↓</b> Scrollen · <b>n/p</b> Aspekt · <b>Enter</b> Code · <b>e</b> Alles aufklappen · <b>Leertaste</b> Gelesen · <b>m</b> Module<Show when={!report()}> · <b>/</b> Datei suchen</Show></text>
        <text fg={colors().muted}><b>g</b> KI · <b>r</b> Aktualisieren · <b>d</b> Umfang · <b>b</b> Base · <b>s</b> Sortierung · <b>c</b> Kommentare · <b>Esc</b> Zurück</text>
        <Show when={props.panel}><text fg={colors().muted}>f Fullscreen / Seitenpanel</text></Show>
      </box>
    </box>
  )
}

function errorMessage(cause: unknown): string {
  return displayText(cause instanceof Error ? cause.message : String(cause)).slice(0, 1000)
}
