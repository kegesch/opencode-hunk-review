# Releasing

## GitHub (default distribution)

1. Use Bun 1.4.5 and run `bun install --frozen-lockfile` followed by `bun run check`.
2. Update `package.json`'s version and add its entry to `CHANGELOG.md`.
3. Commit and push to `main`; require successful Linux/macOS CI before tagging.
4. Validate the tag: `bun run check:release v0.1.0` (substitute the actual version).
5. Run `git tag -a v0.1.0 -m "Release v0.1.0"` and `git push origin v0.1.0`.

The release workflow repeats all checks, verifies tag/version/changelog alignment and publishes a
GitHub release with the npm-compatible tarball and SHA-256 checksum. It can be rerun manually
with an existing tag; published Git tags must never be moved to different commits.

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
