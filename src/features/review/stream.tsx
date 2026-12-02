import { usePlugin } from "@opencode/plugin/tui"
import type { ScrollBoxRenderable } from "@opentui/core"
import { TextAttributes } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { Index, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { category, generatedFile, hunkChanges, indexHunks, sensitiveFile } from "../diff/model"
import type { FileDiff, Hunk } from "../diff/model"
import { sortFiles, sortSteps } from "./ordering"
import type { SortMode } from "./ordering"
import type { Observation, Report, WalkthroughStep } from "../walkthrough/model"
import { displayText } from "../../shared/text"
import { reviewColors } from "../../shared/ui/appearance"
import { ReviewMarkdown } from "../../shared/ui/markdown"
import { displayMetadataPatch, HunkDiff, HUNK_DISPLAY_LINES } from "../diff/hunk-diff"
import { annotationAnchor, sameEvidence } from "./annotations"
import type { Annotation } from "./annotations"
import { CommentEditor } from "./comment-editor"
import type { CommentEditorProps } from "./comment-editor"
import { touchedModules } from "./modules"
import type { TouchedModule } from "./modules"

const observationLabels: Record<Observation["kind"], string> = {
  decision: "Entscheidung", cost: "Aufwand", limitation: "Einschränkung", asymmetry: "Unterschied zwischen Pfaden", unproven: "Nicht belegt",
}
const fileCount = (count: number) => `${count} ${count === 1 ? "Datei" : "Dateien"}`

type CommentActions = {
  annotations?: Annotation[]
  annotate?: (hunk: Hunk) => void
  editAnnotation?: (note: Annotation) => void
  removeAnnotation?: (note: Annotation) => void
  editor?: CommentEditorProps
}

function visibleHunk(hunk: Hunk): boolean {
  return hunk.patch.startsWith("@@ ") || !!displayMetadataPatch(hunk)
}

function CodeExcerpt(props: { hunk: Hunk; open: boolean; toggle: () => void; groupedByFile?: boolean } & CommentActions) {
  const ctx = usePlugin()
  const colors = () => reviewColors(ctx.theme)
  const changes = createMemo(() => hunkChanges(props.hunk))
  const fallbackPatch = createMemo(() => props.hunk.patch.startsWith("@@ ") ? displayText(props.hunk.patch) : displayMetadataPatch(props.hunk))
  return (
    <Show when={visibleHunk(props.hunk) || props.annotations?.some((note) => sameEvidence(note.hunk, props.hunk))
      || (props.editor && sameEvidence(props.editor.annotation.hunk, props.hunk))}>
    <box flexDirection="column" marginTop={1} flexShrink={0} backgroundColor={colors().background} paddingX={1}>
      <box flexDirection="row" flexShrink={0}>
        <text id={`review-hunk-${props.hunk.id}`} fg={colors().accent} onMouseDown={props.toggle} flexGrow={1}
          content={`${props.open ? "▾" : "▸"} Code · ${props.groupedByFile ? "" : `${displayText(props.hunk.file)} · `}${props.hunk.patch.startsWith("@@ ") ? `+${changes().additions}/−${changes().deletions}` : "Metadaten"}`} />
        <Show when={props.annotate}><text fg={colors().accent} onMouseDown={(event) => event.stopPropagation()}
          onMouseUp={(event) => { event.stopPropagation(); props.annotate?.(props.hunk) }}> [+ Kommentar] </text></Show>
      </box>
      <Show when={props.annotate}>
        <Index each={props.annotations?.filter((note) => sameEvidence(note.hunk, props.hunk)) ?? []}>{(note) => (
          <box flexDirection="column" flexShrink={0}>
            <text fg={colors().info} content={displayText(`Kommentar · ${annotationAnchor(note())}: ${note().comment}`)} />
            <box flexDirection="row" gap={2} flexShrink={0}>
              <text fg={colors().accent} onMouseDown={(event) => event.stopPropagation()}
                onMouseUp={(event) => { event.stopPropagation(); props.editAnnotation?.(note()) }}>[Bearbeiten]</text>
              <text fg={colors().muted} onMouseDown={(event) => { event.stopPropagation(); props.removeAnnotation?.(note()) }}>[Entfernen]</text>
            </box>
          </box>
        )}</Index>
      </Show>
      <Show when={props.editor && sameEvidence(props.editor.annotation.hunk, props.hunk) ? props.editor : undefined} keyed>{(editor) => <CommentEditor {...editor} />}</Show>
      <Show when={props.open}>
        <Show when={!props.hunk.complete}><text fg={colors().warning}>Unvollständiger Ausschnitt – nicht an die KI gesendet.</text></Show>
        <Show when={props.hunk.complete && props.hunk.patch.startsWith("@@ ")} fallback={
          <Index each={fallbackPatch().split("\n").slice(0, HUNK_DISPLAY_LINES)}>{(line) => (
            <text flexShrink={0}
              fg={line().startsWith("+") ? colors().added : line().startsWith("-") ? colors().removed : line().startsWith("@@") ? colors().hunkHeader : colors().context}
              bg={line().startsWith("+") ? colors().addedBackground : line().startsWith("-") ? colors().removedBackground : colors().background}
              attributes={line().startsWith("@@") ? TextAttributes.BOLD : TextAttributes.NONE}
              content={line() || " "} />
          )}</Index>
        }><HunkDiff hunk={props.hunk} /></Show>
        <Show when={props.hunk.patch.split("\n").length > HUNK_DISPLAY_LINES}><text fg={colors().muted}>Anzeige dieses Ausschnitts auf 800 Zeilen begrenzt.</text></Show>
      </Show>
    </box>
    </Show>
  )
}

export function ReviewStream(props: { files: FileDiff[]; report?: Report; sort: SortMode; snapshot: string; reviewRevision?: number } & CommentActions) {
  const ctx = usePlugin()
  const colors = () => reviewColors(ctx.theme)
  const renderer = useRenderer()
  let scroll: ScrollBoxRenderable | undefined
  let pendingJump: number | undefined
  function cancelJump() {
    if (pendingJump !== undefined) renderer.cancelAnimationFrame(pendingJump)
    pendingJump = undefined
  }
  onCleanup(cancelJump)
  const [active, setActive] = createSignal(0)
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})
  const [allExpanded, setAllExpanded] = createSignal(false)
  const [read, setRead] = createSignal<Record<string, boolean>>({})
  const [tailOpen, setTailOpen] = createSignal(false)
  const [modulesOpen, setModulesOpen] = createSignal(false)
  const [moduleExpanded, setModuleExpanded] = createSignal<Record<string, boolean>>({})
  const [moduleFocus, setModuleFocus] = createSignal(false)
  const [moduleActive, setModuleActive] = createSignal(0)
  const [searchError, setSearchError] = createSignal("")
  let searching = false
  let disposed = false
  onCleanup(() => { disposed = true })
  const modules = createMemo(() => touchedModules(props.files))
  type ModuleRow = { kind: "module"; module: TouchedModule; depth: number } | { kind: "file"; file: FileDiff; depth: number }
  const moduleIsOpen = (module: TouchedModule) => moduleExpanded()[module.path] ?? module.children.length > 0
  const moduleRows = createMemo(() => {
    const rows: ModuleRow[] = []
    function append(module: TouchedModule, depth: number) {
      rows.push({ kind: "module", module, depth })
      if (!moduleIsOpen(module)) return
      for (const child of module.children) append(child, depth + 1)
      for (const file of module.files) rows.push({ kind: "file", file, depth: depth + 1 })
    }
    if (modulesOpen()) for (const module of modules()) append(module, 0)
    return rows
  })
  function moduleRowLabel(row: ModuleRow): string {
    const indent = "  ".repeat(row.depth)
    if (row.kind === "file") return `${indent}  ${displayText(row.file.file)} · +${row.file.additions}/−${row.file.deletions}`
    const module = row.module
    return `${indent}${moduleIsOpen(module) ? "▾" : "▸"} ${displayText(module.path || "Root")}${module.path ? "/" : ""} · ${fileCount(module.count)} · +${module.additions}/−${module.deletions}`
  }
  const allHunks = createMemo(() => indexHunks(props.files))
  const covered = createMemo(() => new Set(props.report?.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id))))
  const uncovered = createMemo(() => allHunks().filter((hunk) => !covered().has(hunk.id)))
  const sorted = createMemo(() => sortFiles(props.files, props.sort, props.report))
  const steps = createMemo(() => sortSteps(props.report?.steps ?? [], props.sort))
  const sectionCount = () => props.report ? steps().length : sorted().length
  const codeKey = (hunk: Hunk) => hunk.id
  const isOpen = (hunk: Hunk) => expanded()[codeKey(hunk)] ?? allExpanded()
  const toggleCode = (hunk: Hunk) => setExpanded((value) => ({ ...value, [codeKey(hunk)]: !isOpen(hunk) }))
  // IDs are positional and may be reused by synthesis. Preserve read state only
  // for unchanged explanations, never mark newly merged/rewritten prose as read.
  const readKey = (step: WalkthroughStep) => JSON.stringify([
    step.title, step.prose, step.importance, step.observations, step.hunks.map((hunk) => hunk.id).sort(),
  ])
  const readCount = () => steps().filter((step) => read()[readKey(step)]).length
  const readProgress = () => {
    const filled = steps().length ? Math.round(readCount() / steps().length * 12) : 0
    return "━".repeat(filled) + "─".repeat(12 - filled)
  }
  function markRead(id: string) { setRead((value) => ({ ...value, [id]: !value[id] })) }
  function move(delta: number) {
    cancelJump()
    const count = sectionCount()
    if (!count) return
    const next = (active() + delta + count) % count
    setActive(next)
    scroll?.scrollChildIntoView(`review-section-${next}`)
  }
  function toggleCurrentCode() {
    const hunks = props.report ? steps()[active()]?.hunks : allHunks().filter((hunk) => hunk.file === sorted()[active()]?.file)
    if (!hunks?.length) return
    const open = !hunks.every(isOpen)
    setExpanded((value) => ({ ...value, ...Object.fromEntries(hunks.map((hunk) => [codeKey(hunk), open])) }))
  }
  function toggleAllCode() {
    setAllExpanded(!allExpanded())
    setExpanded({})
    if (props.report) setTailOpen(allExpanded())
  }
  function scrollAfterLayout(id: string) {
    pendingJump = renderer.requestAnimationFrame(() => {
      pendingJump = renderer.requestAnimationFrame(() => {
        pendingJump = undefined
        scroll?.scrollChildIntoView(id)
      })
    })
  }
  function jumpToFile(file: FileDiff) {
    cancelJump()
    setModuleFocus(false)
    if (!props.report) {
      const index = sorted().findIndex((item) => item.file === file.file)
      if (index < 0) return
      setActive(index)
      const hunks = allHunks().filter((hunk) => hunk.file === file.file)
      setExpanded((value) => ({ ...value, ...Object.fromEntries(hunks.map((hunk) => [codeKey(hunk), true])) }))
      scrollAfterLayout(`review-section-${index}`)
      return
    }
    const index = steps().findIndex((step) => step.hunks.some((hunk) => hunk.file === file.file))
    if (index >= 0) {
      setActive(index)
      const hunks = steps()[index].hunks.filter((hunk) => hunk.file === file.file)
      setExpanded((value) => ({ ...value, ...Object.fromEntries(hunks.map((hunk) => [codeKey(hunk), true])) }))
      scrollAfterLayout(hunks.some(visibleHunk) ? `review-hunk-${hunks.find(visibleHunk)!.id}` : `review-section-${index}`)
      return
    }
    const indexInTail = sorted().filter((item) => uncovered().some((hunk) => hunk.file === item.file) || item.more || !item.patch.trim())
      .findIndex((item) => item.file === file.file)
    if (indexInTail < 0) return
    setTailOpen(true)
    const hunks = uncovered().filter((hunk) => hunk.file === file.file)
    setExpanded((value) => ({ ...value, ...Object.fromEntries(hunks.map((hunk) => [codeKey(hunk), true])) }))
    // The tail is created on demand; wait for its first layout before scrolling to it.
    scrollAfterLayout(`review-tail-file-${indexInTail}`)
  }
  async function searchFiles() {
    if (searching || props.report || props.editor || !props.files.length) return
    searching = true
    setSearchError("")
    const snapshot = props.snapshot, revision = props.reviewRevision
    try {
      const selected = await ctx.ui.dialog.select({
        title: "Datei im Rohdiff suchen",
        placeholder: "Dateiname oder Pfad",
        options: sorted().map((file) => ({ title: displayText(file.file), value: file.file,
          description: `+${file.additions}/−${file.deletions}` })),
        search: (query, options) => options.filter((option) => option.title.toLowerCase().includes(query.toLowerCase())),
      })
      if (disposed || props.report || props.editor || props.snapshot !== snapshot || props.reviewRevision !== revision || selected === undefined) return
      const file = sorted().find((item) => item.file === selected)
      if (file) jumpToFile(file)
    } catch (cause) {
      if (!disposed) setSearchError(displayText(cause instanceof Error ? cause.message : String(cause)).slice(0, 500))
    } finally { searching = false }
  }
  function activateModuleRow(index: number) {
    const row = moduleRows()[index]
    if (!row) return
    if (row.kind === "file") jumpToFile(row.file)
    else setModuleExpanded((value) => ({ ...value, [row.module.path]: !moduleIsOpen(row.module) }))
  }
  function moveModule(delta: number) {
    const count = moduleRows().length
    if (!count) return
    const next = (Math.min(moduleActive(), count - 1) + delta + count) % count
    setModuleActive(next)
    scroll?.scrollChildIntoView(`review-module-row-${next}`)
  }
  createEffect(() => {
    props.snapshot
    props.reviewRevision
    setActive(0)
    setExpanded({})
    setAllExpanded(false)
    setRead({})
    setTailOpen(false)
    cancelJump()
    setModuleExpanded({})
    setModulesOpen(false)
    setModuleFocus(false)
    setModuleActive(0)
    scroll?.scrollTo(0)
  })
  createEffect(() => {
    // An in-flight jump must not target an index from an older partial report or sort.
    props.report
    props.sort
    cancelJump()
  })
  let previousSteps: WalkthroughStep[] = []
  let previousSort = props.sort
  createEffect(() => {
    const next = steps()
    const index = untrack(active)
    const anchor = previousSteps[index]?.hunks[0]?.id
    const match = anchor ? next.findIndex((step) => step.hunks.some((hunk) => hunk.id === anchor)) : -1
    if (props.sort !== previousSort) {
      setActive(0)
      scroll?.scrollTo(0)
    } else setActive(match >= 0 ? match : Math.min(index, Math.max(0, sectionCount() - 1)))
    previousSort = props.sort
    previousSteps = next
    // Do not scroll/reset code or read state as new analyses arrive.
  })
  createEffect(() => {
    const note = props.editor?.annotation
    if (!note) return
    if (uncovered().some((hunk) => sameEvidence(note.hunk, hunk))) setTailOpen(true)
    queueMicrotask(() => scroll?.scrollChildIntoView("review-comment-input"))
  })
  ctx.keymap.layer(() => ({ enabled: () => !props.editor, commands: [
    { id: "guided-review.search-files", bind: "/", enabled: () => !props.report && props.files.length > 0, run: searchFiles },
    { id: "guided-review.modules", bind: "m", run: () => {
      if (!modules().length) return
      cancelJump()
      if (!moduleFocus()) { setModulesOpen(true); setModuleActive(0); scroll?.scrollChildIntoView("review-modules-title") }
      setModuleFocus(!moduleFocus())
    } },
    { id: "guided-review.next", bind: "n", run: () => { if (!moduleFocus()) move(1) } },
    { id: "guided-review.previous", bind: "p", run: () => { if (!moduleFocus()) move(-1) } },
    { id: "guided-review.expand", bind: "enter", run: () => moduleFocus() ? activateModuleRow(Math.min(moduleActive(), moduleRows().length - 1)) : toggleCurrentCode() },
    { id: "guided-review.expand-all", bind: "e", run: () => { if (!moduleFocus()) toggleAllCode() } },
    { id: "guided-review.read", bind: "space", run: () => { if (!moduleFocus()) { const step = steps()[active()]; if (step) markRead(readKey(step)) } } },
    { id: "guided-review.down", bind: "down", run: () => { cancelJump(); moduleFocus() ? moveModule(1) : scroll?.scrollBy(3) } },
    { id: "guided-review.up", bind: "up", run: () => { cancelJump(); moduleFocus() ? moveModule(-1) : scroll?.scrollBy(-3) } },
    { id: "guided-review.page-down", bind: "pagedown", run: () => { cancelJump(); scroll?.scrollBy(1, "viewport") } },
    { id: "guided-review.page-up", bind: "pageup", run: () => { cancelJump(); scroll?.scrollBy(-1, "viewport") } },
  ] }))

  return (
    <scrollbox ref={(value) => { scroll = value }} flexGrow={1} minHeight={0} scrollX={false}>
      <Show when={props.files.length > 0}>
        <box id="review-modules" flexDirection="column" backgroundColor={colors().card} border={["left"]}
          borderColor={colors().border} paddingX={2} marginBottom={1} flexShrink={0}>
          <text id="review-modules-title" fg={colors().accent} attributes={TextAttributes.BOLD} onMouseDown={() => { setModulesOpen(!modulesOpen()); setModuleFocus(false) }}
            content={`${modulesOpen() ? "▾" : "▸"} Dateien nach Pfad · ${fileCount(props.files.length)} · +${props.files.reduce((sum, file) => sum + file.additions, 0)}/−${props.files.reduce((sum, file) => sum + file.deletions, 0)} · m`} />
          <Show when={modulesOpen()}>
            <Show when={moduleFocus()}><text fg={colors().muted}>↑↓ wählen · Enter öffnen/springen · m zurück</text></Show>
            <Index each={moduleRows()}>{(row, i) => (
              <text id={`review-module-row-${i}`} fg={moduleFocus() && moduleActive() === i ? colors().accent : colors().text}
                onMouseDown={() => { setModuleActive(i); activateModuleRow(i) }}
                content={`${moduleFocus() && moduleActive() === i ? "›" : " "}${moduleRowLabel(row())}`} />
            )}</Index>
          </Show>
        </box>
      </Show>
      <Show when={props.report} fallback={
        <box flexDirection="column" paddingX={1} marginBottom={1} flexShrink={0}>
          <box flexDirection="row" gap={2} flexShrink={0}>
            <text fg={colors().text} attributes={TextAttributes.BOLD}>Rohdiff</text>
            <Show when={props.files.length > 0}><text fg={colors().accent} onMouseDown={() => void searchFiles()}>[/ Datei suchen]</text></Show>
          </box>
          <Show when={searchError()}><text fg={colors().error} content={searchError()} /></Show>
        </box>
      }>
        <box id="review-overview" flexDirection="column" flexShrink={0} marginBottom={1} paddingX={2}
          backgroundColor={colors().card} border={["left"]} borderColor={colors().accent}>
          <text fg={colors().accent} attributes={TextAttributes.BOLD}>Überblick</text>
          <ReviewMarkdown content={props.report?.overview ?? ""} />
          <text fg={colors().muted} marginTop={1}
            content={`${steps().length} Aspekte · ${covered().size}/${allHunks().length} Code-Stellen erklärt`} />
          <text fg={colors().success} content={`${readProgress()}  ${readCount()}/${steps().length} Schritte gelesen`} />
        </box>
      </Show>
      <Index each={steps()}>{(step, i) => (
        <box id={`review-section-${i}`} flexDirection="column" flexShrink={0} marginBottom={1} paddingX={1}
          backgroundColor={colors().card} border borderStyle="rounded"
          borderColor={active() === i ? colors().accent : colors().border} onMouseDown={() => setActive(i)}>
          <ReviewMarkdown fg={active() === i ? colors().accent : colors().text} bold
            content={`Schritt ${i + 1}/${steps().length} · ${step().title}${step().importance === "critical" ? " · Zentraler Aspekt" : step().importance === "context" ? " · Kontext" : ""}`} />
          <ReviewMarkdown marginTop={1} content={step().prose} />
          <Index each={step().observations}>{(observation) => (
            <box flexDirection="column" flexShrink={0} marginTop={1} paddingX={1}
              backgroundColor={colors().inset} border={["left"]} borderColor={colors().border}>
              <ReviewMarkdown fg={colors().muted} content={`${observationLabels[observation().kind]}: ${observation().note}`} />
            </box>
          )}</Index>
          <text marginTop={1} fg={read()[readKey(step())] ? colors().success : colors().muted}
            onMouseDown={() => markRead(readKey(step()))} content={`${read()[readKey(step())] ? "[✓]" : "[ ]"} Gelesen · zum Markieren klicken`} />
          <Index each={step().hunks}>{(hunk) => <CodeExcerpt hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} annotations={props.annotations} annotate={props.annotate} editAnnotation={props.editAnnotation} removeAnnotation={props.removeAnnotation} editor={props.editor} />}</Index>
        </box>
      )}</Index>
      <Show when={!props.report}>
        <Index each={sorted()}>{(file, i) => (
          <box id={`review-section-${i}`} flexDirection="column" flexShrink={0} marginBottom={1} paddingX={1}
            backgroundColor={colors().card} border borderStyle="rounded"
            borderColor={active() === i ? colors().accent : colors().border} onMouseDown={() => setActive(i)}>
            <text fg={active() === i ? colors().accent : colors().text} attributes={TextAttributes.BOLD}
              content={`${i + 1}. ${displayText(file().file)}${file().status === "added" ? " · Neu" : file().status === "deleted" ? " · Gelöscht" : ""} · ${category(file().file)} · +${file().additions}/−${file().deletions}`} />
            <Show when={sensitiveFile(file().file)}><text fg={colors().warning}>Secret-Datei: von KI-Generierung ausgeschlossen.</text></Show>
            <Show when={generatedFile(file().file)}><text fg={colors().muted}>Generierte Datei: von KI-Generierung ausgeschlossen.</text></Show>
            <Show when={file().more}><text fg={colors().warning}>OpenCode liefert diese Datei nur teilweise.</text></Show>
            <Index each={allHunks().filter((hunk) => hunk.file === file().file)}>{(hunk) => (
              <CodeExcerpt groupedByFile hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} annotations={props.annotations} annotate={props.annotate} editAnnotation={props.editAnnotation} removeAnnotation={props.removeAnnotation} editor={props.editor} />
            )}</Index>
            <Show when={!allHunks().some((hunk) => hunk.file === file().file && visibleHunk(hunk))}><text fg={colors().muted}>Kein darstellbarer Text-Diff vorhanden.</text></Show>
          </box>
        )}</Index>
      </Show>
      <Show when={props.report && (uncovered().length > 0 || props.files.some((file) => file.more || !file.patch.trim()))}>
        <box flexDirection="column" flexShrink={0} marginBottom={1} paddingX={1}
          backgroundColor={colors().card} border borderStyle="rounded" borderColor={colors().border}>
          <text fg={colors().accent} attributes={TextAttributes.BOLD} onMouseDown={() => setTailOpen(!tailOpen())}
            content={`${tailOpen() ? "▾" : "▸"} Weitere Änderungen · ${uncovered().length} nicht erklärte Code-Stellen`} />
          <text fg={colors().muted}>Mechanische, ausgeschlossene oder von der KI ausgelassene Änderungen. Sie bleiben hier zugänglich.</text>
          <Show when={tailOpen()}>
            <Index each={sorted().filter((file) => uncovered().some((hunk) => hunk.file === file.file) || file.more || !file.patch.trim())}>{(file, i) => (
              <box id={`review-tail-file-${i}`} flexDirection="column" marginTop={1} flexShrink={0}>
                <text fg={colors().text} attributes={TextAttributes.BOLD} content={`${displayText(file().file)}${file().status === "added" ? " · Neu" : file().status === "deleted" ? " · Gelöscht" : ""}`} />
                <Show when={file().more}><text fg={colors().warning}>Unvollständiger Datei-Diff: vollständige Abdeckung ist nicht feststellbar.</text></Show>
                <Show when={!allHunks().some((hunk) => hunk.file === file().file && visibleHunk(hunk))}><text fg={colors().muted}>Kein darstellbarer Text-Diff vorhanden.</text></Show>
                <Index each={uncovered().filter((hunk) => hunk.file === file().file)}>{(hunk) => (
                  <CodeExcerpt groupedByFile hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} annotations={props.annotations} annotate={props.annotate} editAnnotation={props.editAnnotation} removeAnnotation={props.removeAnnotation} editor={props.editor} />
                )}</Index>
              </box>
            )}</Index>
          </Show>
        </box>
      </Show>
      <Show when={!props.files.length}>
        <box flexDirection="column" padding={1} backgroundColor={colors().card} border borderStyle="rounded" borderColor={colors().border} flexShrink={0}>
          <text fg={colors().success} attributes={TextAttributes.BOLD}>Keine Änderungen. Das Review ist leer.</text>
          <text fg={colors().muted}>Mit r aktualisieren oder mit b / d einen anderen Vergleich wählen.</text>
        </box>
      </Show>
    </scrollbox>
  )
}
