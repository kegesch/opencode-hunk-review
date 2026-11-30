const manifest = await Bun.file(new URL("../package.json", import.meta.url)).json()
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME
if (!tag || tag !== `v${manifest.version}`) {
  throw new Error(`Release tag ${tag ?? "(missing)"} must equal v${manifest.version}`)
}
const changelog = await Bun.file(new URL("../CHANGELOG.md", import.meta.url)).text()
if (!changelog.includes(`## ${manifest.version}`)) throw new Error(`Missing changelog entry for ${manifest.version}`)
const sandbox = await Bun.file(new URL("../sandbox/opencode-hunk-review/spec.yaml", import.meta.url)).text()
const pin = sandbox.match(/github:kegesch\/opencode-hunk-review#(v\d+\.\d+\.\d+)(?=["'\s])/)
if (pin?.[1] !== tag) throw new Error(`Sandbox plugin pin ${pin?.[1] ?? "(missing)"} must equal ${tag}`)
console.log(`Release OK: ${tag}`)
