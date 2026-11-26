import { expect, test } from "bun:test"
import { preparePrompt } from "../src/features/walkthrough/analysis"
import type { FileDiff } from "../src/features/diff/model"
import type { Report } from "../src/features/walkthrough/model"
import { combineReports, generateWalkthrough } from "../src/features/walkthrough/walkthrough"

const file = (name: string, size = 1500): FileDiff => ({ file: name, patch: `@@ -1 +1 @@\n-old\n+${"x".repeat(size)}`, additions: 1, deletions: 1, status: "modified" })
const data = (prompt: string): { id?: string; hunks?: string[]; patch?: string; part?: number }[] => JSON.parse(prompt.split("<diff-data>\n")[1].split("\n</diff-data>")[0])
function response(ids: string[], prose = "Verhalten erklärt") {
  return { text: JSON.stringify({ overview: "Gesamter Lesepfad", steps: Array.from({ length: Math.ceil(ids.length / 40) }, (_, index) => ({
    title: "Zusammenhängender Aspekt", prose, hunks: ids.slice(index * 40, (index + 1) * 40), importance: "normal", observations: [],
  })) }) }
}

test("small changes still use exactly one request", async () => {
  const prepared = preparePrompt([file("a.ts", 10)])
  let calls = 0
  const result = await generateWalkthrough(prepared, async (prompt) => {
    calls++
    return response(data(prompt).map((entry) => entry.id!))
  }, new AbortController().signal)
  expect(calls).toBe(1)
  expect(result.requests).toBe(1)
  expect(result.report.steps[0].hunks[0].patch).toBe(prepared.hunks[0].patch)
})

test("large changes use several analyses and a common cross-batch reading path", async () => {
  const files = Array.from({ length: 20 }, (_, index) => file(`src/${index}.ts`))
  const prepared = preparePrompt(files, "Deutsch", 9000)
  expect(prepared.batches.length).toBeGreaterThan(1)
  const prompts: string[] = []
  const progress: string[] = []
  const result = await generateWalkthrough(prepared, async (prompt) => {
    prompts.push(prompt)
    return response([...new Set(data(prompt).flatMap((entry) => entry.id ? [entry.id] : entry.hunks!))])
  }, new AbortController().signal, (message) => progress.push(message))
  expect(result.requests).toBe(prepared.batches.length + 1)
  expect(result.combined).toBe(true)
  expect(prompts.every((prompt) => prompt.length <= prepared.budget)).toBe(true)
  expect(prompts.at(-1)).not.toContain("+xxx")
  expect(progress.at(-1)).toContain("Lesepfad zusammenführen")
  expect(new Set(result.report.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id))).size).toBe(files.length)
  expect(result.report.steps[0].hunks.length).toBe(files.length)
})

test("validated partial analyses are published before the next request and stay available during synthesis", async () => {
  const prepared = preparePrompt([file("a.ts", 9000), file("b.ts", 9000)], "Deutsch", 9000)
  const published: Report[] = []
  let analyses = 0
  const result = await generateWalkthrough(prepared, async (prompt) => {
    const rows = data(prompt)
    if (rows[0].id) {
      expect(published).toHaveLength(analyses)
      return response([...new Set(rows.map((row) => row.id!))], `Analyse ${++analyses}`)
    }
    expect(published).toHaveLength(prepared.batches.length)
    expect(new Set(published.at(-1)!.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id)))).toEqual(new Set(["h1", "h2"]))
    return response([...new Set(rows.flatMap((row) => row.hunks!))], "Gemeinsamer Lesepfad")
  }, new AbortController().signal, undefined, (report) => published.push(report))
  expect(result.combined).toBe(true)
  expect(published[0].steps[0].prose).toBe("Analyse 1")
  expect(published.at(-1)!.overview).not.toContain("nicht möglich")
  expect(published.at(-1)!.steps.some((step) => step.prose.includes("Analyse 1"))).toBe(true)
  expect(result.report.steps[0].prose).toBe("Gemeinsamer Lesepfad")
})

test("canceled and invalid responses are never published", async () => {
  const prepared = preparePrompt([file("a.ts", 10)])
  const published: Report[] = []
  const publish = (report: Report) => { published.push(report) }
  await expect(generateWalkthrough(prepared, async () => ({ text: "invalid" }), new AbortController().signal,
    undefined, publish)).rejects.toThrow()
  const controller = new AbortController()
  await expect(generateWalkthrough(prepared, async () => {
    controller.abort()
    return response(["h1"])
  }, controller.signal, undefined, publish)).rejects.toThrow()
  expect(published).toHaveLength(0)
})

test("even one huge hunk is analyzed losslessly in pieces and displayed as the original", async () => {
  const original = file("large.ts", 180000)
  const prepared = preparePrompt([original], "Deutsch", 9000)
  const pieces: string[] = []
  const result = await generateWalkthrough(prepared, async (prompt) => {
    const rows = data(prompt)
    for (const row of rows) if (row.patch) pieces.push(row.patch)
    return response(["h1"])
  }, new AbortController().signal)
  expect(pieces.join("")).toBe(original.patch)
  expect(prepared.splitHunks).toBe(1)
  expect(result.report.steps).toHaveLength(1)
  expect(result.report.steps[0].hunks[0].patch).toBe(original.patch)
})

