import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { testRender } from "@opentui/solid"
import { createSignal, Show } from "solid-js"
import { RunningStatus } from "../src/shared/ui/spinner"
import { themeFixture } from "./theme-fixture"

test("running status animates, updates its phase and disappears at completion", async () => {
  const [running, setRunning] = createSignal(true)
  const [phase, setPhase] = createSignal("Code-Analyse 1/2")
  const ctx = { theme: themeFixture("dark") } as unknown as Context
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}>
      <Show when={running()}><RunningStatus label="KI-Walkthrough läuft" message={phase()} /></Show>
    </PluginContextProvider>
  ), { width: 100, height: 5 })
  try {
    await view.flush()
    const initial = view.captureCharFrame()
    expect(initial).toContain("⠋ KI-Walkthrough läuft · Code-Analyse 1/2 · 0:00")
    // Exercise the real animation timer, not an AI/provider request.
    await Bun.sleep(150)
    await view.flush()
    expect(view.captureCharFrame()).not.toBe(initial)
    setPhase("Lesepfad zusammenführen")
    await view.flush()
    expect(view.captureCharFrame()).toContain("Lesepfad zusammenführen")
    setRunning(false)
    await view.flush()
    expect(view.captureCharFrame()).not.toContain("KI-Walkthrough läuft")
  } finally {
    await view.dispose()
  }
})
