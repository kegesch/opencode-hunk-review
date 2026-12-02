import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context, DialogSelectOptions } from "@opencode/plugin/tui/context"
import type { BoxRenderable, DiffRenderable, ScrollBoxRenderable } from "@opentui/core"
import { RGBA, TextAttributes } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { createSignal } from "solid-js"
import { indexHunks } from "../src/features/diff/model"
import type { FileDiff } from "../src/features/diff/model"
import type { Report, WalkthroughStep } from "../src/features/walkthrough/model"
import type { SortMode } from "../src/features/review/ordering"
import { ReviewStream } from "../src/features/review/stream"
import { themeFixture } from "./theme-fixture"

test("raw file search matches paths and jumps to original diffs without losing expanded code", async () => {
  const commands = new Map<string, () => unknown>()
  let options: DialogSelectOptions<string> | undefined
  let resolve: ((value: string | undefined) => void) | undefined
  const ctx = { theme: themeFixture("dark"), keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
    for (const command of factory().commands) commands.set(command.id, command.run)
  } }, ui: { dialog: { select: (input: DialogSelectOptions<string>) => {
    options = input
    return new Promise<string | undefined>((done) => { resolve = done })
  } } } } as unknown as Context
  const files: FileDiff[] = ["src/alpha.ts", "tests/Beta.test.ts", ".env"].map((file) => ({ file,
    patch: `@@ -1 +1 @@\n-old\n+${file}`, additions: 1, deletions: 1, status: "modified" }))
  const original = JSON.stringify(files)
  const [snapshot, setSnapshot] = createSignal("one")
  const [report, setReport] = createSignal<Report>()
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report()} sort="path" snapshot={snapshot()} /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    await view.flush()
    const pending = commands.get("guided-review.search-files")?.() as Promise<void>
    expect(options?.options.map((option) => option.value)).toEqual([".env", "src/alpha.ts", "tests/Beta.test.ts"])
    expect(options?.search?.("BETA", options.options).map((option) => option.value)).toEqual(["tests/Beta.test.ts"])
    expect(options?.search?.("src/", options.options).map((option) => option.value)).toEqual(["src/alpha.ts"])
    expect(options?.search?.("missing", options.options)).toEqual([])
    resolve?.("tests/Beta.test.ts")
    await pending
    await view.flush()
    const hunks = indexHunks(files)
    const hunk = (file: string) => hunks.find((item) => item.file === file)!
    expect(view.renderer.root.findDescendantById(`review-diff-${hunk("tests/Beta.test.ts").id}`)).toBeDefined()
    const second = commands.get("guided-review.search-files")?.() as Promise<void>
    resolve?.("src/alpha.ts")
    await second
    await view.flush()
    expect(view.renderer.root.findDescendantById(`review-diff-${hunk("src/alpha.ts").id}`)).toBeDefined()
    expect(view.renderer.root.findDescendantById(`review-diff-${hunk("tests/Beta.test.ts").id}`)).toBeDefined()

    const stale = commands.get("guided-review.search-files")?.() as Promise<void>
    setSnapshot("two")
    await view.flush()
    resolve?.(".env")
    await stale
    await view.flush()
    expect(view.renderer.root.findDescendantById(`review-diff-${hunk(".env").id}`)).toBeUndefined()
    const cancelled = commands.get("guided-review.search-files")?.() as Promise<void>
    resolve?.(undefined)
    await cancelled
    setReport({ overview: "Bericht", steps: [] })
    await view.flush()
    options = undefined
    await commands.get("guided-review.search-files")?.()
    expect(options).toBeUndefined()
    expect(JSON.stringify(files)).toBe(original)
  } finally {
    await view.dispose()
  }
})

test("raw file search scrolls to a selected file in a short viewport", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"), keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
    for (const command of factory().commands) commands.set(command.id, command.run)
  } }, ui: { dialog: { select: async () => "src/z.ts" } } } as unknown as Context
  const files: FileDiff[] = Array.from({ length: 20 }, (_, index) => ({ file: `src/${String.fromCharCode(97 + index)}.ts`,
    patch: `@@ -1 +1 @@\n-old\n+file ${index}`, additions: 1, deletions: 1, status: "modified" }))
  files.push({ file: "src/z.ts", patch: "@@ -1 +1 @@\n-old\n+selected file", additions: 1, deletions: 1, status: "modified" })
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 80, height: 12 })
  try {
    await view.flush()
    await commands.get("guided-review.search-files")?.()
    await view.waitForFrame((frame) => frame.includes("+ selected file"))
    expect(view.captureCharFrame()).toContain("+ selected file")
  } finally {
    await view.dispose()
  }
})

