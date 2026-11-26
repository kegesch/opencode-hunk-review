# Architecture

The plugin is small enough to avoid a framework, dependency-injection container or generic repository layer.
It uses feature-oriented slices: each feature owns its logic and, where needed, its UI or OpenCode integration.

```text
src/
  tui.tsx                       # Plugin registration only
  features/
    diff/
      model.ts                  # Source diffs, exact hunks, snapshot identity, file policy
      hunk-diff.tsx             # Native diff rendering and display budget
    walkthrough/
      model.ts                  # Anchored explanations and observations
      analysis.ts               # Prompt planning, request budget, model-output validation
      walkthrough.ts            # Sequential analysis and bounded synthesis/fallback
      generate.ts               # Project session adapter and guaranteed cleanup attempt
    review/
      view.tsx                  # User actions, diff selection and cancellable view lifecycle
      stream.tsx                # Reading/navigation/expanded-code state and cards
      ordering.ts               # Raw-file and thematic-step ordering
  shared/
    text.ts                     # Terminal-control sanitization
    ui/                         # Theme mapping and running-status indicator
```

## Dependencies

- `diff` may use `shared`, never `walkthrough` or `review`.
- `walkthrough` may use `diff` and text sanitization, never `review` or shared UI.
- `review` composes `diff`, `walkthrough` and `shared`.
- `shared` knows no feature. The entrypoint only wires the review UI to OpenCode.
- Cross-feature imports are explicit; there are no compatibility barrels or circular imports.

`bun run check:architecture` enforces the relative-import graph, including type imports.
Tests stay in `tests/`, using feature imports; rendering fixtures do not ship in the package.

## Lifecycle and safety

The view owns abort controllers for loading, selection and generation. Closing, refreshing or switching
the comparison aborts obsolete work. Final reports are accepted only after re-reading and hashing the
diff. Partial reports are provisional and discarded on errors or invalidation.

The walkthrough feature accepts a generation callback, keeping provider/session transport out of
planning and synthesis. Its OpenCode adapter creates an isolated project session with tools denied
and attempts deletion on success, failure and cancellation. A failed cleanup is visible to the user.

Hunk identities and code always come from the source diff. Model output supplies explanations and
allowed anchor references, not executable code or trusted paths. Filename exclusions are **not**
content-level secret redaction.

## Packaging

OpenCode loads the `./tui` TypeScript/TSX export using its own Solid/OpenTUI pipeline. Do not bundle
Solid or OpenTUI into the plugin: their host-provided runtimes must retain identity. These are peer
dependencies; `zod` and the pinned OpenCode plugin SDK are package dependencies. The OpenCode
client is a development-only dependency because this plugin imports only its types.

`check:package` packs the allowlisted sources, installs the tarball in an isolated consumer and
loads the exported TUI through OpenTUI's preload. It asserts route, slot and `/hunk` registration
without a workspace link, server or model call. Interactive testing inside OpenCode is still needed
for actual provider behavior and terminal-specific UX.
