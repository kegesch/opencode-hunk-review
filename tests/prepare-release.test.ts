import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareRelease } from "../scripts/prepare-release"

const manifest = '{\n  "name": "opencode-hunk-review",\n  "version": "0.1.0"\n}\n'
const changelog = "# Changelog\n\n## Unreleased\n\n- New feature.\n\n## 0.1.0 — 2026-11-26\n\n- MVP.\n"
const input = { manifest, changelog, tags: ["v0.1.0"], date: "2026-11-30", summary: "- Commit summary." }

describe("automatic release preparation", () => {
  test("bumps patch and moves Unreleased notes without changing older entries", () => {
    const result = prepareRelease(input)
    expect(result.tag).toBe("v0.1.1")
    expect(result.manifest).toBe(manifest.replace('"0.1.0"', '"0.1.1"'))
    expect(result.changelog).toBe(changelog.replace(
      "## Unreleased\n\n",
      "## Unreleased\n\n## 0.1.1 — 2026-11-30\n\n",
    ))
  })

  test("sorts stable tags numerically and never reuses an existing version", () => {
    const result = prepareRelease({ ...input, tags: ["v0.1.9", "v0.1.10", "v0.2.0-beta.1", "other"] })
    expect(result.tag).toBe("v0.1.11")
  })

  test("respects an explicit version bump", () => {
    expect(prepareRelease({ ...input, manifest: manifest.replace("0.1.0", "0.2.0") }).tag).toBe("v0.2.0")
  })

  test("uses the current version for the first release", () => {
    expect(prepareRelease({ ...input, tags: [] }).tag).toBe("v0.1.0")
  })

  test("uses commit subjects when Unreleased is empty", () => {
    const result = prepareRelease({ ...input, changelog: changelog.replace("- New feature.\n\n", "") })
    expect(result.changelog).toContain("## 0.1.1 — 2026-11-30\n\n- Commit summary.")
  })

  test("preserves literal replacement patterns in release notes", () => {
    const result = prepareRelease({ ...input, changelog: changelog.replace("New feature.", () => "Keep $& and $' literal.") })
    expect(result.changelog).toContain("- Keep $& and $' literal.")
  })

  test("supports a changelog with no older releases", () => {
    const result = prepareRelease({ ...input, tags: [], changelog: "# Changelog\n\n## Unreleased\n\n- First release.\n" })
    expect(result.changelog).toContain("## 0.1.0 — 2026-11-30\n\n- First release.")
  })

  test("preserves a manually prepared changelog entry and merges pending notes", () => {
    const result = prepareRelease({ ...input, changelog: `${changelog}\n## 0.1.1 — 2026-11-30\n\n- Prepared notes.\n` })
    expect(result.changelog.match(/^## 0\.1\.1/gm)).toHaveLength(1)
    expect(result.changelog).toContain("- New feature.")
    expect(result.changelog).toContain("- Prepared notes.")
    expect(result.changelog).toStartWith("# Changelog\n\n## Unreleased\n\n## 0.1.0")
  })

  test("rejects missing changelog sections and prerelease package versions", () => {
    expect(() => prepareRelease({ ...input, changelog: "# Changelog\n" })).toThrow("Missing Unreleased")
    expect(() => prepareRelease({ ...input, manifest: manifest.replace("0.1.0", "0.2.0-beta.1") })).toThrow("stable package version")
  })

  test("rejects versions that cannot safely be incremented", () => {
    expect(() => prepareRelease({ ...input, tags: ["v0.1.9007199254740991"] })).toThrow("Next version is too large")
  })
})

test("automatic release CLI leaves the main-tracking sandbox descriptor unchanged", async () => {
  const temporaryRoot = process.env.RUNNER_TEMP ?? "/tmp/opencode"
  await mkdir(temporaryRoot, { recursive: true })
  const directory = await mkdtemp(join(temporaryRoot, "prepare-release-"))
  try {
    const spec = await Bun.file(new URL("../sandbox/opencode-hunk-review/spec.yaml", import.meta.url)).text()
    expect(spec).toContain('opencode plugin add github:kegesch/opencode-hunk-review#main"')
    const sandboxPath = `${directory}/sandbox/opencode-hunk-review/spec.yaml`
    await Bun.write(`${directory}/package.json`, manifest)
    await Bun.write(`${directory}/CHANGELOG.md`, changelog)
    await Bun.write(sandboxPath, spec)
    const run = (command: string[]) => {
      const result = Bun.spawnSync(command, { cwd: directory })
      if (result.exitCode !== 0) throw new Error(`${command.join(" ")} failed:\n${result.stderr.toString()}`)
      return result.stdout.toString().trim()
    }
    run(["git", "init"])
    run(["git", "-c", "user.name=Release Test", "-c", "user.email=release@example.com", "commit", "--allow-empty", "-m", "Initial commit"])
    run(["git", "tag", "v0.1.0"])
    const script = fileURLToPath(new URL("../scripts/prepare-release.ts", import.meta.url))
    expect(run([process.execPath, script])).toBe("v0.1.1")
    expect(await Bun.file(`${directory}/package.json`).json()).toHaveProperty("version", "0.1.1")
    expect(await Bun.file(`${directory}/CHANGELOG.md`).text()).toContain("## 0.1.1")
    expect(await Bun.file(sandboxPath).text()).toBe(spec)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
