import { expect, test } from "bun:test"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { RGBA } from "@opentui/core"
import type { CodeRenderable, DiffRenderable, SimpleHighlight } from "@opentui/core"
import { MockTreeSitterClient } from "@opentui/core/testing"
import { testRender } from "@opentui/solid"
import { HunkDiff, displayMetadataPatch, displayPatch } from "../src/features/diff/hunk-diff"
import { indexHunks } from "../src/features/diff/model"
import type { FileDiff } from "../src/features/diff/model"
import { themeFixture } from "./theme-fixture"

const file = (patch: string): FileDiff => ({ file: "example.ts", patch, additions: 1, deletions: 1, status: "modified" })

test("metadata display hides bookkeeping but preserves meaningful changes and original evidence", () => {
  for (const mode of ["new", "deleted"]) {
    const original = `diff --git a/example.ts b/example.ts\n${mode} file mode 100644\nindex 0000000..1234567\n--- /dev/null\n+++ b/example.ts`
    const hunk = indexHunks([file(original)])[0]
    expect(displayMetadataPatch(hunk)).toBe("")
    expect(hunk.patch).toBe(original)
  }
  for (const meaningful of ["old mode 100644\nnew mode 100755", "new file mode 100755",
    "new file mode 120000", "rename from old.ts\nrename to example.ts", "Binary files differ"]) {
    const original = `diff --git a/old.ts b/example.ts\n${meaningful}\n--- a/old.ts\n+++ b/example.ts`
    const hunk = indexHunks([file(original)])[0]
    expect(displayMetadataPatch(hunk)).toBe(meaningful)
    expect(hunk.patch).toBe(original)
  }
})

test("display clipping adjusts only the visible hunk counts and keeps the original evidence", () => {
  const original = `@@ -10,1000 +20,1000 @@\n${Array.from({ length: 1000 }, (_, index) => ` context ${index}`).join("\n")}`
  const hunk = indexHunks([file(original)])[0]
  const clipped = displayPatch(hunk)
  expect(clipped.split("\n")).toHaveLength(800)
  expect(clipped).toStartWith("@@ -10,799 +20,799 @@")
  expect(indexHunks([file(clipped)])[0].complete).toBe(true)
  expect(hunk.patch).toBe(original)
  expect(displayPatch(hunk, 20)).toStartWith("@@ -10,19 +20,19 @@")
})

test("native hunk diff shows actual line numbers, syntax token colors and diff backgrounds", async () => {
  const patch = '@@ -10 +20 @@\n-const old = 1;\n+const value = "hello";'
  const hunk = indexHunks([file(patch)])[0]
  const theme = themeFixture("dark")
  const ctx = { theme } as unknown as Context
  const treeSitter = new MockTreeSitterClient({ autoResolveTimeout: 0 })
  const content = 'const old = 1;\nconst value = "hello";'
  const highlights: SimpleHighlight[] = [
    [0, 5, "keyword"], [content.indexOf("const", 5), content.indexOf("const", 5) + 5, "keyword"],
    [content.indexOf('"hello"'), content.indexOf('"hello"') + 7, "string"],
  ]
  treeSitter.setMockResult({ highlights })
  const view = await testRender(() => (
    <PluginContextProvider value={ctx}><HunkDiff hunk={hunk} treeSitterClient={treeSitter} /></PluginContextProvider>
  ), { width: 80, height: 10 })
  try {
    await view.flush()
    const code = view.renderer.root.findDescendantById(`review-diff-${hunk.id}-left-code`) as CodeRenderable
    await code.highlightingDone
    await view.flush()
    const frame = view.captureCharFrame()
    expect(frame).toContain("10 - const old = 1;")
    expect(frame).toContain('20 + const value = "hello";')
    expect(frame).not.toContain("Error parsing diff")
    const spans = view.captureSpans().lines.flatMap((line) => line.spans)
    const keyword = spans.find((span) => span.text.includes("const"))!
    const string = spans.find((span) => span.text.includes('"hello"'))!
    expect(keyword.fg.equals(RGBA.fromHex(theme.syntax.keyword))).toBe(true)
    expect(string.fg.equals(RGBA.fromHex(theme.syntax.string))).toBe(true)
    expect(string.bg.equals(RGBA.fromHex(theme.diff.background.added))).toBe(true)
    const diff = view.renderer.root.findDescendantById(`review-diff-${hunk.id}`) as DiffRenderable
    expect(diff.diff).toBe(patch)
    expect(diff.view).toBe("unified")
    expect(diff.showLineNumbers).toBe(true)
  } finally {
    await view.dispose()
    await treeSitter.destroy()
  }
})
