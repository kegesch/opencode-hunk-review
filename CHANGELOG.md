# Changelog

## Unreleased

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
