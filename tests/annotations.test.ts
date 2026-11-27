import { expect, test } from "bun:test"
import type { OpenCodeClient } from "@opencode/client"
import { indexHunks } from "../src/features/diff/model"
import type { FileDiff } from "../src/features/diff/model"
import { annotationStale, parseRange, reviewMessage } from "../src/features/review/annotations"
import type { Annotation } from "../src/features/review/annotations"
import { sendFeedback } from "../src/features/review/feedback"

const files: FileDiff[] = [{ file: "src/a.ts", patch: "@@ -10,3 +20,3 @@\n context\n-old\n+new\n tail", additions: 1, deletions: 1, status: "modified" }]
const hunk = indexHunks(files)[0]
const note: Annotation = { id: "note", hunk, comment: "Fallback nötig?", snapshot: "original", comparison: "working" }

test("line ranges validate old and new sides against original hunk evidence", () => {
  expect(parseRange(hunk, "new", "20-22")).toEqual({ side: "new", start: 20, end: 22 })
  expect(parseRange(hunk, "old", "11")).toEqual({ side: "old", start: 11, end: 11 })
  for (const input of ["10", "19-21", "22-23", "22-20", "0", "x", "1-99999999999999999"]) {
    expect(() => parseRange(hunk, "new", input)).toThrow()
  }
  expect(() => parseRange({ ...hunk, patch: "binary", newStart: 0 }, "new", "1")).toThrow()
})

test("staleness is tied to exact evidence and comparison, not positional hunk IDs", () => {
  expect(annotationStale(note, files, "working")).toBe(false)
  const added: FileDiff = { ...files[0], file: "0.ts" }
  expect(annotationStale(note, [added, ...files], "working")).toBe(false)
  expect(annotationStale(note, [{ ...files[0], patch: files[0].patch.replace("new", "changed") }], "working")).toBe(true)
  expect(annotationStale(note, files, "branch")).toBe(true)
  expect(annotationStale(note, [], "working")).toBe(true)
})

test("feedback contains complete original code, comments, side and stale basis", () => {
  const { text } = reviewMessage([{ ...note, range: parseRange(hunk, "old", "11") }], [], "working")
  const data = JSON.parse(text.slice(text.indexOf("{\n")))
  expect(data.comments[0]).toMatchObject({ hunkId: "diff1", comment: note.comment,
    range: { side: "old", start: 11, end: 11 }, stale: true, snapshot: "original" })
  expect(data.hunks[0]).toEqual({ id: "diff1", file: "src/a.ts", originalDiff: hunk.patch, complete: true })
  expect(text).toContain("Keine Codeänderungen")
  expect(() => reviewMessage([], files, "working")).toThrow()
  expect(() => reviewMessage([{ ...note, hunk: { ...hunk, file: ".env" } }], files, "working")).toThrow("Secret-Datei")
  expect(() => reviewMessage([{ ...note, hunk: { ...hunk, patch: "x".repeat(60001) } }], files, "working")).toThrow("nicht gekürzt")
})

test("repeated original hunks are sent once while each comment retains its basis and range", () => {
  const prepared = reviewMessage([note, { ...note, id: "second", comment: "Andere Frage", snapshot: "other",
    comparison: "branch", range: parseRange(hunk, "new", "21"), hunk: { ...hunk, id: "h99" } }], files, "working")
  const data = JSON.parse(prepared.text.slice(prepared.text.indexOf("{\n")))
  expect(prepared).toMatchObject({ commentCount: 2, hunkCount: 1, repeatedHunks: 1 })
  expect(data.hunks).toHaveLength(1)
  expect(data.hunks[0].originalDiff).toBe(hunk.patch)
  expect(data.comments).toHaveLength(2)
  expect(data.comments[0]).toMatchObject({ hunkId: "diff1", stale: false, snapshot: "original", comparison: "working" })
  expect(data.comments[1]).toMatchObject({ hunkId: "diff1", stale: true, snapshot: "other", comparison: "branch",
    comment: "Andere Frage", range: { side: "new", start: 21, end: 21 } })
})

test("different revisions, paths and completeness never share a deduplicated hunk", () => {
  const prepared = reviewMessage([note,
    { ...note, hunk: { ...hunk, patch: hunk.patch.replace("new", "changed") } },
    { ...note, hunk: { ...hunk, file: "src/b.ts" } },
    { ...note, hunk: { ...hunk, complete: false } },
  ], files, "working")
  const data = JSON.parse(prepared.text.slice(prepared.text.indexOf("{\n")))
  expect(prepared).toMatchObject({ hunkCount: 4, repeatedHunks: 0 })
  expect(new Set(data.comments.map((comment: { hunkId: string }) => comment.hunkId)).size).toBe(4)
  expect(data.comments.map((comment: { stale: boolean }) => comment.stale)).toEqual([false, true, true, true])
})

test("the message budget is applied after lossless hunk deduplication", () => {
  const large = { ...note, hunk: { ...hunk, patch: "x".repeat(35000) } }
  const prepared = reviewMessage([large, { ...large, id: "second", comment: "Zweite Frage" }], [], "working")
  expect(prepared.text.length).toBeLessThan(60000)
  expect(prepared.text.match(/"originalDiff"/g)).toHaveLength(1)
  expect(prepared).toMatchObject({ commentCount: 2, hunkCount: 1, repeatedHunks: 1 })
})

test("current conversation receives one queued message without creating or changing a session", async () => {
  const calls: unknown[] = []
  const client = { session: {
    create: async () => { throw new Error("Must not create") },
    prompt: async (input: unknown) => { calls.push(input) },
  } } as unknown as OpenCodeClient
  expect(await sendFeedback(client, { sessionID: "current", directory: "/project", text: "Review" })).toBe("current")
  expect(calls).toEqual([{ sessionID: "current", text: "Review", delivery: "queue" }])
})

test("separate review session persists, has the project/model, no parent history and tools denied", async () => {
  let created: unknown
  let prompted: unknown
  const client = { session: {
    create: async (input: unknown) => { created = input; return { id: "review" } },
    prompt: async (input: unknown) => { prompted = input },
    remove: async () => { throw new Error("Must persist") },
  } } as unknown as OpenCodeClient
  const model = { providerID: "fixture", id: "model", variant: "high" }
  expect(await sendFeedback(client, { directory: "/project", text: "Review", model })).toBe("review")
  expect(created).toEqual({ location: { directory: "/project" }, model, title: "Guided Review · Kommentare",
    metadata: { origin: "guided-review" }, permissions: [{ action: "*", resource: "*", effect: "deny" }] })
  expect(prompted).toEqual({ sessionID: "review", text: "Review", delivery: "queue" })
})

test("failed handoff identifies the retained session and warns about possible admission", async () => {
  const client = { session: {
    create: async () => ({ id: "retained" }), prompt: async () => { throw new Error("network") },
  } } as unknown as OpenCodeClient
  await expect(sendFeedback(client, { directory: "/project", text: "Review" })).rejects.toThrow("Session retained")
})