test("compact raw header keeps file search clickable in a narrow panel", async () => {
  let searches = 0
  const ctx = { theme: themeFixture("dark"), keymap: { layer: () => {} }, ui: { dialog: { select: async () => {
    searches++
    return "src/a.ts"
  } } } } as unknown as Context
  const files: FileDiff[] = [{ file: "src/a.ts", patch: "@@ -1 +1 @@\n-old\n+new",
    additions: 1, deletions: 1, status: "modified" }]
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 52, height: 20 })
  try {
    await view.flush()
    const frame = view.captureCharFrame().split("\n")
    const row = frame.findIndex((line) => line.includes("Rohdiff") && line.includes("[/ Datei suchen]"))
    expect(row).toBeGreaterThanOrEqual(0)
    expect(frame.join("\n")).not.toContain("Pfadgruppen · klicken")
    const scroll = view.renderer.root.getChildren()[0] as ScrollBoxRenderable
    expect(scroll.scrollWidth).toBeLessThanOrEqual(52)
    await view.mockMouse.click(frame[row].indexOf("[/ Datei suchen]") + 2, row)
    await view.waitForFrame((current) => current.includes("+ new"))
    expect(searches).toBe(1)
  } finally {
    await view.dispose()
  }
})

test("module navigation opens a file in the raw stream and an uncovered report file", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"), keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
    for (const command of factory().commands) commands.set(command.id, command.run)
  } } } as unknown as Context
  const files: FileDiff[] = ["src/a.ts", "src/b.ts"].map((file) => ({ file,
    patch: `@@ -1 +1 @@\n-old\n+${file}`, additions: 1, deletions: 1, status: "modified" }))
  const hunks = indexHunks(files)
  const [report, setReport] = createSignal<Report>()
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report()} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    await view.flush()
    expect(view.captureCharFrame()).toContain("▸ Dateien nach Pfad · 2 Dateien · +2/−2 · m")
    expect(view.captureCharFrame()).not.toContain("▸ src/ · 2 Dateien")
    commands.get("guided-review.modules")?.()
    commands.get("guided-review.expand")?.() // expand src
    commands.get("guided-review.down")?.() // a.ts
    commands.get("guided-review.expand")?.() // jump to raw file
    await view.flush()
    expect(view.renderer.root.findDescendantById(`review-diff-${hunks[0].id}`)).toBeDefined()
    const section = view.renderer.root.findDescendantById("review-section-0") as BoxRenderable
    expect(section.borderColor.equals(RGBA.fromHex(themeFixture("dark").text.action.primary.base))).toBe(true)

    setReport({ overview: "Teilbericht", steps: [{ id: "one", title: "A", prose: "A", importance: "normal", observations: [], hunks: [hunks[0]] }] })
    await view.flush()
    commands.get("guided-review.modules")?.()
    commands.get("guided-review.down")?.() // a.ts
    commands.get("guided-review.down")?.() // b.ts
    commands.get("guided-review.expand")?.() // jump to uncovered file
    await view.flush()
    expect(view.renderer.root.findDescendantById("review-tail-file-0")).toBeDefined()
    expect(view.renderer.root.findDescendantById(`review-diff-${hunks[1].id}`)).toBeDefined()
  } finally {
    await view.dispose()
  }
})

test("module navigation scrolls to uncovered files in a short viewport", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"), keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
    for (const command of factory().commands) commands.set(command.id, command.run)
  } } } as unknown as Context
  const files: FileDiff[] = ["src/a.ts", "src/b.ts"].map((file) => ({ file,
    patch: `@@ -1 +1 @@\n-old\n+${file}`, additions: 1, deletions: 1, status: "modified" }))
  const report: Report = { overview: "Überblick", steps: [{ id: "one", title: "A", prose: "Text\n\n".repeat(12),
    importance: "normal", observations: [], hunks: [indexHunks(files)[0]] }] }
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 80, height: 12 })
  try {
    await view.flush()
    commands.get("guided-review.modules")?.()
    commands.get("guided-review.expand")?.()
    commands.get("guided-review.down")?.()
    commands.get("guided-review.down")?.()
    commands.get("guided-review.expand")?.()
    await view.waitForFrame((frame) => frame.includes("+ src/b.ts"))
    expect(view.captureCharFrame()).toContain("+ src/b.ts")
  } finally {
    await view.dispose()
  }
})

