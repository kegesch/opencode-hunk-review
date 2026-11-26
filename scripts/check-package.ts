import { mkdtemp, mkdir, rm } from "node:fs/promises"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dir, "..")
const manifest = await Bun.file(join(root, "package.json")).json()
const temporaryRoot = process.env.RUNNER_TEMP ?? "/tmp/opencode"
await mkdir(temporaryRoot, { recursive: true })
const temporary = await mkdtemp(join(temporaryRoot, "hunk-review-package-"))

function run(command: string[], cwd: string) {
  const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" })
  if (result.exitCode !== 0) throw new Error(`${command.join(" ")} failed:\n${result.stdout.toString()}\n${result.stderr.toString()}`)
  return result.stdout.toString()
}

try {
  const [packed] = JSON.parse(run(["npm", "pack", "--json", "--ignore-scripts", "--pack-destination", temporary], root))
  const paths = new Set<string>(packed.files.map((file: { path: string }) => file.path))
  for (const path of ["package.json", "README.md", "CHANGELOG.md", "docs/architecture.md", "src/tui.tsx", "src/features/review/view.tsx"]) {
    if (!paths.has(path)) throw new Error(`Package is missing ${path}`)
  }
  for (const path of paths) {
    if (!["package.json", "README.md", "CHANGELOG.md"].includes(path) && !path.startsWith("src/") && !path.startsWith("docs/")) {
      throw new Error(`Unexpected published file: ${path}`)
    }
  }
  if (manifest.private || manifest.exports["./tui"] !== "./src/tui.tsx") throw new Error("Invalid plugin manifest")

  const fixture = join(temporary, "consumer")
  await mkdir(fixture)
  await Bun.write(join(fixture, "package.json"), JSON.stringify({
    private: true, type: "module",
    dependencies: {
      [manifest.name]: `file:${join(temporary, packed.filename)}`,
      "@opentui/core": "0.6.6", "@opentui/solid": "0.6.6", "solid-js": "1.9.12",
    },
  }))
  await Bun.write(join(fixture, "tsconfig.json"), JSON.stringify({ compilerOptions: {
    jsx: "preserve", jsxImportSource: "@opentui/solid",
  } }))
  run(["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"], fixture)
  await Bun.write(join(fixture, "smoke.ts"), `
import { strict as assert } from "node:assert"
import plugin from "${manifest.name}/tui"
const routes = new Map()
const slots = new Map()
let commands = []
let destination
await plugin.setup({
  ui: {
    router: { register: (route) => routes.set(route.name, route), navigate: (value) => destination = value },
    slot: (slot) => slots.set(slot.append, slot.render),
    panel: { open: () => false },
  },
  keymap: { layer: (factory) => commands.push(...factory().commands) },
})
assert.equal(plugin.id, "guided-review")
assert.ok(routes.has("review"))
assert.ok(slots.has("session.panel"))
slots.get("app")()
const open = commands.find((command) => command.slash?.name === "hunk")
assert.ok(open, "installed plugin must register /hunk")
open.run()
assert.deepEqual(destination, { type: "plugin", name: "review" })
console.log("Installed package smoke test OK")
`)
  console.log(run([process.execPath, "--preload", "@opentui/solid/preload", "smoke.ts"], fixture).trim())
  console.log(`Package OK: ${packed.filename}, ${paths.size} files, ${packed.size} bytes.`)
} finally {
  // Only remove the isolated directory created by this check.
  await rm(temporary, { recursive: true, force: true })
}
