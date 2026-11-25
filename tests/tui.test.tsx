import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { testRender } from "@opentui/solid"
import { createStore } from "solid-js/store"
import plugin from "../src/tui"

test("TUI renders diffs, navigates, sorts and generates a validated walkthrough", async () => {
  const slots = new Map<string, (input: unknown) => unknown>()
  const commands = new Map<string, () => unknown>()
  const routes = new Map<string, () => unknown>()
  const navigations: unknown[] = []
  const diffInputs: { mode: string; base?: string; location?: { directory?: string } }[] = []
  let sessionAvailable = true
  let modelAvailable = true
  let fallbackModelCalls = 0
  let selection: string | undefined
  let selectOptions: { value: string; description?: string }[] = []
  const source = [
    { file: "src/types.ts", patch: "@@ -1 +1 @@\n-old\n+new", additions: 1, deletions: 1, status: "modified" },
    { file: "src/auth.ts", patch: "@@ -1 +1 @@\n-old auth\n+new auth\n@@ -20 +20 @@\n-old logout\n+new logout", additions: 10, deletions: 1, status: "modified" },
    { file: "src/extra.ts", patch: "@@ -1 +1 @@\n-old extra\n+new extra", additions: 1, deletions: 1, status: "modified" },
  ]
  let selectedModel: unknown
  let sentPrompt = ""
  let currentSource = source
  let changeDuringGeneration = false
  let pauseGeneration: (() => Promise<void>) | undefined
  let generationSignal: AbortSignal | undefined
  const ctx = {
    options: {},
    location: { directory: "/fixture" },
    theme: { text: { base: "white" } },
    data: { session: { get: () => ({ location: { directory: "/fixture" } }) } },
    storage: {
      store: (_key: string, options: { initial: object }) => {
        const [store, setStore] = createStore(options.initial)
        return [store, async (update: (draft: object) => void) => {
          const draft = { ...store }
          update(draft)
          setStore(draft)
        }]
      },
    },
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown }[] }) => {
      for (const command of factory().commands) commands.set(command.id, command.run)
    } },
    client: {
      model: { default: async () => { fallbackModelCalls++; return { data: { providerID: "fixture", id: "default-model" } } } },
      vcs: {
        diff: async (input: typeof diffInputs[number]) => { diffInputs.push(input); return { data: currentSource } },
        get: async () => ({ data: { branch: { default: "origin/main" } } }),
        branch: { list: async () => ({ data: ["main", "feature", "origin/main"] }) },
      },
      session: {
        create: async (input: { model: unknown; location: { directory: string } }) => {
          selectedModel = input.model
          expect(input.location.directory).toBe("/fixture")
          return { id: "temporary-review" }
        },
        remove: async () => {},
        generate: async (input: { sessionID: string; prompt: string }, options: { signal: AbortSignal }) => {
        expect(input.sessionID).toBe("temporary-review")
        sentPrompt = input.prompt
        generationSignal = options.signal
        if (pauseGeneration) await pauseGeneration()
        if (changeDuringGeneration) currentSource = [{ ...source[0], patch: "newer patch" }, source[1]]
        return { text: JSON.stringify({ overview: "Token-Erneuerung erklärt", steps: [
          { title: "Authentifizierung und Vertrag", prose: "Erneuert Tokens anhand des gemeinsamen Datenmodells.", hunks: ["h1", "h4"], importance: "critical", observations: [] },
          { title: "Abmelden", prose: "Das Abmelden verwendet jetzt den neuen Ablauf.", hunks: ["h2"], importance: "normal", observations: [{ kind: "decision", note: "Gemeinsamer Ablauf" }] },
        ] }) }
      } },
    },
    ui: {
      slot: (claim: { append: string; render: (input: unknown) => unknown }) => slots.set(claim.append, claim.render),
      model: { current: () => modelAvailable ? ({ providerID: "fixture", modelID: "review-model", variant: "high" }) : undefined },
      dialog: {
        confirm: async () => true,
        select: async (input: { options: typeof selectOptions }) => { selectOptions = input.options; return selection },
        prompt: async () => "v1.0.0",
      },
      panel: { open: () => sessionAvailable },
      router: {
        register: (page: { name: string; render: () => unknown }) => routes.set(page.name, page.render),
        navigate: (destination: unknown) => navigations.push(destination),
      },
      toast: { show: () => {} },
    },
  } as unknown as Context
  await plugin.setup(ctx)
  const panel: PanelInput = {
    name: "guided-review.walkthrough", sessionID: "fixture-session", width: 120,
    presentation: "fullscreen", focused: true, focus: () => {}, close: () => {}, toggleFullscreen: () => {},
  }
  // The harness supplies the real plugin context, just as the OpenCode slot host does.
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}>
      {slots.get("app")?.({}) as never}
      {slots.get("session.panel")?.(panel) as never}
    </PluginContextProvider>
  ), { width: 120, height: 40 })
  try {
    await view.waitForFrame((frame) => frame.includes("Rohdiff"))
    expect(view.captureCharFrame()).toContain("src/types.ts")
    expect(commands.has("guided-review.open")).toBe(true)
    commands.get("guided-review.next")?.()
    await view.flush()
    await commands.get("guided-review.sort")?.()
    await view.waitForFrame((frame) => frame.includes("Dateipfad"))
    await commands.get("guided-review.generate")?.()
    await view.waitForFrame((frame) => frame.includes("Token-Erneuerung erklärt"))
    expect(selectedModel).toEqual({ providerID: "fixture", id: "review-model", variant: "high" })
    expect(sentPrompt).toContain("new auth")
    expect(view.captureCharFrame()).toContain("Schritt 1/2 · Authentifizierung und Vertrag")
    expect(view.captureCharFrame()).toContain("Schritt 2/2 · Abmelden")
    expect(view.captureCharFrame()).not.toContain("+new auth")
    commands.get("guided-review.expand")?.()
    await view.waitForFrame((frame) => frame.includes("+new auth"))
    expect(view.captureCharFrame()).toContain("+new")
    commands.get("guided-review.expand")?.()
    await view.waitForFrame((frame) => !frame.includes("+new auth"))
    const codeRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("Code · src/auth.ts · +1"))
    await view.mockMouse.click(4, codeRow)
    await view.waitForFrame((frame) => frame.includes("+new auth"))
    await view.mockMouse.click(4, codeRow)
    await view.waitForFrame((frame) => !frame.includes("+new auth"))
    commands.get("guided-review.read")?.()
    await view.waitForFrame((frame) => frame.includes("1/2 Schritte gelesen"))
    commands.get("guided-review.expand-all")?.()
    await view.flush()
    commands.get("guided-review.page-down")?.()
    await view.waitForFrame((frame) => frame.includes("+new extra"))
    commands.get("guided-review.expand-all")?.()
    await view.waitForFrame((frame) => !frame.includes("+new extra"))
    currentSource = [{ ...source[0], patch: "changed" }]
    await commands.get("guided-review.refresh")?.()
    await view.waitForFrame((frame) => frame.includes("Alte KI-Summaries wurden verworfen"))
    expect(view.captureCharFrame()).not.toContain("Token-Erneuerung erklärt")

    currentSource = source
    await commands.get("guided-review.refresh")?.()
    changeDuringGeneration = true
    await commands.get("guided-review.generate")?.()
    await view.waitForFrame((frame) => frame.includes("während der Generierung geändert"))
    expect(view.captureCharFrame()).not.toContain("Token-Erneuerung erklärt")

    changeDuringGeneration = false
    let release!: () => void
    let started!: () => void
    const hasStarted = new Promise<void>((resolve) => { started = resolve })
    pauseGeneration = () => new Promise<void>((resolve) => { release = resolve; started() })
    const pending = commands.get("guided-review.generate")?.()
    await hasStarted
    await commands.get("guided-review.refresh")?.()
    expect(generationSignal?.aborted).toBe(true)
    release()
    await pending
    await view.flush()
    expect(view.captureCharFrame()).not.toContain("Token-Erneuerung erklärt")

    selection = "ref:origin/main"
    await commands.get("guided-review.base")?.()
    await view.waitForFrame((frame) => frame.includes("Base: origin/main"))
    expect(selectOptions.find((option) => option.value === "ref:origin/main")?.description).toBe("Default-Branch")
    expect(diffInputs.at(-1)).toMatchObject({ mode: "branch", base: "origin/main", location: { directory: "/fixture" } })
    expect(view.captureCharFrame()).not.toContain("Token-Erneuerung erklärt")

    selection = "committed"
    await commands.get("guided-review.mode")?.()
    await view.waitForFrame((frame) => frame.includes("Merge-Base → HEAD"))
    expect(diffInputs.at(-1)).toMatchObject({ mode: "committed", base: "origin/main" })

    selection = undefined
    const previous = diffInputs.length
    await commands.get("guided-review.mode")?.()
    expect(diffInputs.length).toBe(previous)
  } finally {
    await view.dispose()
  }

  // Outside a session the same command navigates to a standalone plugin route.
  sessionAvailable = false
  modelAvailable = false
  pauseGeneration = undefined
  currentSource = source
  commands.get("guided-review.open")?.()
  expect(navigations.at(-1)).toEqual({ type: "plugin", name: "review" })
  const standalone = await testRender(() => (
    <PluginContextProvider value={ctx}>{routes.get("review")?.() as never}</PluginContextProvider>
  ), { width: 120, height: 40 })
  try {
    await standalone.waitForFrame((frame) => frame.includes("Rohdiff"))
    expect(diffInputs.at(-1)).toMatchObject({ mode: "working", location: { directory: "/fixture" } })
    await commands.get("guided-review.generate")?.()
    await standalone.waitForFrame((frame) => frame.includes("Token-Erneuerung erklärt"))
    expect(fallbackModelCalls).toBe(1)
    expect(selectedModel).toMatchObject({ providerID: "fixture", id: "default-model" })
    commands.get("guided-review.close")?.()
    expect(navigations.at(-1)).toEqual({ type: "home" })
  } finally {
    await standalone.dispose()
  }
})