test("module groups and file jumps also work with the mouse", async () => {
  const ctx = { theme: themeFixture("dark"), keymap: { layer: () => {} } } as unknown as Context
  const files: FileDiff[] = [{ file: "src/a.ts", patch: "@@ -1 +1 @@\n-old\n+new",
    additions: 1, deletions: 1, status: "modified" }]
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 80, height: 25 })
  try {
    await view.flush()
    const titleRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("▸ Dateien nach Pfad"))
    expect(titleRow).toBeGreaterThanOrEqual(0)
    await view.mockMouse.click(5, titleRow)
    await view.waitForFrame((frame) => frame.includes("▸ src/ · 1 Datei"))
    const groupRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("▸ src/ · 1 Datei"))
    expect(groupRow).toBeGreaterThanOrEqual(0)
    await view.mockMouse.click(5, groupRow)
    await view.waitForFrame((frame) => frame.includes("src/a.ts · +1/−1"))
    const fileRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("src/a.ts · +1/−1"))
    await view.mockMouse.click(7, fileRow)
    await view.waitForFrame((frame) => frame.includes("+ new"))
  } finally {
    await view.dispose()
  }
})

test("walkthrough Markdown renders lists, emphasis and inline code across live updates", async () => {
  const [theme, setTheme] = createSignal(themeFixture("dark"))
  const ctx = { get theme() { return theme() }, keymap: { layer: () => {} } } as unknown as Context
  const files: FileDiff[] = [{ file: "src/auth.ts", patch: "@@ -1 +1 @@\n-old\n+new",
    additions: 1, deletions: 1, status: "modified" }]
  const hunks = indexHunks(files)
  const first: WalkthroughStep = { id: "step-1", title: "`preparePrompt()`",
    prose: "- **Batches** werden erstellt.\n- `sessionID` bleibt unverändert.", hunks,
    importance: "normal", observations: [{ kind: "limitation", note: "`AbortSignal` bleibt lokal." }] }
  const [report, setReport] = createSignal<Report>({ overview: "- `src/auth.ts` nutzt den neuen Ablauf.", steps: [first] })
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report()} sort="guided" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    for (const mode of ["dark", "light"] as const) {
      setTheme(themeFixture(mode))
      await view.flush()
      const frame = view.captureCharFrame()
      expect(frame).toContain("src/auth.ts")
      expect(frame).toContain("Schritt 1/1 · preparePrompt()")
      expect(frame).toContain("Batches werden erstellt.")
      expect(frame).toContain("sessionID bleibt unverändert.")
      expect(frame).toContain("Einschränkung: AbortSignal bleibt lokal.")
      expect(frame).not.toContain("`")
      expect(frame).not.toContain("**")
      const spans = view.captureSpans().lines.flatMap((line) => line.spans)
      expect(spans.find((span) => span.text.includes("Batches"))!.attributes & TextAttributes.BOLD).toBe(TextAttributes.BOLD)
      expect(spans.find((span) => span.text.includes("sessionID"))!.fg.equals(RGBA.fromHex(theme().syntax.string))).toBe(true)
    }
    setReport({ overview: "- **Aktualisiert**", steps: [{ ...first, prose: "- `cleanup()` nutzt ein frisches Signal." }] })
    view.resize(52, 40)
    await view.flush()
    expect(view.captureCharFrame()).toContain("Aktualisiert")
    expect(view.captureCharFrame()).toContain("cleanup() nutzt ein frisches Signal.")
    expect(view.captureCharFrame()).not.toContain("sessionID")
    const scroll = view.renderer.root.getChildren()[0] as ScrollBoxRenderable
    expect(scroll.scrollWidth).toBeLessThanOrEqual(52)
  } finally {
    await view.dispose()
  }
})

