import { expect, test } from "bun:test"
import type { FileDiff } from "../src/features/diff/model"
import { touchedModules } from "../src/features/review/modules"

const file = (path: string, additions = 1, deletions = 2): FileDiff => ({
  file: path, additions, deletions, patch: "", status: "modified",
})

test("compresses directory chains, groups multi-file children and keeps singleton descendants local", () => {
  const files = [file("README.md", 2, 0), file("src/features/review/view.tsx", 5, 1),
    file("src/features/review/stream.tsx", 3, 2), file("src/features/walkthrough/model.ts", 4, 1),
    file("src/features/walkthrough/analysis.ts", 6, 3), file("src/features/misc/one.ts", 1, 1)]
  const modules = touchedModules(files)
  expect(modules.map((module) => module.path)).toEqual(["", "src/features"])
  const root = modules[0]
  expect(root.files.map((entry) => entry.file)).toEqual(["README.md"])
  const src = modules[1]
  expect([src.count, src.additions, src.deletions]).toEqual([5, 19, 8])
  expect(src.children.map((child) => child.path)).toEqual(["src/features/review", "src/features/walkthrough"])
  expect(src.files.map((entry) => entry.file)).toEqual(["src/features/misc/one.ts"])
  expect(src.children[0].files.map((entry) => entry.file)).toEqual(["src/features/review/stream.tsx", "src/features/review/view.tsx"])
  expect(touchedModules([...files].reverse())).toEqual(modules)
})

test("preserves top-level groups, direct files, empty input and single-file paths", () => {
  expect(touchedModules([])).toEqual([])
  const modules = touchedModules([file("src/index.ts"), file("src/nested/one.ts"), file("tests/unit/a.ts"), file("Makefile")])
  expect(modules.map((module) => module.path)).toEqual(["", "src", "tests/unit"])
  expect(modules[1].files.map((entry) => entry.file)).toEqual(["src/index.ts", "src/nested/one.ts"])
  expect(modules[1].children).toEqual([])
  expect(modules[2].count).toBe(1)
})
