function stableVersion(value: string): number[] | undefined {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return
  const parts = value.split(".").map(Number)
  if (!parts.every(Number.isSafeInteger)) throw new Error(`Version is too large: ${value}`)
  return parts
}

function compareVersions(a: number[], b: number[]): number {
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!
}

export function prepareSandboxRelease(spec: string, tag: string): string {
  if (!tag.startsWith("v") || !stableVersion(tag.slice(1))) throw new Error(`Invalid sandbox release tag: ${tag}`)
  const versions = [...spec.matchAll(/^version:[ \t]+([^\s]+)[ \t]*\r?$/gm)]
  const version = versions.length === 1 ? stableVersion(versions[0]![1]!) : undefined
  if (!version) throw new Error("Sandbox kit must have exactly one stable version")
  const pinPattern = /github:kegesch\/opencode-hunk-review#v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?=["'\s])/g
  const pins = [...spec.matchAll(pinPattern)]
  if (pins.length !== 1) throw new Error("Sandbox kit must have exactly one pinned plugin release")
  const pin = `github:kegesch/opencode-hunk-review#${tag}`
  if (pins[0]![0] === pin) return spec
  const next = [version[0]!, version[1]!, version[2]! + 1]
  if (!next.every(Number.isSafeInteger)) throw new Error("Next sandbox kit version is too large")
  return spec
    .replace(/^(version:[ \t]+)[^\s]+/m, (_, prefix: string) => `${prefix}${next.join(".")}`)
    .replace(pinPattern, pin)
}

export function prepareRelease(input: {
  manifest: string
  changelog: string
  tags: string[]
  date: string
  summary: string
}): { tag: string; manifest: string; changelog: string } {
  const manifest = JSON.parse(input.manifest) as { version: string }
  const current = stableVersion(manifest.version)
  if (!current) throw new Error(`Automatic releases require a stable package version: ${manifest.version}`)
  const published = input.tags
    .filter((tag) => tag.startsWith("v"))
    .map((tag) => stableVersion(tag.slice(1)))
    .filter((version): version is number[] => !!version)
    .sort(compareVersions)
    .at(-1)
  // Respect an explicit minor/major bump; otherwise advance past every existing stable tag.
  const next = published && compareVersions(current, published) <= 0
    ? [published[0]!, published[1]!, published[2]! + 1]
    : current
  if (!next.every(Number.isSafeInteger)) throw new Error("Next version is too large")
  const version = next.join(".")
  const heading = `## ${version} — ${input.date}`
  const unreleased = /^## Unreleased[^\S\r\n]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m
  const section = input.changelog.match(unreleased)
  if (!section) throw new Error("Missing Unreleased changelog section")
  const notes = section[1]!.trim() || input.summary.trim()
  if (!notes) throw new Error("No release notes available")
  // A maintainer may already have written the version's changelog entry.
  const existing = new RegExp(`^## ${version.replaceAll(".", "\\.")}(?:\\s|$)`, "m")
  let changelog = existing.test(input.changelog)
    ? input.changelog.replace(unreleased, "## Unreleased\n\n")
    : input.changelog.replace(unreleased, () => `## Unreleased\n\n${heading}\n\n${notes}\n\n`)
  if (existing.test(input.changelog) && section[1]!.trim()) {
    changelog = changelog.replace(
      new RegExp(`(^## ${version.replaceAll(".", "\\.")}[^\\n]*\\n)`, "m"),
      (_, heading: string) => `${heading}\n${section[1]!.trim()}\n`,
    )
  }
  const updatedManifest = input.manifest.replace(
    /("version"\s*:\s*")[^"]+"/,
    (_, prefix: string) => `${prefix}${version}"`,
  )
  return { tag: `v${version}`, manifest: updatedManifest, changelog }
}

if (import.meta.main) {
  function git(args: string[]): string {
    const result = Bun.spawnSync(["git", ...args])
    if (result.exitCode !== 0) throw new Error(result.stderr.toString())
    return result.stdout.toString().trim()
  }
  const tags = git(["tag", "--list", "v*", "--sort=-version:refname"]).split("\n").filter(Boolean)
  const previous = tags.find((tag) => stableVersion(tag.slice(1)))
  const summary = git(["log", "--format=- %s", previous ? `${previous}..HEAD` : "HEAD"])
  const result = prepareRelease({
    manifest: await Bun.file("package.json").text(),
    changelog: await Bun.file("CHANGELOG.md").text(),
    tags,
    date: new Date().toISOString().slice(0, 10),
    summary,
  })
  const sandboxPath = "sandbox/opencode-hunk-review/spec.yaml"
  const sandbox = prepareSandboxRelease(await Bun.file(sandboxPath).text(), result.tag)
  await Bun.write("package.json", result.manifest)
  await Bun.write("CHANGELOG.md", result.changelog)
  await Bun.write(sandboxPath, sandbox)
  console.log(result.tag)
}