test("appending analyses preserves scroll, active step, expanded code and read state", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = {
    theme: themeFixture("dark"),
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = ["a.ts", "b.ts", "c.ts"].map((file) => ({ file,
    patch: `@@ -1 +1 @@\n-old\n+${file}`, additions: 1, deletions: 1, status: "modified" }))
  const hunks = indexHunks(files)
  const makeStep = (index: number): WalkthroughStep => ({ id: `step-${index + 1}`, title: `Aspekt ${index + 1}`,
    prose: Array.from({ length: 6 }, (_, line) => `- Erklärung ${index + 1}, Zeile ${line + 1}`).join("\n"),
    hunks: [hunks[index]], importance: "normal", observations: [] })
  const first = makeStep(0)
  const second = makeStep(1)
  const third = makeStep(2)
  const [report, setReport] = createSignal<Report>({ overview: "Lesepfad", steps: [first, second] })
  const [revision, setRevision] = createSignal(0)
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}>
      <ReviewStream files={files} report={report()} sort="guided" snapshot="same" reviewRevision={revision()} />
    </PluginContextProvider>
  ), { width: 120, height: 40 })
  try {
    await view.flush()
    const scroll = view.renderer.root.getChildren()[0] as ScrollBoxRenderable
    commands.get("guided-review.next")?.()
    commands.get("guided-review.expand")?.()
    commands.get("guided-review.read")?.()
    await view.flush()
    commands.get("guided-review.down")?.()
    await view.flush()
    const position = scroll.scrollTop
    expect(position).toBeGreaterThan(0)
    setReport({ overview: "Mehr Teilanalysen", steps: [first, second, third] })
    await view.flush()
    expect(scroll.scrollTop).toBe(position)
    scroll.scrollTo(0)
    await view.flush()
    expect(view.captureCharFrame()).toContain("1/3 Schritte gelesen")
    expect(view.captureCharFrame()).toContain("+ b.ts")
    // Enter must still target the second (active) step, not the first.
    commands.get("guided-review.expand")?.()
    await view.flush()
    expect(view.captureCharFrame()).not.toContain("+ b.ts")

    // Positional IDs change during regrouping; unchanged content remains read.
    setReport({ overview: "Zusammengeführt", steps: [third, first, { ...second, id: "step-3" }] })
    await view.flush()
    expect(view.captureCharFrame()).toContain("1/3 Schritte gelesen")
    commands.get("guided-review.read")?.()
    await view.flush()
    expect(view.captureCharFrame()).toContain("0/3 Schritte gelesen")
    commands.get("guided-review.read")?.()
    setReport({ overview: "Neu formuliert", steps: [third, first, { ...second, prose: "Neue Erklärung" }] })
    await view.flush()
    expect(view.captureCharFrame()).toContain("0/3 Schritte gelesen")

    setRevision(1)
    await view.flush()
    expect(scroll.scrollTop).toBe(0)
    commands.get("guided-review.expand")?.()
    await view.flush()
    expect(view.captureCharFrame()).toContain("+ c.ts")
  } finally {
    await view.dispose()
  }
})

test("changing sort reorders a generated walkthrough and retains code/read state", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"),
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = ["a.ts", "m.ts", "z.ts"].map((file, index) => ({ file, additions: index + 1, deletions: 1,
    status: "modified", patch: `@@ -1 +1,${index + 1} @@\n-old\n${Array.from({ length: index + 1 }, () => `+${file}`).join("\n")}` }))
  const hunks = indexHunks(files)
  const make = (index: number): WalkthroughStep => ({ id: `step-${index}`, title: files[index].file, prose: "Verhalten erklärt.",
    hunks: [hunks[index]], importance: "normal", observations: [] })
  const report: Report = { overview: "Lesepfad", steps: [make(2), make(0), make(1)] }
  const [sort, setSort] = createSignal<SortMode>("guided")
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report} sort={sort()} snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 50 })
  try {
    await view.flush()
    expect(view.captureCharFrame()).toContain("Schritt 1/3 · z.ts")
    commands.get("guided-review.read")?.()
    commands.get("guided-review.expand")?.()
    setSort("path")
    await view.flush()
    expect(view.captureCharFrame()).toContain("Schritt 1/3 · a.ts")
    expect(view.captureCharFrame()).toContain("Schritt 2/3 · m.ts")
    expect(view.captureCharFrame()).toContain("Schritt 3/3 · z.ts")
    expect(view.captureCharFrame()).toContain("1/3 Schritte gelesen")
    expect(view.captureCharFrame()).toContain("+ z.ts")
    setSort("impact")
    await view.flush()
    expect(view.captureCharFrame()).toContain("Schritt 1/3 · z.ts")
    expect(view.captureCharFrame()).toContain("Schritt 2/3 · m.ts")
    expect(view.captureCharFrame()).toContain("Schritt 3/3 · a.ts")
    expect(view.captureCharFrame()).toContain("1/3 Schritte gelesen")
    setSort("guided")
    await view.flush()
    expect(view.captureCharFrame()).toContain("Schritt 2/3 · a.ts")
    expect(report.steps[0].title).toBe("z.ts")
  } finally {
    await view.dispose()
  }
})

