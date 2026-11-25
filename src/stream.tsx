import { usePlugin } from "@opencode/plugin/tui"
import type { ScrollBoxRenderable } from "@opentui/core"
import { Index, Show, createEffect, createMemo, createSignal } from "solid-js"
import { category, displayText, generatedFile, indexHunks, sensitiveFile, sortFiles } from "./review"
import type { FileDiff, Hunk, Observation, Report, SortMode } from "./review"

const observationLabels: Record<Observation["kind"], string> = {
  decision: "Entscheidung", cost: "Aufwand", limitation: "Einschränkung", asymmetry: "Unterschied zwischen Pfaden", unproven: "Nicht belegt",
}

function CodeExcerpt(props: { hunk: Hunk; open: boolean; toggle: () => void }) {
  const ctx = usePlugin()
  return (
    <box flexDirection="column" marginTop={1} flexShrink={0}>
      <text fg="cyan" onMouseDown={props.toggle}
        content={`${props.open ? "▾" : "▸"} Code · ${displayText(props.hunk.file)} · ${props.hunk.newStart ? `+${props.hunk.newStart} / −${props.hunk.oldStart}` : "Metadaten"}`} />
      <Show when={props.open}>
        <Show when={!props.hunk.complete}><text>Unvollständiger Ausschnitt – nicht an die KI gesendet.</text></Show>
        <Index each={displayText(props.hunk.patch).split("\n").slice(0, 800)}>{(line) => (
          <text flexShrink={0} fg={line().startsWith("+") ? "green" : line().startsWith("-") ? "red" : line().startsWith("@@") ? "cyan" : ctx.theme.text.base} content={line() || " "} />
        )}</Index>
        <Show when={props.hunk.patch.split("\n").length > 800}><text>Anzeige dieses Ausschnitts auf 800 Zeilen begrenzt.</text></Show>
      </Show>
    </box>
  )
}

