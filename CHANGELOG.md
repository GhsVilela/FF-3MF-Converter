# Changelog

## 1.0.0

- Added a native desktop application for Windows, Linux and macOS alongside
  the existing portable web/browser launcher. Native archives use the `-native`
  suffix and bundle a pinned Electron runtime.
- Added a desktop shell with a branded title bar, native window controls,
  workspace sidebar, status bar, application menus, keyboard shortcuts and
  persisted window bounds.
- Added desktop settings for starting with the computer, starting hidden in the
  system tray at login, and closing to the system tray. Minimizing continues to
  use the normal taskbar or dock. Tray mode keeps the local API running for the
  OrcaSlicer plugin and provides a tray menu to reopen converter, profiles or
  settings, or quit completely.
- Added Linux XDG autostart support and Windows/macOS login-item integration.
- Extended portable packaging and CI/release workflows to build, verify and
  publish both web and native archives for Windows x64/ARM64, Linux x64/ARM64
  and macOS arm64/x64.
- Updated dependencies and security fixes from the Dependabot updates:
  Fastify 5.12.10, `@fastify/compress` 9.4.2, `@fastify/multipart` 10.1.10,
  Vite 8.4.4, Lucide React 1.94.0, Playwright 1.66.1, ESLint 10.17.0,
  Prettier 3.10.3, TypeScript ESLint 8.76.0, TypeScript 7.1.2 via the
  `@typescript/native` alias with the TS 6 API kept for ESLint compatibility,
  `cross-spawn` 7.1.2 and `minimatch` 11.0.22 (`npm audit` reports 0
  vulnerabilities).
- Updated documentation, third-party notices and the OrcaSlicer plugin tests
  for the new desktop and portable release surface.

## 0.6.2

- Dependency maintenance release with no intended conversion behaviour changes.
- Updated the minor/patch dependency group: `@playwright/test` from 1.65.1 to
  1.66.0, `@types/node` from 26.6.11 to 26.6.12, `@vitejs/plugin-react` from
  6.3.0 to 6.3.1, `concurrently` from 10.0.7 to 10.1.0, `prettier` from 3.10.1
  to 3.10.2, `typescript-eslint` from 8.74.0 to 8.75.0, Vite from 8.4.0 to
  8.4.2, `@fastify/helmet` from 13.2.0 to 13.2.1, Fastify from 5.12.8 to
  5.12.9, `@fontsource-variable/ibm-plex-sans` from 5.3.0 to 5.3.1,
  `@fontsource/ibm-plex-mono` from 5.3.0 to 5.3.2, `lucide-react` from 1.85.0 to
  1.90.0 and `tailwind-merge` from 3.7.2 to 3.7.3.
- Re-ran the complete CI, browser end-to-end, portable and container validation
  after merging the dependency updates.

## 0.6.1

- Dependency maintenance release with no intended conversion behaviour changes.
- Updated `@fastify/static` from 10.1.12 to 11.0.0. The new major version
  defaults dotfiles to `ignore`; the application does not require serving
  dotfiles from the UI build.
- Updated the GitHub Actions Python setup action from 6 to 7.
- Updated the minor/patch dependency group: `@types/node`, `@types/react`,
  `eslint`, Vite, Vitest, `@fastify/compress`, `lucide-react` and
  `tailwind-merge`.
- Re-ran the complete CI, portable and container validation after merging the
  dependency updates.

## 0.6.0

- Added multiple named custom machine G-code profiles per printer and nozzle.
  Profiles have names, optional notes and an optional default, and are stored
  under `DATA_DIR/profile-overrides/`. Version 1 single-override files and
  version 2 named-profile files are migrated to version 3 automatically.
- Added a dedicated **G-code profiles** page with list, create, edit, duplicate,
  delete, set-default and stock selection. Save feedback now appears in a sticky
  action bar and toast near the action.
- Added `/api/gcode-profiles` CRUD/default/duplicate endpoints,
  `gcodeProfileId` on conversion requests, and kept the legacy
  `/api/profile-overrides` endpoints for compatibility.
- The OrcaSlicer plugin now has a G-code profile selector with a stock option
  and preselects the default profile. Older plugins continue to work.
- Added a `--gcode-overrides` file option to the CLI.
- Added the `post_process` output setting to custom profiles, so a
  post-processing script such as an MD5 injector can be carried into the
  converted project. FF-3MF only stores the setting; Flash Studio/OrcaSlicer
  executes it on the slicing computer.
