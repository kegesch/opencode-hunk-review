import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { testRender } from "@opentui/solid"
import { createSignal } from "solid-js"
import type { JSX } from "solid-js"
import { createStore } from "solid-js/store"
import type { KeyEvent } from "@opentui/core"
import { ReviewView } from "../src/features/review/view"
import { themeFixture } from "./theme-fixture"

test("annotations can be edited, retained across close, previewed, cancelled and sent to either target", async () => {
  const commands = new Map<string, () => unknown>()
  const bindings = new Map<string, string | undefined>()
  const selectTitles: string[] = []
  const choices: (string | undefined)[] = []
  const inputModes: string[] = []
  let focusCalls = 0
  let closeCalls = 0
  const targetDefaults: unknown[] = []
  const messages: { sessionID: string; text: string; delivery: string }[] = []
  const created: unknown[] = []
  const navigations: unknown[] = []
  let failSend = false
  let modelAvailable = true
  let defaultModelCalls = 0
  let source = [{ file: "a.ts", patch: "@@ -1 +1 @@\n-old\n+new", additions: 1, deletions: 1, status: "modified" }]
  const stores = new Map<string, unknown>()
  const storage = (key: string, options: { initial: object }) => {
    if (!stores.has(key)) {
      const [store, setStore] = createStore(options.initial)
      stores.set(key, [store, (mutate: (draft: object) => void) => {
        const draft = JSON.parse(JSON.stringify(store))
        mutate(draft)
        setStore(draft)
      }])
    }
    return stores.get(key)
  }
  const [dialog, setDialog] = createSignal<(() => JSX.Element)>()
  let onClose: (() => void) | undefined
  const ctx = {
    options: {}, location: { directory: "/fixture" }, theme: themeFixture("dark"),
    storage: { store: storage, memory: storage },
    data: { session: { get: () => ({ location: { directory: "/fixture" } }) }, on: () => () => {} },
    keymap: { mode: { push: (mode: string) => { inputModes.push(mode); return () => { inputModes.pop() } } },
      layer: (factory: () => { commands: { id: string; bind?: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) {
        commands.set(command.id, command.run)
        bindings.set(command.id, command.bind)
      }
    } },
    client: { model: { default: async () => { defaultModelCalls++; return { data: { providerID: "fixture", id: "default" } } } },
      vcs: { diff: async () => ({ data: source }) }, session: {
      create: async (input: unknown) => { created.push(input); return { id: "new-review" } },
      prompt: async (input: typeof messages[number]) => { if (failSend) throw new Error("offline"); messages.push(input) },
    } },
    ui: {
      model: { current: () => modelAvailable ? ({ providerID: "fixture", modelID: "model", variant: "high" }) : undefined },
      dialog: {
        select: async (input: { title: string; current?: string }) => { selectTitles.push(input.title); if (input.title === "Review-Ziel") targetDefaults.push(input.current); return choices.shift() },
        prompt: async () => { throw new Error("Comment entry must not open a dialog") },
        set: () => {}, show: (render: () => JSX.Element, close: () => void) => { onClose = close; setDialog(() => render) },
        clear: () => { setDialog(undefined); const close = onClose; onClose = undefined; close?.() },
      },
      router: { navigate: (value: unknown) => navigations.push(value) },
    },
  } as unknown as Context
  const panel = { sessionID: "current", focused: true, focus: () => { focusCalls++ }, close: () => { closeCalls++ } } as PanelInput
  const [open, setOpen] = createSignal(true)
  const [inSession, setInSession] = createSignal(true)
  const view = await testRender(() => <PluginContextProvider value={ctx}>
    {open() && <ReviewView panel={inSession() ? panel : undefined} />}
    {dialog()?.()}
  </PluginContextProvider>, { width: 120, height: 60, kittyKeyboard: true })
  // Model the host's scoped Enter dispatch; the test uses a real terminal key event.
  const dispatchPreview = (event: KeyEvent) => {
    if (inputModes.at(-1) !== "guided-review.preview" || event.name !== "return" || event.ctrl) return
    if (bindings.get("guided-review.preview.send") !== "enter") return
    event.preventDefault()
    event.stopPropagation()
    commands.get("guided-review.preview.send")?.()
  }
  view.renderer.keyInput.on("keypress", dispatchPreview)
  const run = async (name: string) => { await commands.get(`guided-review.${name}`)?.(); await view.flush() }
  const click = async (label: string) => {
    const rows = view.captureCharFrame().split("\n")
    const y = rows.findIndex((line) => line.includes(label))
    expect(y).toBeGreaterThanOrEqual(0)
    await view.mockMouse.click(rows[y].indexOf(label) + 2, y)
    await view.flush()
  }
  const addComment = async (text: string) => {
    await click("[+ Kommentar]")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]"))
    await view.mockInput.typeText(text)
    await click("[Speichern · Ctrl+Enter]")
  }
  try {
    await view.waitForFrame((frame) => frame.includes("a.ts") && !frame.includes("Diffs werden geladen"))
    expect(commands.has("guided-review.annotate")).toBe(false)
    expect(bindings.get("guided-review.send-feedback")).toBeUndefined()
    expect(view.captureCharFrame()).toContain("c Kommentare")
    await click("[+ Kommentar]")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]"))
    expect(focusCalls).toBe(0)
    expect(inputModes).toEqual(["guided-review.comment"])
    await view.mockInput.typeText("Warum entfernen?")
    await view.flush()
    expect(view.renderer.currentFocusedRenderable?.id).toBe("review-comment-input")
    expect(view.captureCharFrame()).toContain("Warum entfernen?")
    await click("[Speichern · Ctrl+Enter]")
    expect(inputModes).toEqual([])
    await view.waitForFrame((frame) => frame.includes("1 Kommentare") && frame.includes("Warum entfernen?"))
    const notes = (stores.get("annotations") as [{ scopes: Record<string, { id: string }[]> }])[0]
    await click("[Bearbeiten]")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]"))
    await view.mockInput.pressKey("a", { ctrl: true })
    await view.mockInput.typeText("Bitte Fallback prüfen.")
    await click("[Speichern · Ctrl+Enter]")
    await view.waitForFrame((frame) => frame.includes("Bitte Fallback prüfen."))
    // An empty save leaves the field open; Escape only cancels this draft, not the panel.
    await click("[+ Kommentar]")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]"))
    await click("[Speichern · Ctrl+Enter]")
    expect(inputModes).toEqual(["guided-review.comment"])
    await view.mockInput.typeText("Nicht speichern")
    expect(view.renderer.currentFocusedRenderable?.id).toBe("review-comment-input")
    view.mockInput.pressEscape()
    await view.flush()
    expect(inputModes).toEqual([])
    expect(closeCalls).toBe(0)
    expect(notes.scopes["current\n/fixture"]).toHaveLength(1)
    setOpen(false); await view.flush(); setOpen(true)
    await view.waitForFrame((frame) => frame.includes("1 Kommentare") && frame.includes("Bitte Fallback prüfen."))

    choices.push("send", "current")
    const cancelled = commands.get("guided-review.annotations")?.()
    await view.waitForFrame((frame) => frame.includes("Review senden · Aktuelle Unterhaltung"))
    expect(selectTitles).toContain("Kommentare · 1")
    expect(view.captureCharFrame()).toContain("[Enter · Kommentare senden]")
    expect(inputModes).toEqual(["guided-review.preview"])
    expect(messages).toHaveLength(0)
    await run("preview.cancel"); await cancelled
    expect(inputModes).toEqual([])
    expect(notes.scopes["current\n/fixture"]).toHaveLength(1)

    choices.push("current")
    const changed = commands.get("guided-review.send-feedback")?.()
    await view.waitForFrame((frame) => frame.includes("Review senden · Aktuelle Unterhaltung"))
    source = [{ ...source[0], patch: "@@ -1 +1 @@\n-old\n+changed" }]
    await run("preview.send"); await changed
    expect(messages).toHaveLength(0)
    await view.waitForFrame((frame) => frame.includes("während der Vorschau geändert"))

    failSend = true; choices.push("current")
    const failed = commands.get("guided-review.send-feedback")?.()
    await view.waitForFrame((frame) => frame.includes("Review senden · Aktuelle Unterhaltung"))
    await run("preview.send"); await failed
    expect(notes.scopes["current\n/fixture"]).toHaveLength(1)
    failSend = false; choices.push("current")
    const sent = commands.get("guided-review.send-feedback")?.()
    await view.waitForFrame((frame) => frame.includes("Review senden · Aktuelle Unterhaltung"))
    view.mockInput.pressEnter()
    await sent
    await view.flush()
    expect(created).toHaveLength(0)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ sessionID: "current", delivery: "queue" })
    const data = JSON.parse(messages[0].text.slice(messages[0].text.indexOf("{\n")))
    expect(data.comments[0]).toMatchObject({ stale: true, hunkId: "diff1" })
    expect(data.hunks[0]).toMatchObject({ id: "diff1", originalDiff: "@@ -1 +1 @@\n-old\n+new" })
    expect(data.comments[0].range).toBeUndefined()
    expect(notes.scopes["current\n/fixture"]).toHaveLength(0)

    // A sessionless route still supports comments and defaults to a new conversation.
    modelAvailable = false
    setInSession(false)
    await view.flush()
    await view.waitForFrame((frame) => frame.includes("a.ts") && !frame.includes("Diffs werden geladen"))
    await addComment("Separates Review")
    await addComment("Zweite Frage zum selben Hunk")
    expect(notes.scopes["\n/fixture"]).toHaveLength(2)
    choices.push("new")
    const separate = commands.get("guided-review.send-feedback")?.()
    await view.waitForFrame((frame) => frame.includes("Review senden · Separate Review-Session"))
    expect(view.captureCharFrame()).toContain("2 Kommentare · 1 Original-Hunk")
    await run("preview.send"); await separate
    expect(targetDefaults).toEqual(["current", "current", "current", "current", "new"])
    expect(created).toHaveLength(1)
    expect(defaultModelCalls).toBe(1)
    expect(created[0]).toMatchObject({ model: { providerID: "fixture", id: "default" } })
    expect(messages[1].sessionID).toBe("new-review")
    const separateData = JSON.parse(messages[1].text.slice(messages[1].text.indexOf("{\n")))
    expect(separateData.comments).toHaveLength(2)
    expect(separateData.hunks).toHaveLength(1)
    expect(navigations.at(-1)).toEqual({ type: "session", sessionID: "new-review" })

    // Editing stays attached to original evidence when refreshed hunks disappear.
    await click("[+ Kommentar]")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]"))
    await view.mockInput.typeText("g r a c n p e b d")
    view.mockInput.pressEnter()
    await view.mockInput.typeText("zweite Zeile")
    await view.flush()
    source = [{ ...source[0], patch: "@@ -1 +1 @@\n-old\n+newer" }]
    await run("refresh")
    await view.waitForFrame((frame) => frame.includes("[Speichern · Ctrl+Enter]") && frame.includes("zweite Zeile"))
    view.mockInput.pressEnter({ ctrl: true })
    await view.waitForFrame((frame) => !frame.includes("[Speichern · Ctrl+Enter]"))
    expect(notes.scopes["\n/fixture"][0]).toMatchObject({ comment: "g r a c n p e b d\nzweite Zeile", hunk: { patch: "@@ -1 +1 @@\n-old\n+changed" } })
    const removeID = notes.scopes["\n/fixture"][0].id
    choices.push(removeID, "delete")
    await run("annotations")
    expect(notes.scopes["\n/fixture"]).toHaveLength(0)
    await addComment("Inline entfernen")
    await click("[Entfernen]")
    expect(notes.scopes["\n/fixture"]).toHaveLength(0)
  } finally { view.renderer.keyInput.off("keypress", dispatchPreview); await view.dispose() }
})
