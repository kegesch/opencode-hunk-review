const manifest = await Bun.file(new URL("../package.json", import.meta.url)).json()
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME
if (!tag || tag !== `v${manifest.version}`) {
  throw new Error(`Release tag ${tag ?? "(missing)"} must equal v${manifest.version}`)
}
const changelog = await Bun.file(new URL("../CHANGELOG.md", import.meta.url)).text()
if (!changelog.includes(`## ${manifest.version}`)) throw new Error(`Missing changelog entry for ${manifest.version}`)
console.log(`Release OK: ${tag}`)
