import { dirname, relative, resolve } from "node:path"

const root = resolve(import.meta.dir, "../src")
const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(root)].map((file) => resolve(root, file))
const graph = new Map<string, string[]>()
const slice = (file: string) => relative(root, file).split("/").slice(0, 2).join("/")
const allowed: Record<string, string[]> = {
  "features/diff": ["features/diff", "shared/text.ts", "shared/ui"],
  "features/walkthrough": ["features/walkthrough", "features/diff", "shared/text.ts"],
  "features/review": ["features/review", "features/walkthrough", "features/diff", "shared/text.ts", "shared/ui"],
  "shared/ui": ["shared/ui", "shared/text.ts"],
  "shared/text.ts": [],
  "tui.tsx": ["features/review"],
}

for (const file of files) {
  const source = await Bun.file(file).text()
  const dependencies: string[] = []
  for (const match of source.matchAll(/(?:from\s+|import\s*)["'](\.[^"']+)["']/g)) {
    const target = resolve(dirname(file), match[1])
    const dependency = files.find((candidate) => candidate === target || candidate === `${target}.ts` || candidate === `${target}.tsx`)
    if (!dependency) throw new Error(`Unresolved import: ${relative(root, file)} → ${match[1]}`)
    if (!allowed[slice(file)]?.includes(slice(dependency))) {
      throw new Error(`Forbidden slice dependency: ${relative(root, file)} → ${relative(root, dependency)}`)
    }
    dependencies.push(dependency)
  }
  graph.set(file, dependencies)
}

const complete = new Set<string>()
function visit(file: string, stack: string[] = []) {
  if (stack.includes(file)) throw new Error(`Import cycle: ${[...stack, file].map((item) => relative(root, item)).join(" → ")}`)
  if (complete.has(file)) return
  for (const dependency of graph.get(file) ?? []) visit(dependency, [...stack, file])
  complete.add(file)
}
for (const file of files) visit(file)
console.log(`Architecture OK: ${files.length} modules, no forbidden dependencies or cycles.`)
