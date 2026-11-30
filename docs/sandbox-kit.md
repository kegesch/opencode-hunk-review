# Docker Sandboxes kit v3

`sandbox/opencode-hunk-review/spec.yaml` is a **v3 mixin** requiring the `opencode` workload.
It installs the plugin release pinned in the descriptor as the sandbox's `agent` user using
`opencode plugin add`. OpenCode recognizes the TUI-only export and updates that user's
`cli.json`, preserving other settings. The host's OpenCode configuration is not changed.

Requirements: `sbx` **v0.45 or later**, a v3 OpenCode workload, and **OpenCode V2.4.1**
(the plugin's tested target). `requires: ["opencode"]` checks workload compatibility,
not the OpenCode binary's version. The mixin does not install OpenCode itself.

## Use directly from GitHub

Create a sandbox with your project mounted, without cloning the kit repository:

```sh
sbx create --name hunk-review opencode /path/to/project \
  --kit 'git+https://github.com/kegesch/opencode-hunk-review.git#ref=main&dir=sandbox/opencode-hunk-review'
sbx run --name hunk-review
```

Then run `/hunk` inside OpenCode. A model/provider must already be configured for AI
walkthrough generation; the kit does not add credentials or choose a provider.

For v3, select the mixin when creating the sandbox. To change the kit combination, create
a new sandbox with a different name and preserve any work you need from the old one.
`sbx kit add` is not supported for existing v3 sandboxes.

`dir=` selects the kit's subdirectory; `ref=` selects the Git revision. Quote the entire
reference so the shell does not interpret `&`. The `github:owner/repo` shorthand used by
OpenCode plugin installation is not the documented sbx Git reference format.

`ref=main` uses the current kit source. For reproducible composition, replace `main` with
the full commit SHA containing the kit. The plugin installed by the kit remains pinned to
the descriptor's release tag either way. Automatic plugin releases update that pin and increment
the independent kit patch version in the same release commit. Do **not** use `ref=v0.1.0` for the
kit: that plugin release predates the addition of the `sandbox/` directory.

For local kit development, use `--kit ./sandbox/opencode-hunk-review` from this checkout.

## Allow the GitHub source

The default source allowlist permits registry sources, not GitHub. Check your policy first:

```sh
sbx settings get kit.allowedSources
```

If it currently contains only `docker.io/` and `dhi.io/`, and you trust this publisher,
you can explicitly permit GitHub kits from `kegesch` while keeping those entries:

```sh
sbx settings set kit.allowedSources '["docker.io/","dhi.io/","github.com/kegesch/"]'
```

This changes your host's trusted kit-source policy. The setting replaces the complete list:
preserve any other entries you already have. Do not use `"*"`. An administrator-managed
policy may require an administrator to approve the source instead. The kit cannot grant
permission to download itself.

## Validate and distribute

```sh
sbx kit validate \
  'git+https://github.com/kegesch/opencode-hunk-review.git#ref=main&dir=sandbox/opencode-hunk-review'
```

V3 source validation uses the sandbox kit builder and needs a running sandbox daemon.
`--offline` cannot build this source kit. `sbx kit pack`, `push` and `pull` support **v1/v2**,
not v3; do not package this descriptor as a legacy ZIP.

Git references and source directories work directly with `--kit`. To distribute an OCI image, choose a
registry namespace you own and publish with Buildx:

```sh
docker buildx build ./sandbox/opencode-hunk-review \
  -f ./sandbox/opencode-hunk-review/spec.yaml \
  --platform linux/amd64,linux/arm64 \
  -t docker.io/YOUR_NAMESPACE/opencode-hunk-review:YOUR_KIT_VERSION --push
```

This requires registry credentials. Publishing an OCI image is separate from creating this
source kit; no registry image is published automatically.

## Network and version policy

Only **installation-time** access to npm and GitHub's repository/API/archive endpoints is
added. No broad wildcard, runtime provider access or secrets are granted by this kit.
Your base workload or other mixins must supply provider access and any runtime downloads
(for example syntax grammars). Central sandbox policy can still deny the installation.

The plugin is pinned to a version tag, not `main` or `latest`. Automatic releases update the install
command to the new tag and increment the kit's own patch version when the pin changes. Manual
releases must also update the pin and kit version; `check:release` verifies the plugin pin.
Existing sandboxes are not upgraded automatically; create a new sandbox with the updated kit.
The kit has no license grant; the repository remains `UNLICENSED`.

References: [Docker kit v3 documentation](https://docs.docker.com/ai/sandboxes/customize/),
[v3 distribution](https://docs.docker.com/ai/sandboxes/customize/author/distribute/),
[OpenCode plugin installation](https://opencode.ai/docs/plugins).
