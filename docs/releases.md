# Releases and pre-release testing

Stable releases are built by `.github/workflows/release.yml` when a tag matching
`v<major>.<minor>.<patch>` is pushed. That workflow publishes the multi-arch
container images, portable archives and the OrcaSlicer plugin, then creates the
GitHub release. Tags with a hyphen are treated as prereleases and never update
the stable `latest` or major/minor container tags.

## Pre-release from a branch or pull request

The **Pre-release** workflow (`.github/workflows/prerelease.yml`) is manual only.
It builds the same test surface from a branch, tag, commit or pull request and
can publish test artifacts without touching the stable release channel.

Run it from **Actions → Pre-release → Run workflow** on the default branch. The
workflow checks out the selected source; it does not require the code to be
merged or tagged first.

With the GitHub CLI:

```bash
gh workflow run prerelease.yml -f ref=feature/custom-gcode -f version=0.6.0-test.1
gh workflow run prerelease.yml -f pr=33 -f version=0.6.0-test.1
```

| Input               | Purpose                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `ref`               | Branch, tag or commit to build. Defaults to `main`.                                      |
| `pr`                | Pull request number. When set, it overrides `ref` with `refs/pull/N/head`.               |
| `version`           | Prerelease version with a hyphen. Defaults to `<package version>-test.<run>.<shortsha>`. |
| `tag`               | GitHub prerelease tag. Defaults to `v<version>`.                                         |
| `publish_container` | Build and push a `prerelease-*` image to GHCR. Defaults to `true`.                       |
| `create_release`    | Create the GitHub prerelease. Defaults to `true`.                                        |

The workflow runs format, lint, typecheck, build, unit tests, profile
verification and the OrcaSlicer plugin tests before publishing.

### What it publishes

- Portable web-launcher archives for Windows x64/ARM64, Linux x64/ARM64 and
  macOS arm64/x64 (existing archive names).
- Portable native desktop archives for the same six targets, named with a
  `-native` suffix. The native app opens an application window without a
  terminal or browser and uses Electron's bundled runtime.
- `ff3mf_orca_<version>.py`.
- `SHA256SUMS.txt` with both portable options and the plugin.
- Optional GHCR image:
  `ghcr.io/<owner>/ff-3mf-converter:prerelease-<version>`
- A **prerelease** GitHub release marked as such. It never updates `latest` or
  the stable version tags.

If `create_release` is off, the artifacts remain available from the workflow
run. This is useful for a fork pull request where creating a tag is not
desirable. If `publish_container` is off, no registry login or push is
performed.

When creating a release, the workflow refuses to overwrite an existing tag.
Choose a different `version` or `tag` for each test build.

### Recommending a build to a tester

Send the tester:

1. The prerelease page or the archived workflow run.
2. The source branch or PR number and version.
3. The install path for their platform:
   - Container: `docker pull ghcr.io/<owner>/ff-3mf-converter:prerelease-<version>`
   - Portable web launcher: download the matching archive and run the launcher
     (or `./ff3mf` / `FF-3MF.exe`).
   - Portable native app: download the matching `-native` archive and run
     `FF-3MF` / `FF-3MF.exe` / `FF-3MF.app`. Check that the app window opens
     with no terminal, downloads use a save dialog, and drag-and-drop upload
     works.
   - Plugin: install `ff3mf_orca_<version>.py` through OrcaSlicer's Plugins
     dialog.
4. The specific behaviour to verify. For G-code profiles, include the printer,
   nozzle and whether the tester is using stock firmware or Z-Mod.

Ask testers to report the exact version string shown in the UI or release page.
After testing, the prerelease and its tag can be deleted manually from GitHub;
the GHCR `prerelease-*` image can be removed independently.

## Stable release checklist

The stable release process remains in the repository `AGENTS.md` release
checklist. Run the full CI suite and the manual Flash Studio/OrcaSlicer checks
before pushing a `v*.*.*` tag. A prerelease is not a substitute for those checks.
