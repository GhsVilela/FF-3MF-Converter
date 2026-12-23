# Architecture

FF-3MF Converter is a stateless web application with a pure TypeScript
conversion core, a Fastify API and a React UI.

```
Browser                         OrcaSlicer 2.5+ plugin
  │  multipart upload / JSON        │  FF-3MF tab
  │  / download                    │  current project export
  └──────────────┬─────────────────┘
                 ▼
Fastify API (apps/api)
  │  job queue, temp files, TTL cleanup
  ▼
Conversion core (packages/core)
  │  ZIP + XML + JSON, paint codec, config translation
  ▼
Target profiles (profiles/)
  │  OrcaSlicer-derived templates, machine/process/filament data
  ▼
Flash Studio-ready .3mf
```

## Components

### `apps/web`

Single-page React application built with Vite. It talks to the API through
relative URLs, supports English and Portuguese (Brazil), and keeps no project
data outside the current browser session. The UI is served as static files by
Fastify in production.

### `packaging/desktop`

Optional Electron main process for the native portable app. It starts the same
Fastify API using Electron's bundled Node runtime, waits for `/api/health`, and
loads the local UI in a native window with no terminal or external browser. It
uses the same data directory and default loopback port as the Go web launcher,
handles downloads with native save dialogs and external links with the system
browser, and stops the API child process on exit. The web launcher, Docker
deployment and OrcaSlicer plugin remain unchanged and continue to use the same
API/UI.

### `apps/api`

Fastify server with:

- `POST /api/uploads` — multipart upload, safe temp file, source analysis.
- `POST /api/conversions` — validates the target and queues a job.
- `GET /api/conversions/:id` — status, report and download metadata.
- `GET /api/conversions/:id/download` — streams the output.
- Static UI hosting and a health endpoint.

Jobs are kept in memory and files under `DATA_DIR`. There is no database. A
single instance is expected; the design intentionally avoids Redis or MongoDB
for a NAS-friendly deployment.

### `packages/core`

The conversion engine:

- `zip.ts` — safe ZIP reader/writer with entry, size and compression limits.
- `xml.ts` — streaming model scanner and XML rewriter. Untouched tags are
  copied verbatim, namespace resolution is skipped and DTDs are rejected.
- `paint.ts` — TriangleSelector paint codec and remapping.
- `source.ts` — source detection, analysis, bounds and plate data.
- `config.ts` — target template, setting translation, filaments, report.
- `convert.ts` — packaging, metadata, validation and report assembly.
- `model-settings.ts` — per-object/plate XML patching.

The core has no dependency on Fastify or React. It is reused by the CLI and is
suitable for a future browser-only mode.

### `packages/profiles`

Loads the catalog and resolved target data from `profiles/`. The default path is
resolved relative to the package, with `PROFILES_DIR` as an override. It can
attach an allowlisted machine G-code override to a loaded target profile; the
stock machine data remains the baseline for `different_settings_to_system`.

### `apps/api`

The Fastify server owns the job queue, static UI hosting and the persistent
named G-code profile store under `DATA_DIR/profile-overrides/`. The store
validates the printer/nozzle pair against the catalog, restricts machine keys to
the G-code allowlist, permits the `post_process` output setting, manages the
default profile and revisions, and writes files atomically. Version 1 and 2
files are read and rewritten as version 3 on the next save.

### `apps/cli`

`ff3mf` wraps the core for local and automated use. It supports printer
listing, analysis and conversion with JSON reports, including an explicit
`--gcode-overrides` file.

### `integrations/orcaslicer-plugin`

A standard-library Python plugin for OrcaSlicer 2.5+. It adds an FF-3MF tab,
exports the active project through the OrcaSlicer host API or stages a `.3mf`
file selected in the tab, uploads the source to the FF-3MF API, follows the job
and stores the converted project and report in the plugin data folder. The
conversion engine remains in `packages/core`; the plugin is an API client and
never slices or prints.

The build script embeds the tab's HTML, CSS and JavaScript into a single
side-loadable `.py` file. The API token is stored separately from the plugin's
JSON configuration and is never returned to the tab.

## Data flow and trust boundaries

1. The uploaded file is untrusted. The ZIP reader validates every entry and
   enforces resource limits before parsing.
2. XML is parsed without DTD or external entity resolution.
3. The target profile is trusted data shipped with the image. Custom profiles
   are operator configuration: validate the allowlist, size and target identity,
   but treat the G-code as content destined for the printer. The
   `post_process` value is content destined for the slicing computer and is
   never executed by FF-3MF.
4. Output validation reopens the produced ZIP and checks identity, counts and
   paint ranges before the file is exposed.
5. Temp files are cleaned after completion, on TTL expiry and on startup.
6. The OrcaSlicer plugin is an untrusted client from the API's point of view.
   It uploads a project only to the configured instance and keeps the optional
   API token out of the tab state and logs.

## Failure handling

- Conversion failures delete the partial output.
- Validation failures return `OUTPUT_VALIDATION_FAILED` and never expose a
  broken file.
- The API returns structured error codes and human-readable messages.
- The UI shows actionable errors and warnings from the report.