test("review cards use semantic colors, bold headings and live light/dark themes", async () => {
  const commands = new Map<string, () => unknown>()
  const [theme, setTheme] = createSignal(themeFixture("dark"))
  const ctx = {
    get theme() { return theme() },
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = ["src/contract.ts", "src/implementation.ts"].map((file) => ({ file,
    patch: "@@ -1 +1 @@\n-old behavior\n+new behavior", additions: 1, deletions: 1, status: "modified" }))
  const hunks = indexHunks(files)
  const report: Report = { overview: "Vertrag und Verhalten im Zusammenhang lesen.", steps: hunks.map((hunk, index) => ({
    id: `step-${index + 1}`, title: index ? "Implementierung" : "Vertrag",
    prose: "Der neue Ablauf folgt dem gemeinsamen Vertrag.", importance: "normal", observations: [], hunks: [hunk],
  })) }
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report} sort="guided" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    commands.get("guided-review.expand")?.()
    for (const mode of ["dark", "light"] as const) {
      setTheme(themeFixture(mode))
      await view.flush()
      const card = view.renderer.root.findDescendantById("review-section-0") as BoxRenderable
      const other = view.renderer.root.findDescendantById("review-section-1") as BoxRenderable
      expect(card.backgroundColor.equals(RGBA.fromHex(theme().background.raised.base))).toBe(true)
      expect(card.borderColor.equals(RGBA.fromHex(theme().text.action.primary.base))).toBe(true)
      expect(other.borderColor.equals(RGBA.fromHex(theme().border.base))).toBe(true)
      expect(card.borderStyle).toBe("rounded")
      const spans = view.captureSpans().lines.flatMap((line) => line.spans)
      const heading = spans.find((span) => span.text.includes("Schritt 1/2"))!
      expect(heading.attributes & TextAttributes.BOLD).toBe(TextAttributes.BOLD)
      expect(heading.fg.equals(RGBA.fromHex(theme().text.action.primary.base))).toBe(true)
      const addition = spans.find((span) => span.text.includes("new behavior"))!
      const removal = spans.find((span) => span.text.includes("old behavior"))!
      expect(addition.bg.equals(RGBA.fromHex(theme().diff.background.added))).toBe(true)
      expect(removal.bg.equals(RGBA.fromHex(theme().diff.background.removed))).toBe(true)
      const diff = view.renderer.root.findDescendantById(`review-diff-${hunks[0].id}`) as DiffRenderable
      expect(diff.filetype).toBe("typescript")
      expect(diff.showLineNumbers).toBe(true)
      expect(diff.addedSignColor.equals(RGBA.fromHex(theme().diff.text.added))).toBe(true)
      expect(diff.removedSignColor.equals(RGBA.fromHex(theme().diff.text.removed))).toBe(true)
    }
    // A narrow panel still wraps prose and paths; it does not add horizontal scrolling.
    view.resize(52, 40)
    await view.flush()
    const frame = view.captureCharFrame()
    expect(frame).toContain("Schritt 1/2 · Vertrag")
    expect(frame).toContain("new behavior")
    expect(frame).toContain("Code · src/contract.ts")
    const scroll = view.renderer.root.getChildren()[0] as ScrollBoxRenderable
    expect(scroll.scrollWidth).toBeLessThanOrEqual(52)
  } finally {
    await view.dispose()
  }
})