- Fixed long G-code values overflowing the conversion report table. Values are
  shown as a one-line preview and remain available in full via the cell tooltip
  and the downloadable JSON report.
- Added the manual **Pre-release** workflow to build test artifacts and an
  optional GHCR `prerelease-*` image from a branch, tag or pull request without
  updating the stable release channel. Tagged releases with a hyphen suffix are
  also treated as prereleases and never update `latest`.
- Documented custom profiles, Z-Mod examples, post-processing scripts,
  storage/backup and the pre-release workflow.

## 0.5.1

- Added Linux ARM64 and Windows ARM64 portable archives with the ARM64 Node.js
  runtime and native launchers. The portable matrix is now Windows x64/ARM64,
  Linux x64/ARM64 and macOS arm64/x64.
- Fixed the CodeQL path-injection finding in the profile loader. Profile paths
  are now built from validated catalog values and confined to the profile
  directory.

## 0.5.0

- Added an OrcaSlicer 2.5+ Python plugin. It adds an FF-3MF tab, exports the
  current project (including unsaved changes when the host supports it), runs
  the existing FF-3MF conversion, shows progress and colour mapping, and stores
  the converted project and report in the plugin data folder.
- Added a second plugin source: **Select a .3mf file**. It copies the chosen
  file to plugin staging in 512 KiB chunks, validates it, and converts it
  without requiring the file to be open in OrcaSlicer. Current-project and
  selected-file analyses are invalidated independently.
- Plugin upload progress now reports the actual upload percentage and byte
  count instead of stopping at 18%. After the upload, the progress bar switches
  to an indeterminate server-analysis state.
- Clarified the two plugin steps: **Upload & analyse** prepares the source and
  preview; **Convert** reuses the uploaded source and starts with
  **Preparing the conversion**, without uploading again.
- Added the multi-plate preview carousel to the plugin. Plate images are loaded
  lazily and cached; previous/next buttons, arrow keys and a compact plate
  counter let users inspect every embedded plate render.
- Enlarged the plugin preview and moved the arrows and plate counter to a
  separate control row below the image so they no longer overlap the render.
- Renamed the plugin tab to **FF-3MF**, updated the header to **FlashForge
  project converter**, matched the web brand mark, and stopped automatically
  opening the file picker when switching to the selected-file source.
- Fixed the plugin staying **Offline** after OrcaSlicer's network permission
  prompt is approved. The first connection probe now retries automatically for
  about 30 seconds, and the page re-checks when it regains focus.
- Added the single-file plugin build (`npm run build:orca-plugin`) and the
  standard-library Python test suite (`npm run test:orca-plugin`), including an
  end-to-end upload → convert → download test against the real API.
- The release workflow publishes `ff3mf_orca_<version>.py` and its checksum.
  The version suffix uses underscores because OrcaSlicer imports `.py` plugins
  by file stem and a dotted filename is treated as a dotted module path.

## 0.4.0

- Updated the dependency set across the workspace: Fastify Compress 9,
  Fastify Rate Limit 11, Commander 15, Fast XML Parser 5.12.1, Lucide React 1.x,
  Tailwind Merge 3.7.1, Playwright 1.65.1, ESLint 10.15, Prettier 3.10.1,
  TypeScript ESLint 8.74 and Vitest 5.1.1.
- Upgraded to TypeScript 6.0.3 and declared the Node type library explicitly in
  the shared tsconfig. TypeScript 7.0.2 is not adopted yet because
  `typescript-eslint` 8.74 only supports TypeScript `<6.1.0`.
- Replaced the Lucide GitHub brand icon, which was removed in Lucide 1.x, with a
  local GitHub mark so the repository link keeps its appearance.
- Conversion, profile and browser tests continue to pass; no conversion
  behaviour changed.

## 0.3.1

- Added multi-plate preview pagination. Every embedded `plate_<n>` render is
  extracted, stored with the upload and exposed through the thumbnail endpoint.
  The configure screen now has previous/next controls, keyboard arrow support
  and plate indicators.
- `POST /api/uploads` returns a `thumbnails` array listing the plates with a
  preview. `GET /api/uploads/:id/thumbnail?plate=N` serves a specific plate.
- Projects with only a single project thumbnail still show it as plate 1.
- Added a three-plate synthetic fixture and Playwright coverage for carousel
  navigation.

