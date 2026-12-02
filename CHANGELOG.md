# Changelog

## Unreleased

## 0.1.6 — 2026-12-02

- feat: add touched modules overview

## 0.1.5 — 2026-12-01

- Stop release automation from pinning the sandbox plugin install command or bumping the kit version; keep installation on `#main`.

## 0.1.4 — 2026-11-30

- fix: recognize .NET tests and data model paths
- fix(sandbox): follow main for plugin updates

## 0.1.3 — 2026-11-30

- fix: simplify review hunk headers and hide redundant metadata

## 0.1.2 — 2026-11-30

- Keep the sandbox mixin's plugin pin aligned with each automatic release, bump its independent kit patch version, and verify the pin during release checks.

## 0.1.1 — 2026-11-30

- Automatically publish a patch-versioned GitHub release after successful Linux/macOS CI on `main`, with version/changelog updates, immutable tags and packaged checksums. npm publishing remains manual.
- Deduplicate exact original hunks in feedback messages, referencing shared evidence from individual comments without losing their snapshot, comparison or stale status. Show message size and avoided duplicate hunk transmissions in the preview; check the budget after deduplication.
- Annotate original hunks with inline multi-line comments (no entry dialog or `a` shortcut), collect/edit/delete comments, and send one previewed review message to the current conversation (default) or a persistent, tool-denied review session. Mouse focus is retained in the editor; collections survive panel close and reload in TUI memory, and stale anchors retain their original evidence.
- Walkthroughs survive prompts, session updates and file changes. A warning shows whether to reload (`r`) or regenerate (`g`).

## 0.1.0 — 2026-11-26

First installable terminal MVP for OpenCode V2.4.1.

- `/hunk`: sessionless review route and session panel, with native highlighted diffs.
- Cross-file walkthroughs anchored to real hunks, reading progress and sorting.
- Bounded multi-request analysis, incremental partial reports and lossless synthesis fallback.
- Explicit model/provider confirmation, conservative sensitive-file exclusions and isolated temporary sessions.
- Feature slices for diff, walkthrough and review, with enforced import boundaries.
- Linux/macOS CI, installed-package smoke test and version-tagged GitHub releases.

This is a review aid, not verified security analysis. See README.md for privacy and limitations.