test("file-grouped hunks omit repeated paths while thematic excerpts retain their file context", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"),
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = [{ file: "src/auth.ts", additions: 3, deletions: 2, status: "modified",
    patch: "@@ -1 +1 @@\n-old first\n+new first\n@@ -10 +10,2 @@\n-old second\n+new second\n+extra second" }]
  const hunks = indexHunks(files)
  const [report, setReport] = createSignal<Report>()
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} report={report()} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    await view.flush()
    const raw = view.captureCharFrame()
    expect(raw.match(/src\/auth\.ts/g)).toHaveLength(1)
    expect(raw).toContain("▸ Code · +1/−1")
    expect(raw).toContain("▸ Code · +2/−1")
    expect(raw).not.toContain("Zeile alt")
    commands.get("guided-review.expand")?.()
    await view.flush()
    expect(view.captureCharFrame()).toContain("new first")
    expect(view.captureCharFrame()).toContain("new second")

    setReport({ overview: "Lesepfad", steps: [{ id: "step-1", title: "Authentifizierung", prose: "Neuer Ablauf.",
      importance: "normal", observations: [], hunks: [hunks[0]] }] })
    commands.get("guided-review.expand-all")?.()
    await view.flush()
    const walkthrough = view.captureCharFrame()
    expect(walkthrough).toContain("Code · src/auth.ts · +1/−1")
    expect(walkthrough).toContain("Code · +2/−1")
    expect(walkthrough).not.toContain("Zeile alt")
    expect(walkthrough).not.toContain("Code · src/auth.ts · +2")
  } finally {
    await view.dispose()
  }
})

test("redundant metadata cards are hidden while file status and real mode changes remain visible", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"),
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = [
    { file: "added.ts", additions: 1, deletions: 0, status: "added",
      patch: "diff --git a/added.ts b/added.ts\nnew file mode 100644\nindex 0000000..1234567\n--- /dev/null\n+++ b/added.ts\n@@ -0,0 +1 @@\n+new code" },
    { file: "deleted.ts", additions: 0, deletions: 0, status: "deleted",
      patch: "diff --git a/deleted.ts b/deleted.ts\ndeleted file mode 100644\n--- a/deleted.ts\n+++ /dev/null" },
    { file: "executable.sh", additions: 0, deletions: 0, status: "modified",
      patch: "diff --git a/executable.sh b/executable.sh\nold mode 100644\nnew mode 100755" },
  ]
  const original = JSON.stringify(files)
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    commands.get("guided-review.expand-all")?.()
    await view.flush()
    const frame = view.captureCharFrame()
    expect(frame).toContain("added.ts · Neu")
    expect(frame).toContain("deleted.ts · Gelöscht")
    expect(frame).toContain("new code")
    expect(frame).toContain("Kein darstellbarer Text-Diff vorhanden.")
    expect(frame).toContain("old mode 100644")
    expect(frame).toContain("new mode 100755")
    expect(frame.match(/Code · Metadaten/g)).toHaveLength(1)
    expect(frame).not.toContain("/dev/null")
    expect(frame).not.toContain("+++ b/")
    expect(frame).not.toContain("diff --git")
    expect(JSON.stringify(files)).toBe(original)
  } finally {
    await view.dispose()
  }
})

test("unknown languages stay readable and metadata/incomplete hunks retain raw fallback", async () => {
  const commands = new Map<string, () => unknown>()
  const ctx = { theme: themeFixture("dark"),
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
  } as unknown as Context
  const files: FileDiff[] = [
    { file: "a.unknown-extension", patch: "@@ -1 +1 @@\n-old opaque\n+new opaque", additions: 1, deletions: 1, status: "modified" },
    { file: "b.ts", patch: "@@ -1,5 +1,5 @@\n-old partial\n+new partial", additions: 1, deletions: 1, status: "modified", more: true },
    { file: "c.png", patch: "Binary files differ", additions: 0, deletions: 0, status: "modified" },
  ]
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><ReviewStream files={files} sort="path" snapshot="same" /></PluginContextProvider>
  ), { width: 100, height: 40 })
  try {
    await view.flush()
    commands.get("guided-review.expand-all")?.()
    await view.flush()
    const frame = view.captureCharFrame()
    expect(frame).toContain("+ new opaque")
    expect(frame).toContain("Unvollständiger Ausschnitt")
    expect(frame).toContain("+new partial")
    expect(frame).toContain("Binary files differ")
    expect(frame).not.toContain("Error parsing diff")
    const native = view.renderer.root.findDescendantById("review-diff-h1") as DiffRenderable
    expect(native.filetype).toBeUndefined()
    expect(view.renderer.root.findDescendantById("review-diff-h2")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("review-diff-h3")).toBeUndefined()
  } finally {
    await view.dispose()
  }
})
