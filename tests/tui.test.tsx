import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { testRender } from "@opentui/solid"
import { createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import plugin from "../src/tui"
import { themeFixture } from "./theme-fixture"

test("TUI renders diffs, navigates, sorts and generates a validated walkthrough", async () => {
  const slots = new Map<string, (input: unknown) => unknown>()
  const commands = new Map<string, () => unknown>()
  const slashCommands = new Map<string, string>()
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
  let generationResponse: ((prompt: string) => { text: string }) | undefined
  let generationSignal: AbortSignal | undefined
  let generatedCalls = 0
  let createdSessions = 0
  let removedSessions = 0
  let confirmationMessage = ""
  // Any session update (for example a sent prompt) must not reset the review.
  const [sessionVersion, setSessionVersion] = createSignal(0)
  const fileListeners: (() => void)[] = []
  const ctx = {
    options: {},
    location: { directory: "/fixture" },
    theme: themeFixture("dark"),
    data: {
      session: { get: () => { sessionVersion(); return { location: { directory: "/fixture" } } } },
      on: (type: string, handler: () => void) => {
        if (type === "filesystem.changed") fileListeners.push(handler)
        return () => {}
      },
    },
    // asd
    storage: {
      memory: (_key: string, options: { initial: object }) => {
        const [store, setStore] = createStore(options.initial)
        return [store, (update: (draft: object) => void) => {
          const draft = JSON.parse(JSON.stringify(store))
          update(draft)
          setStore(draft)
        }]
      },
      store: (_key: string, options: { initial: object }) => {
        const [store, setStore] = createStore(options.initial)
        return [store, async (update: (draft: object) => void) => {
          const draft = { ...store }
          update(draft)
          setStore(draft)
        }]
      },
    },
    keymap: { layer: (factory: () => { commands: { id: string; run: () => unknown; slash?: { name: string } }[] }) => {
      for (const command of factory().commands) {
        commands.set(command.id, command.run)
        if (command.slash) slashCommands.set(command.slash.name, command.id)
      }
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
          createdSessions++
          selectedModel = input.model
          expect(input.location.directory).toBe("/fixture")
          return { id: "temporary-review" }
        },
        remove: async () => { removedSessions++ },
        generate: async (input: { sessionID: string; prompt: string }, options: { signal: AbortSignal }) => {
        generatedCalls++
        expect(input.sessionID).toBe("temporary-review")
        sentPrompt = input.prompt
        generationSignal = options.signal
        if (pauseGeneration) await pauseGeneration()
        if (changeDuringGeneration) currentSource = [{ ...source[0], patch: "newer patch" }, source[1]]
        if (generationResponse) return generationResponse(input.prompt)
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
        confirm: async (input: { message: string }) => { confirmationMessage = input.message; return true },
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
    // The raw-diff heading appears before async diff loading has completed.
    await view.waitForFrame((frame) => frame.includes("src/types.ts") && !frame.includes("Diffs werden geladen"))
    expect(view.captureCharFrame()).toContain("src/types.ts")
    expect(commands.has("guided-review.open")).toBe(true)
    expect(slashCommands.get("hunk")).toBe("guided-review.open")
    expect(slashCommands.has("review")).toBe(false)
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
    expect(view.captureCharFrame()).not.toContain("+ new auth")
    setSessionVersion((value) => value + 1)
    await view.flush()
    expect(view.captureCharFrame()).toContain("Token-Erneuerung erklärt")
    commands.get("guided-review.expand")?.()
    await view.waitForFrame((frame) => frame.includes("+ new auth"))
    expect(view.captureCharFrame()).toContain("+ new")
    commands.get("guided-review.expand")?.()
    await view.waitForFrame((frame) => !frame.includes("+ new auth"))
    const codeRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("Code · src/auth.ts · +1"))
    await view.mockMouse.click(4, codeRow)
    await view.waitForFrame((frame) => frame.includes("+ new auth"))
    await view.mockMouse.click(4, codeRow)
    await view.waitForFrame((frame) => !frame.includes("+ new auth"))
    commands.get("guided-review.read")?.()
    await view.waitForFrame((frame) => frame.includes("1/2 Schritte gelesen"))
    commands.get("guided-review.expand-all")?.()
    await view.flush()
    commands.get("guided-review.page-down")?.()
    await view.waitForFrame((frame) => frame.includes("+ new extra"))
    commands.get("guided-review.expand-all")?.()
    await view.waitForFrame((frame) => !frame.includes("+ new extra"))
    // A file change only warns; the finished walkthrough stays readable until it is reloaded or regenerated.
    currentSource = [{ ...source[0], patch: "changed" }]
    for (const listener of fileListeners) listener()
    await new Promise((resolve) => setTimeout(resolve, 500))
    await view.waitForFrame((frame) => frame.includes("Dateien haben sich geändert · r neu laden"))
    expect(view.captureCharFrame()).toContain("Schritt 1/2 · Authentifizierung und Vertrag")
    await commands.get("guided-review.refresh")?.()
    await view.waitForFrame((frame) => frame.includes("älteren Diff-Stand · g neu generieren"))
    expect(view.captureCharFrame()).toContain("Schritt 1/2 · Authentifizierung und Vertrag")
    commands.get("guided-review.modules")?.()
    await view.flush()
    expect(view.captureCharFrame()).toContain("Dateien nach Pfad · 3 Dateien")
    commands.get("guided-review.modules")?.()

    currentSource = source
    await commands.get("guided-review.refresh")?.()
    changeDuringGeneration = true
    await commands.get("guided-review.generate")?.()
    await view.waitForFrame((frame) => frame.includes("Dateien haben sich geändert · r neu laden · g neu generieren"))
    expect(view.captureCharFrame()).toContain("Schritt 1/2 · Authentifizierung und Vertrag")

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
    await standalone.waitForFrame((frame) => frame.includes("src/types.ts") && !frame.includes("Diffs werden geladen"))
    expect(diffInputs.at(-1)).toMatchObject({ mode: "working", location: { directory: "/fixture" } })
    await commands.get("guided-review.generate")?.()
    await standalone.waitForFrame((frame) => frame.includes("Token-Erneuerung erklärt"))
    expect(fallbackModelCalls).toBe(1)
    expect(selectedModel).toMatchObject({ providerID: "fixture", id: "default-model" })
    const callsBeforeLarge = generatedCalls
    currentSource = [{ ...source[0], patch: "@@ -1 +1 @@\n-old\n+" + "x".repeat(150000) }, source[1], source[2]]
    await commands.get("guided-review.refresh")?.()
    await commands.get("guided-review.generate")?.()
    await standalone.waitForFrame((frame) => frame.includes("Token-Erneuerung erklärt"))
    expect(generatedCalls - callsBeforeLarge).toBeGreaterThan(2)
    expect(confirmationMessage).toContain("zusätzliche Zusammenführungs-Requests")
    expect(confirmationMessage).toContain("1 große Hunks")
    expect(createdSessions).toBe(removedSessions)

    // Hold the second analysis and then synthesis: the first result must already
    // be readable, and appending/finalizing must not reset code or read progress.
    currentSource = source.slice(0, 2).map((file) => ({ ...file, patch: "@@ -1 +1 @@\n-old\n+" + "x".repeat(40000) }))
    await commands.get("guided-review.refresh")?.()
    generationResponse = (prompt) => {
      const rows: { id?: string; hunks?: string[] }[] = JSON.parse(prompt.split("<diff-data>\n")[1].split("\n</diff-data>")[0])
      const ids = [...new Set(rows.flatMap((row) => row.id ? [row.id] : row.hunks!))]
      return { text: JSON.stringify({ overview: rows[0].id ? "Teilanalyse bereit" : "Gemeinsamer Walkthrough", steps: ids.map((id) => ({
        title: `Teilabschnitt ${id}`, prose: `Verhalten von ${id} erklärt.`, hunks: [id], importance: "normal", observations: [],
      })) }) }
    }
    let request = 0
    let releaseSecond!: () => void
    let releaseSynthesis!: () => void
    let secondStarted!: () => void
    let synthesisStarted!: () => void
    const secondPending = new Promise<void>((resolve) => { secondStarted = resolve })
    const synthesisPending = new Promise<void>((resolve) => { synthesisStarted = resolve })
    pauseGeneration = async () => {
      request++
      if (request === 2) await new Promise<void>((resolve) => { releaseSecond = resolve; secondStarted() })
      if (request === 3) await new Promise<void>((resolve) => { releaseSynthesis = resolve; synthesisStarted() })
    }
    const incremental = commands.get("guided-review.generate")?.()
    await secondPending
    await standalone.waitForFrame((frame) => frame.includes("Schritt 1/1 · Teilabschnitt h1"))
    expect(standalone.captureCharFrame()).toContain("Vorläufige Teilanalysen")
    expect(standalone.captureCharFrame()).toContain("Code-Analyse 2/2")
    expect(standalone.captureCharFrame()).toContain("KI-Walkthrough läuft")
    expect(standalone.renderer.root.findDescendantById("review-running-status")).toBeDefined()
    expect(standalone.captureCharFrame()).not.toContain("nicht möglich")
    commands.get("guided-review.read")?.()
    commands.get("guided-review.expand")?.()
    await standalone.waitForFrame((frame) => frame.includes("1/1 Schritte gelesen") && frame.includes("+ xxx"))
    releaseSecond()
    await synthesisPending
    await standalone.waitForFrame((frame) => frame.includes("1/2 Schritte gelesen") && frame.includes("+ xxx"))
    expect(standalone.captureCharFrame()).toContain("Lesepfad zusammenführen")
    releaseSynthesis()
    await incremental
    await standalone.waitForFrame((frame) => frame.includes("Gemeinsamer Walkthrough"))
    expect(standalone.captureCharFrame()).toContain("1/2 Schritte gelesen")
    expect(standalone.captureCharFrame()).toContain("+ xxx")
    expect(standalone.captureCharFrame()).not.toContain("Vorläufige Teilanalysen")
    expect(standalone.renderer.root.findDescendantById("review-running-status")).toBeUndefined()

    // Refresh discards even a valid partial report, despite an unchanged diff;
    // a late response from the aborted request cannot put it back.
    let releaseCanceled!: () => void
    let cancelStarted!: () => void
    const cancelPending = new Promise<void>((resolve) => { cancelStarted = resolve })
    request = 0
    pauseGeneration = async () => {
      if (++request === 2) await new Promise<void>((resolve) => { releaseCanceled = resolve; cancelStarted() })
    }
    const canceled = commands.get("guided-review.generate")?.()
    await cancelPending
    await standalone.waitForFrame((frame) => frame.includes("Vorläufige Teilanalysen"))
    await commands.get("guided-review.refresh")?.()
    await standalone.waitForFrame((frame) => frame.includes("Rohdiff"))
    releaseCanceled()
    await canceled
    await standalone.flush()
    expect(standalone.captureCharFrame()).not.toContain("Teilanalyse bereit")
    expect(standalone.captureCharFrame()).not.toContain("Schritt 1/1")

    const validResponse = generationResponse
    pauseGeneration = undefined
    generationResponse = (prompt) => {
      if (prompt.includes('"id":"h2"')) throw new Error("Teilrequest fehlgeschlagen")
      return validResponse!(prompt)
    }
    await commands.get("guided-review.generate")?.()
    await standalone.flush()
    expect(standalone.captureCharFrame()).toContain("Teilrequest fehlgeschlagen")
    expect(standalone.captureCharFrame()).toContain("Vorläufige Teilanalysen wurden verworfen")
    expect(standalone.captureCharFrame()).not.toContain("Teilabschnitt")
    generationResponse = validResponse

    // A worktree change during generation keeps the finished walkthrough and warns about it.
    pauseGeneration = undefined
    changeDuringGeneration = true
    await commands.get("guided-review.generate")?.()
    await standalone.waitForFrame((frame) => frame.includes("Dateien haben sich geändert"))
    expect(standalone.captureCharFrame()).toContain("Teilabschnitt")
    expect(standalone.captureCharFrame()).not.toContain("Vorläufige Teilanalysen")
    expect(createdSessions).toBe(removedSessions)
    commands.get("guided-review.close")?.()
    expect(navigations.at(-1)).toEqual({ type: "home" })
  } finally {
    await standalone.dispose()
  }
})