export function ReviewStream(props: { files: FileDiff[]; report?: Report; sort: SortMode; snapshot: string }) {
  const ctx = usePlugin()
  let scroll: ScrollBoxRenderable | undefined
  const [active, setActive] = createSignal(0)
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})
  const [allExpanded, setAllExpanded] = createSignal(false)
  const [read, setRead] = createSignal<Record<string, boolean>>({})
  const [tailOpen, setTailOpen] = createSignal(false)
  const allHunks = createMemo(() => indexHunks(props.files))
  const covered = createMemo(() => new Set(props.report?.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id))))
  const uncovered = createMemo(() => allHunks().filter((hunk) => !covered().has(hunk.id)))
  const sorted = createMemo(() => sortFiles(props.files, props.sort, props.report))
  const steps = () => props.report?.steps ?? []
  const sectionCount = () => props.report ? steps().length : sorted().length
  const codeKey = (hunk: Hunk) => hunk.id
  const isOpen = (hunk: Hunk) => expanded()[codeKey(hunk)] ?? allExpanded()
  const toggleCode = (hunk: Hunk) => setExpanded((value) => ({ ...value, [codeKey(hunk)]: !isOpen(hunk) }))
  function markRead(id: string) { setRead((value) => ({ ...value, [id]: !value[id] })) }
  function move(delta: number) {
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
  createEffect(() => {
    props.snapshot
    props.report
    setActive(0)
    setExpanded({})
    setAllExpanded(false)
    setRead({})
    setTailOpen(false)
    scroll?.scrollTo(0)
  })
  ctx.keymap.layer(() => ({ commands: [
    { id: "guided-review.next", bind: "n", run: () => move(1) },
    { id: "guided-review.previous", bind: "p", run: () => move(-1) },
    { id: "guided-review.expand", bind: "enter", run: toggleCurrentCode },
    { id: "guided-review.expand-all", bind: "e", run: toggleAllCode },
    { id: "guided-review.read", bind: "space", run: () => { const step = steps()[active()]; if (step) markRead(step.id) } },
    { id: "guided-review.down", bind: "down", run: () => scroll?.scrollBy(3) },
    { id: "guided-review.up", bind: "up", run: () => scroll?.scrollBy(-3) },
    { id: "guided-review.page-down", bind: "pagedown", run: () => scroll?.scrollBy(1, "viewport") },
    { id: "guided-review.page-up", bind: "pageup", run: () => scroll?.scrollBy(-1, "viewport") },
  ] }))

  return (
    <scrollbox ref={(value) => { scroll = value }} flexGrow={1} minHeight={0} scrollX={false}>
      <Show when={props.report} fallback={<text>Rohdiff · g erstellt einen thematischen Walkthrough. Code direkt hier aufklappen.</text>}>
        <box flexDirection="column" flexShrink={0} marginBottom={1}>
          <text content={props.report?.overview} />
          <text content={`${steps().length} Aspekte · ${covered().size}/${allHunks().length} Code-Stellen erklärt · ${Object.values(read()).filter(Boolean).length}/${steps().length} Schritte gelesen`} />
        </box>
      </Show>
      <Index each={steps()}>{(step, i) => (
        <box id={`review-section-${i}`} flexDirection="column" flexShrink={0} marginBottom={2} onMouseDown={() => setActive(i)}>
          <text fg={active() === i ? "cyan" : ctx.theme.text.base}
            content={`Schritt ${i + 1}/${steps().length} · ${step().title}${step().importance === "critical" ? " · Zentraler Aspekt" : step().importance === "context" ? " · Kontext" : ""}`} />
          <text content={step().prose} />
          <Index each={step().observations}>{(observation) => <text content={`${observationLabels[observation().kind]}: ${observation().note}`} />}</Index>
          <text onMouseDown={() => markRead(step().id)} content={`${read()[step().id] ? "[✓]" : "[ ]"} Gelesen · zum Markieren klicken`} />
          <Index each={step().hunks}>{(hunk) => <CodeExcerpt hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} />}</Index>
        </box>
      )}</Index>
      <Show when={!props.report}>
        <Index each={sorted()}>{(file, i) => (
          <box id={`review-section-${i}`} flexDirection="column" flexShrink={0} marginBottom={2} onMouseDown={() => setActive(i)}>
            <text fg={active() === i ? "cyan" : ctx.theme.text.base}
              content={`${i + 1}. ${displayText(file().file)} · ${category(file().file)} · +${file().additions}/−${file().deletions}`} />
            <Show when={sensitiveFile(file().file)}><text>Secret-Datei: von KI-Generierung ausgeschlossen.</text></Show>
            <Show when={generatedFile(file().file)}><text>Generierte Datei: von KI-Generierung ausgeschlossen.</text></Show>
            <Show when={file().more}><text>OpenCode liefert diese Datei nur teilweise.</text></Show>
            <Index each={allHunks().filter((hunk) => hunk.file === file().file)}>{(hunk) => (
              <CodeExcerpt hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} />
            )}</Index>
            <Show when={!file().patch.trim()}><text>Kein darstellbarer Text-Diff vorhanden.</text></Show>
          </box>
        )}</Index>
      </Show>
      <Show when={props.report && (uncovered().length > 0 || props.files.some((file) => file.more || !file.patch.trim()))}>
        <box flexDirection="column" flexShrink={0} marginBottom={2}>
          <text fg="cyan" onMouseDown={() => setTailOpen(!tailOpen())}
            content={`${tailOpen() ? "▾" : "▸"} Weitere Änderungen · ${uncovered().length} nicht erklärte Code-Stellen`} />
          <text>Mechanische, ausgeschlossene oder von der KI ausgelassene Änderungen. Sie bleiben hier zugänglich.</text>
          <Show when={tailOpen()}>
            <Index each={sorted().filter((file) => uncovered().some((hunk) => hunk.file === file.file) || file.more || !file.patch.trim())}>{(file) => (
              <box flexDirection="column" marginTop={1} flexShrink={0}>
                <text content={displayText(file().file)} />
                <Show when={file().more}><text>Unvollständiger Datei-Diff: vollständige Abdeckung ist nicht feststellbar.</text></Show>
                <Show when={!file().patch.trim()}><text>Kein darstellbarer Text-Diff vorhanden.</text></Show>
                <Index each={uncovered().filter((hunk) => hunk.file === file().file)}>{(hunk) => (
                  <CodeExcerpt hunk={hunk()} open={isOpen(hunk())} toggle={() => toggleCode(hunk())} />
                )}</Index>
              </box>
            )}</Index>
          </Show>
        </box>
      </Show>
      <Show when={!props.files.length}><text>Keine Änderungen. Das Review ist leer.</text></Show>
    </scrollbox>
  )
}