test("JSON escaping, unicode and line boundaries count against each request", () => {
  const original = file("quoted.ts", 1)
  original.patch = "@@ -1 +1 @@\n-old\n+" + '"\\\t😀'.repeat(10000)
  const prepared = preparePrompt([original], "Deutsch", 9000)
  expect(prepared.batches.every((batch) => batch.prompt.length <= prepared.budget)).toBe(true)
  expect(prepared.batches.flatMap((batch) => data(batch.prompt).map((entry) => entry.patch!)).join("")).toBe(original.patch)
})

test("large analysis notes are synthesized hierarchically with bounded requests", async () => {
  const files = Array.from({ length: 40 }, (_, index) => file(`${index}.ts`))
  const prepared = preparePrompt(files, "Deutsch", 9000)
  const progress: string[] = []
  const result = await generateWalkthrough(prepared, async (prompt) => {
    const rows = data(prompt)
    if (rows[0].id) {
      return { text: JSON.stringify({ overview: "Teil", steps: rows.map((row) => ({
        title: "Aspekt", prose: "Beschreibung ".repeat(120), hunks: [row.id], observations: [], importance: "normal",
      })) }) }
    }
    return response([...new Set(rows.flatMap((row) => row.hunks!))])
  }, new AbortController().signal, (message) => progress.push(message))
  expect(progress.some((message) => message.includes("Ebene 2"))).toBe(true)
  expect(result.combined).toBe(true)
  expect(new Set(result.report.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id))).size).toBe(files.length)
})

test("failed synthesis retains all partial explanations, joining duplicate anchors", async () => {
  const prepared = preparePrompt([file("large.ts", 30000)], "Deutsch", 9000)
  let part = 0
  const result = await generateWalkthrough(prepared, async (prompt) => {
    if (!data(prompt)[0].id) throw new Error("synthesis failed")
    return response(["h1"], `Teilanalyse ${++part}`)
  }, new AbortController().signal)
  expect(result.combined).toBe(false)
  expect(result.report.overview).toContain("Eine gemeinsame KI-Zusammenführung war nicht möglich")
  expect(result.report.steps[0].prose).toContain("Teilanalyse 1")
  expect(result.report.steps[0].prose).toContain(`Teilanalyse ${part}`)
  expect(result.report.steps[0].hunks).toHaveLength(1)
})

test("synthesis cannot silently drop an already explained anchor", async () => {
  const prepared = preparePrompt([file("a.ts", 9000), file("b.ts", 9000)], "Deutsch", 9000)
  const result = await generateWalkthrough(prepared, async (prompt) => {
    const rows = data(prompt)
    return response(rows[0].id ? [...new Set(rows.map((row) => row.id!))] : ["h1"])
  }, new AbortController().signal)
  expect(result.combined).toBe(false)
  expect(new Set(result.report.steps.flatMap((step) => step.hunks.map((hunk) => hunk.id)))).toEqual(new Set(["h1", "h2"]))
})

test("canceling stops the request chain and never starts synthesis", async () => {
  const prepared = preparePrompt([file("a.ts", 30000)], "Deutsch", 9000)
  const controller = new AbortController()
  let calls = 0
  await expect(generateWalkthrough(prepared, async () => {
    calls++
    controller.abort()
    return response(["h1"])
  }, controller.signal)).rejects.toThrow()
  expect(calls).toBe(1)
})

test("a failed analysis does not start further paid requests", async () => {
  const prepared = preparePrompt([file("a.ts", 30000)], "Deutsch", 9000)
  let calls = 0
  await expect(generateWalkthrough(prepared, async () => {
    calls++
    return { text: "invalid model output" }
  }, new AbortController().signal)).rejects.toThrow()
  expect(calls).toBe(1)
})

test("invented anchors in partial analyses cannot access hunks in another batch", async () => {
  const prepared = preparePrompt([file("a.ts", 9000), file("b.ts", 9000)], "Deutsch", 9000)
  expect(prepared.batches[0].hunks.some((hunk) => hunk.id === "h2")).toBe(false)
  await expect(generateWalkthrough(prepared, async () => response(["h2"]), new AbortController().signal)).rejects.toThrow("keine gültigen Code-Anker")
})

test("fallback combines transitively overlapping aspects without losing prose", () => {
  const prepared = preparePrompt([file("a.ts", 1), file("b.ts", 1), file("c.ts", 1)])
  const make = (ids: string[], prose: string): Report => ({ overview: "Teil", steps: [{ id: "part", title: "Aspekt", prose,
    hunks: prepared.hunks.filter((hunk) => ids.includes(hunk.id)), importance: "normal", observations: [] }] })
  const combined = combineReports([make(["h1"], "A"), make(["h2", "h3"], "B"), make(["h1", "h2"], "C")])
  expect(combined.steps).toHaveLength(1)
  expect(combined.steps[0].hunks).toHaveLength(3)
  expect(combined.steps[0].prose).toContain("A")
  expect(combined.steps[0].prose).toContain("B")
  expect(combined.steps[0].prose).toContain("C")
})