## 0.3.0

- Added a first-plate preview after upload. The converter reads the plate render
  embedded in the 3MF, stores it with the staged upload and serves it through
  `GET /api/uploads/:id/thumbnail`; the configure screen shows it before the
  target settings.
- Reworked the 3MF model XML scanner and rewriter. The new streaming scanner
  avoids namespace resolution, keeps untouched tags verbatim, preserves
  self-closing elements and only rebuilds tags that actually change. A 61 MB
  project with 4.1 million triangles dropped from about 67 s and 2.8 GB peak RSS
  to about 27 s and 1.4 GB in local testing.
- Fixed migration of legacy `slic3rpe:mmu_segmentation`,
  `slic3rpe:custom_supports` and `slic3rpe:custom_seam` attributes.
- Increased the default `CONVERSION_TIMEOUT_SECONDS` from 120 to 600 seconds for
  large multi-plate projects. The documentation now explains that a conversion
  is CPU-bound and uses one worker thread per active job.
- Upload analysis also uses the faster scanner, reducing the wait before the
  configure screen for large projects.

## 0.2.1

- Fixed the upload progress bar staying near zero until the transfer finished.
  It now follows the uploaded bytes and switches to an analysing state while the
  server reads plates, objects and colours.
- Conversion progress now reports real stages: analysing the 3MF, building the
  target profile, remapping the model, packaging the Flash Studio project and
  validating the output. The UI shows the active stage, percentage and elapsed
  time instead of remaining at 10%.
- Polling is resilient to transient rate-limit, server and network failures. It
  retries with backoff and shows a reconnect notice instead of returning to the
  configuration screen with a bare `Failed to fetch`.
- Fixed rate limiting never being applied because the Fastify plugins were
  registered after the routes. The job-status endpoint now has its own budget so
  normal conversion polling cannot exhaust the request limit.
- Staged uploads persist their metadata under `DATA_DIR`, so a server restart or
  container redeploy no longer invalidates a valid `uploadId`.
- Reduced peak memory for large multi-plate projects by releasing raw model
  buffers as soon as the XML strings and rewritten entries are built.
- Improved timeout and interrupted-conversion messages.

## 0.2.0

- Added an optional `keepAllColors` conversion mode. When a source project uses
  more colours than the target printer exposes, it keeps one filament slot per
  used source colour instead of merging into the printer slots. Available in the
  UI, the API and the CLI (`--keep-all-colors`).
- Fixed portable archives containing absolute `node_modules` symlinks from the
  build machine. The broken `.bin`/workspace links caused noisy `xattr`
  warnings when removing the macOS quarantine flag.
- Fixed support-interface filaments being treated as unused. A filament used
  only by `support_interface_filament` is now included in the colour list and
  preserved by `keepAllColors`.
- Fixed multi-plate fit checks using the combined bounds of every plate. Each
  plate is now checked separately, using the full 3MF object transform (scale,
  rotation and translation).

## 0.1.0

Initial release under the **FF-3MF Converter** name.

- FlashForge-inspired light/industrial UI with a dark theme, IBM Plex typography
  and responsive conversion workflow.

- Convert Bambu Studio, OrcaSlicer and compatible 3MF projects into Flash
  Studio-ready projects for FlashForge AD5X, Adventurer 5M, Adventurer 5M Pro,
  Creator 5 and Creator 5 Pro.
- Preserve geometry, plates, painted colours, painted supports and painted
  seams.
- Remap multicolour projects for the AD5X IFS and Creator 5 toolheads.
- Merge or select colours for single-colour printers.
- Recompute `different_settings_to_system` so Flash Studio keeps the converted
  settings.
- Generate a per-setting conversion report.
- Fastify API with upload/analyse/convert/download job flow.
- React + Vite UI with English and Portuguese (Brazil).
- `ff3mf` CLI.
- Multi-arch Docker image, Compose file, TrueNAS and reverse-proxy guidance.
- Portable Windows x64, Linux x64, macOS arm64 and macOS x64 executables with a
  bundled Node.js runtime, native launcher (`FF-3MF.exe` / `ff3mf`), embedded
  Windows icon and SHA-256 checksums. The macOS builds are not signed with an
  Apple Developer ID and are not notarized; the documentation covers the
  Gatekeeper workaround.
- CI, release, nightly, CodeQL and dependency-review workflows.
