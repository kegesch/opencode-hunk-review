import { expect, test } from "bun:test"
import type { OpenCodeClient } from "@opencode/client"
import { generateInProject } from "../src/features/walkthrough/generate"

function harness() {
  const created: unknown[] = []
  const removed: string[] = []
  let complete: () => Promise<{ text: string }> = async () => ({ text: "OK" })
  let creation: (() => Promise<{ id: string }>) | undefined
  const client = { session: {
    create: async (input: unknown) => { created.push(input); return creation ? creation() : { id: "temporary" } },
    generate: async (input: { sessionID: string }, options: { signal: AbortSignal }) => {
      expect(input.sessionID).toBe("temporary")
      options.signal.throwIfAborted()
      return complete()
    },
    remove: async (input: { sessionID: string }, options: { signal: AbortSignal }) => {
      expect(options.signal.aborted).toBe(false)
      removed.push(input.sessionID)
    },
  } } as unknown as Pick<OpenCodeClient, "session">
  return { client, created, removed,
    complete: (fn: typeof complete) => { complete = fn },
    creation: (fn: NonNullable<typeof creation>) => { creation = fn },
  }
}
const model = { providerID: "project-only", id: "review", variant: "high" }

test("generation resolves model in the project and deletes only its own session", async () => {
  const h = harness()
  expect(await generateInProject(h.client, "/project", model, "Review", new AbortController().signal)).toEqual({ text: "OK" })
  expect(h.created).toEqual([{
    location: { directory: "/project" }, model, title: "Guided Review (temporär)",
    metadata: { origin: "guided-review", temporary: true },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
  }])
  expect(h.removed).toEqual(["temporary"])
})

test("provider failures also clean up", async () => {
  const h = harness()
  h.complete(async () => { throw new Error("provider failed") })
  await expect(generateInProject(h.client, "/project", model, "Review", new AbortController().signal)).rejects.toThrow("provider failed")
  expect(h.removed).toEqual(["temporary"])
})

test("abort removes the server-side session immediately, without waiting for generation", async () => {
  const h = harness()
  const controller = new AbortController()
  let release!: () => void
  let started!: () => void
  const pendingGeneration = new Promise<void>((resolve) => { release = resolve })
  const hasStarted = new Promise<void>((resolve) => { started = resolve })
  h.complete(async () => { started(); await pendingGeneration; return { text: "late" } })
  const pending = generateInProject(h.client, "/project", model, "Review", controller.signal)
  await hasStarted
  controller.abort()
  expect(h.removed).toEqual(["temporary"])
  release()
  await expect(pending).rejects.toThrow()
  expect(h.removed).toEqual(["temporary"])
})

test("abort during session creation still learns the ID and cleans up", async () => {
  const h = harness()
  const controller = new AbortController()
  h.creation(async () => { controller.abort(); return { id: "temporary" } })
  await expect(generateInProject(h.client, "/project", model, "Review", controller.signal)).rejects.toThrow()
  expect(h.removed).toEqual(["temporary"])
})

test("already canceled calls do not create sessions", async () => {
  const h = harness()
  await expect(generateInProject(h.client, "/project", model, "Review", AbortSignal.abort())).rejects.toThrow()
  expect(h.created).toEqual([])
})
