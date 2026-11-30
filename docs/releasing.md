# Releasing

## GitHub (default distribution)

Push to `main` to publish a GitHub release automatically after both Linux and macOS CI succeed.
Pull requests and manual CI runs do not publish releases. No npm token or separate tagging step is needed.

The automatic release job:

1. Checks that the tested commit is still the tip of `main`; superseded runs leave releasing to newer CI.
2. Advances the patch version beyond the highest existing stable `v*` tag. An explicit higher version
   in `package.json` is respected, so maintainers can choose a minor or major release.
3. Moves `CHANGELOG.md`'s `Unreleased` notes into the new version entry, falling back to commit subjects
   since the previous stable tag when there are no pending notes.
   Updates the plugin pin in `sandbox/opencode-hunk-review/spec.yaml` to the new tag and increments
   the independent kit patch version when the pin changes.
4. Repeats all checks against the versioned package and creates its tarball.
5. Atomically pushes a release commit updating `package.json`, `CHANGELOG.md` and the sandbox
   descriptor to `main`, together with its annotated tag, then publishes a GitHub release with
   the tarball and SHA-256 checksum.

The release commit uses `[skip ci]`. GitHub's built-in Actions token does not trigger another workflow
for its own pushes, so publication runs directly in the same workflow rather than relying on the tag
push to start another run. Every tested push still at the tip of `main` creates a release, including
documentation-only changes. Normal fast-forward/atomic pushes prevent overwriting concurrent changes
or existing tags; published tags must never be moved.

The repository must allow Actions to write contents and push release commits to `main`. If branch
protection or rulesets prohibit these pushes, an owner must explicitly permit the release automation;
the workflow does not bypass or modify those rules.

### Manual releases and recovery

Manual `v*` tag pushes still publish releases. Update the package version, changelog entry and sandbox
plugin pin (with its own kit version bump) first,
validate with `bun run check:release v0.1.0` (substitute the version), and push an annotated tag.
If publication fails after the automatic commit/tag push, rerun **Release** manually with that existing
tag. Do not rerun automatic version preparation to repair a published tag.

The release workflow verifies tag/version/changelog alignment and the sandbox plugin pin. Manual retries with an existing tag
upload the assets again without moving the tag.

Users install directly from the public repository:

```sh
opencode plugin add github:kegesch/opencode-hunk-review#v0.1.0
```

For opt-in updates from the development branch:

```sh
opencode plugin add github:kegesch/opencode-hunk-review#main
```

OpenCode installs dependencies and recognizes the TUI-only export. No local checkout or build is needed.

## npm (optional)

GitHub installation does not require npm publishing. For registry distribution, a repository maintainer
must first configure the GitHub `npm` environment and its `NPM_TOKEN` secret, using a short-lived
granular npm token authorized to publish `opencode-hunk-review`. Add required reviewers to that
environment if appropriate. Never commit a token to the repository.

Run **Publish npm (optional)** with an existing release tag. It checks the code and installed package
again, then publishes the tarball. Once published, the short installation command is:

```sh
opencode plugin add opencode-hunk-review@0.1.0
```

The first registry publish is not performed automatically by pushing a tag. A version already on npm
cannot be overwritten; release a new version instead. A trusted-publisher/OIDC configuration can
replace token authentication after the initial package setup.

## License

No license grant existed in the MVP. The package is explicitly `UNLICENSED` rather than silently
choosing an open-source license for the author. Public source/installability is not a reuse license;
the owner can choose and add a license in a subsequent release.
