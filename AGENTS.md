# Repository instructions

## Development and verification

- Use Bun 1.4.5 (`packageManager` and CI); install with `bun install --frozen-lockfile`. CI also uses Node 24 for npm tooling.
- `bun run check` runs **typecheck → architecture check → tests → package smoke test**. There is no separate build, lint, or formatter script.
- For network-free verification with dependencies installed: `bun run typecheck && bun run check:architecture && bun test`.
- Focus a test with `bun test ./tests/generate.test.ts`; select a case with `bun test ./tests/generate.test.ts -t 'abort during session creation'`. Run from the repo root: `bunfig.toml` loads `tests/preload.ts` for OpenTUI/Solid JSX.
- `bun run check:package` requires npm and registry access: it packs the source, installs an isolated consumer, and loads `./tui`. It uses `RUNNER_TEMP` or `/tmp/opencode` and cleans up its fixture. Use `npm pack --ignore-scripts` for a standalone tarball.
- Tests use real OpenTUI rendering with mocked OpenCode clients; they do not call a model provider. Provider behavior and terminal UX still need interactive verification in OpenCode.

## Host integration

- This is a **TUI-only OpenCode V2.4.1 plugin**, not a standalone app or server plugin. `package.json` exports `./tui` directly from `src/tui.tsx`; OpenCode transpiles TS/TSX. Keep Solid and OpenTUI as host-provided peer dependencies, not bundled runtimes. `@opencode/client` is development-only and must remain a type-only import in shipped code.
- Package name is `opencode-hunk-review`, but plugin/storage/command identity remains `guided-review`. Do not rename internal IDs to match the package: that would lose existing preferences.
- For temporary local loading without editing global config: `OPENCODE_CLI_CONFIG_CONTENT="{\"plugins\":[\"$PWD\"]}" opencode`. Persistent TUI loading belongs in `~/.config/opencode/cli.json`, **not** `opencode.json`; see README's local-development section. `/reload` forces reloading.
- `/hunk` opens the session panel when available and falls back to the `review` route without a session. Preserve both paths; do not require an existing chat.

## Boundaries and invariants

- `src/tui.tsx` only registers the plugin UI. `features/review/view.tsx` owns comparison/loading/generation lifecycle; `stream.tsx` owns navigation, expansion, and read progress. Walkthrough planning/synthesis accepts a generation callback; `features/walkthrough/generate.ts` alone adapts it to project sessions.
- `scripts/check-architecture.ts` enforces relative imports **including types** and rejects cycles: entrypoint → review; review → walkthrough/diff/shared; walkthrough → diff/shared text only; diff → shared; shared → no features. Walkthrough must not import shared UI. There are no cross-feature barrels; consult `docs/architecture.md` before changing these boundaries.
- Keep hunk IDs, paths, and displayed code tied to original diffs, never model-generated snippets. Validate model anchors; omitted/excluded changes remain locally accessible. Display clipping must not mutate original evidence. Filename exclusions are not content-level secret redaction.
- Generation uses an isolated session at the review project's directory (needed for project providers), with tools denied and no existing chat history. Do not cancel session creation before obtaining its ID; cleanup must use a fresh signal and run on success, failure, and abort. See `tests/generate.test.ts`.
- Preserve cancellation and final diff re-hashing. Reports retain their original diff basis when disk changes; show staleness rather than silently dropping the reading stream. Partial updates must preserve scroll, expanded code, and read marks for unchanged explanations; see `tests/stream.test.tsx` and `tests/tui.test.tsx`.

## Distribution

- GitHub tags are the default distribution; successful `main` push CI automatically prepares a patch release and invokes the reusable release workflow. npm publishing remains a separate manual workflow. `bun run check:release v<version>` checks tag/package version and the changelog heading; it is **not** included in `bun run check`. Follow `docs/releasing.md`; never move published tags or change `UNLICENSED` without the owner's decision.
- `sandbox/opencode-hunk-review/spec.yaml` is an independently versioned sbx v3 mixin that installs from `#main`, not the local checkout. Plugin releases must not pin its install command or bump its kit version; `check:release` only verifies tag/package/changelog alignment. A regression test checks that release preparation leaves the descriptor unchanged, but `bun run check` does not run sbx's daemon-dependent validation; see `docs/sandbox-kit.md` for validation and v3 distribution commands.
