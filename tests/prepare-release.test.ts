import { describe, expect, test } from "bun:test"
import { prepareRelease, prepareSandboxRelease } from "../scripts/prepare-release"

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

describe("sandbox release preparation", () => {
  const spec = '# syntax=docker/sandbox-kit:3\nschemaVersion: "3"\nkind: mixin\nversion: 1.2.3\nrequires: ["opencode"]\ncommand: "opencode plugin add github:kegesch/opencode-hunk-review#v0.1.0"\n'

  test("updates only the plugin pin and independent kit patch version", () => {
    expect(prepareSandboxRelease(spec, "v0.2.0")).toBe(
      spec.replace("version: 1.2.3", "version: 1.2.4").replace("#v0.1.0", "#v0.2.0"),
    )
  })

  test("does not bump a kit that already points to the target release", () => {
    expect(prepareSandboxRelease(spec, "v0.1.0")).toBe(spec)
    const updated = prepareSandboxRelease(spec, "v0.1.1")
    expect(prepareSandboxRelease(updated, "v0.1.1")).toBe(updated)
  })

  test("rejects missing or ambiguous pins without silently changing the kit", () => {
    expect(() => prepareSandboxRelease(spec.replace("#v0.1.0", "#main"), "v0.1.1")).toThrow("exactly one pinned")
    expect(() => prepareSandboxRelease(`${spec}${spec}`, "v0.1.1")).toThrow("exactly one stable version")
    expect(() => prepareSandboxRelease(`${spec}other: github:kegesch/opencode-hunk-review#v0.1.0\n`, "v0.1.1")).toThrow("exactly one pinned")
  })

  test("rejects invalid target or kit versions", () => {
    expect(() => prepareSandboxRelease(spec, "main")).toThrow("Invalid sandbox release tag")
    expect(() => prepareSandboxRelease(spec.replace("version: 1.2.3", "version: latest"), "v0.1.1")).toThrow("stable version")
    expect(() => prepareSandboxRelease(spec.replace("version: 1.2.3", "version: 1.2.9007199254740991"), "v0.1.1")).toThrow("Next sandbox kit version is too large")
  })

  test("preserves the real descriptor's schema, capabilities and installation user", async () => {
    const original = await Bun.file(new URL("../sandbox/opencode-hunk-review/spec.yaml", import.meta.url)).text()
    const result = prepareSandboxRelease(original, "v99.0.0")
    const withoutVersionAndPin = (text: string) => text
      .replace(/^version: .+$/m, "version: KIT")
      .replace(/opencode-hunk-review#v\d+\.\d+\.\d+/, "opencode-hunk-review#PLUGIN")
    expect(withoutVersionAndPin(result)).toBe(withoutVersionAndPin(original))
  })
})
