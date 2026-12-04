# API

The API is served under `/api`. Requests and responses are JSON except for file
upload and download. When `AUTH_TOKEN` is configured, send
`Authorization: Bearer <token>` or `X-API-Key: <token>`.

The OrcaSlicer plugin is an API client and uses the same upload, conversion,
status and download endpoints. See
[orcaslicer-plugin.md](orcaslicer-plugin.md).

## Health

```http
GET /api/health
```

```json
{
  "status": "ok",
  "version": "0.6.1",
  "uptimeSeconds": 42,
  "profiles": {
    "generatedAt": "2026-11-11",
    "sources": {},
    "printerCount": 5
  },
  "runner": { "active": 0, "queued": 0 }
}
```

## Version

```http
GET /api/version
```

## Printers

```http
GET /api/printers
```

Returns the catalog of printers, nozzles, process presets and material names.
The UI builds its printer picker from this response. Nozzles with saved custom
G-code profiles include a compact summary:

```json
"gcodeProfiles": {
  "defaultProfileId": "7a4e...",
  "profiles": [
    { "id": "7a4e...", "name": "Z-Mod native", "fields": 3, "default": true },
    { "id": "b218...", "name": "Z-Mod screenless", "fields": 4, "default": false }
  ]
}
```

The legacy `customGcode` summary is still returned for older clients.

## Custom G-code profiles

Profiles are named and saved per printer and nozzle. One profile can be the
default; a target can also have no default, meaning stock is used unless a
profile is selected explicitly.

```http
GET    /api/gcode-profiles/:printerId/:nozzle
POST   /api/gcode-profiles/:printerId/:nozzle
GET    /api/gcode-profiles/:printerId/:nozzle/:profileId
PUT    /api/gcode-profiles/:printerId/:nozzle/:profileId
DELETE /api/gcode-profiles/:printerId/:nozzle/:profileId
PUT    /api/gcode-profiles/:printerId/:nozzle/default
POST   /api/gcode-profiles/:printerId/:nozzle/:profileId/duplicate
```

The list response contains profile summaries plus the stock defaults:

```json
{
  "printerId": "ad5m",
  "nozzle": "0.4",
  "revision": 4,
  "defaultProfileId": "7a4e...",
  "profiles": [
    { "id": "7a4e...", "name": "Z-Mod native", "fields": 3, "default": true, "updatedAt": "..." }
  ],
  "supportedFields": ["machine_start_gcode", "machine_end_gcode", "..."],
  "defaults": { "machine_start_gcode": "M190 ..." }
}
```

Create:

```json
{
  "name": "Z-Mod native",
  "notes": "native screen, firmware 1.7.7",
  "overrides": {
    "machine_start_gcode": "START_PRINT ...",
    "machine_end_gcode": "END_PRINT",
    "post_process": "C:/Tools/add_md5.py"
  }
}
```

The first profile for a target becomes the default. Additional profiles keep the
existing default until changed explicitly.

Update requires the current `revision`:

```json
{
  "name": "Z-Mod native",
  "notes": "native screen",
  "overrides": {
    "machine_start_gcode": "START_PRINT ...",
    "machine_end_gcode": "END_PRINT",
    "post_process": "C:/Tools/add_md5.py"
  },
  "revision": 4
}
```

Set the default (or return to no default with `profileId: null`):

```json
{
  "profileId": "7a4e...",
  "revision": 5
}
```

Duplicate:

```json
{
  "name": "Z-Mod native copy",
  "notes": "optional replacement notes"
}
```

Use `null` or omit an override field to fall back to the bundled profile. An
empty string is a valid override that emits no G-code. Values equal to the stock
profile are dropped. Profile names are unique per target and limited to 60
characters; notes are limited to 240 characters; each target supports up to 20
profiles. Machine G-code fields must be present in the target machine profile.
The special `post_process` field is always available and applies the slicer's
post-processing script text list to the selected process preset.

`post_process` is executed by Flash Studio or OrcaSlicer on the computer that
slices or exports the project. FF-3MF never executes it and cannot verify that
the path exists on that computer. Source-project post-processing scripts are
never transferred.

A stale `revision` returns `409` with code `PROFILE_CONFLICT`; reload the profile
and retry. Unknown targets or fields return `400` or `422`.

### Legacy single-profile endpoints

The previous endpoints still operate on the default profile:

```http
GET    /api/profile-overrides/:printerId/:nozzle
PUT    /api/profile-overrides/:printerId/:nozzle
DELETE /api/profile-overrides/:printerId/:nozzle
```

`PUT` creates or updates a profile named “Custom G-code” and makes it the
default if no default exists. `DELETE` removes the current default profile
without promoting another profile, which preserves the old “reset to stock”
behaviour.

Profiles are stored under `DATA_DIR/profile-overrides/` and are not removed by
the upload/job TTL cleanup. They are instance-wide configuration, not per
browser. Protect the instance with `AUTH_TOKEN` if other users can reach it.

## Upload and analyse

```http
POST /api/uploads
Content-Type: multipart/form-data

file=@model.3mf
```

Response `201`:

```json
{
  "uploadId": "2e5f...",
  "hasThumbnail": true,
  "thumbnails": [{ "plate": 1 }, { "plate": 2 }, { "plate": 3 }],
  "analysis": {
    "fileName": "model.3mf",
    "sourceApp": "Bambu Studio / OrcaSlicer family",
    "sourcePrinter": "Bambu Lab X1 Carbon",
    "plates": 1,
    "objects": 3,
    "triangles": 124000,
    "usedColorCount": 4,
    "hasPaint": true,
    "warnings": []
  }
}
```

The upload is kept for `JOB_TTL_MINUTES`. Upload metadata is written next to the
staged file, so a valid upload survives a process restart or container redeploy
when `DATA_DIR` is persistent. `hasThumbnail` reports whether the project embeds
a plate preview that the UI can display.

## Upload preview

```http
GET /api/uploads/:id/thumbnail
GET /api/uploads/:id/thumbnail?plate=2
```

Returns a plate preview embedded in the 3MF as `image/png` or `image/jpeg`.
Without `plate`, the first available preview is returned. Use the `thumbnails`
array from the upload response to list the plates that have a preview. The
converter accepts `Metadata/plate_<n>.png`, smaller plate variants, project
thumbnails and the common auxiliary thumbnail locations. If the package has no
usable preview, or the requested plate has no image, the endpoint returns `404`.

## Start a conversion

```http
POST /api/conversions
Content-Type: application/json

{
  "uploadId": "2e5f...",
  "printerId": "ad5x",
  "nozzle": "0.4",
  "processName": "0.20mm Standard @FF AD5X",
  "colorMapping": { "1": 1, "2": 2, "3": 3, "4": 4 },
  "preserveTemperatures": true,
  "keepAllColors": false,
  "layout": "center",
  "useProfileOverrides": true,
  "gcodeProfileId": "7a4e..."
}
```

`processName` is optional; without it the API picks the process closest to the
source layer height. `gcodeProfileId` selects a named profile; without it the
default profile is used. Set `useProfileOverrides` to `false` to use bundled
stock G-code for one conversion. `layout` is `center`, `keep` or `scale`. Set
`keepAllColors` to `true` to write one filament slot per used source colour
instead of merging into the printer's available colour slots. The output may
then contain more filament slots than the printer has toolheads; verify the
mapping in Flash Studio before slicing.

Response `202`:

```json
{
  "id": "8b4c...",
  "status": "queued",
  "stage": "queued",
  "progress": 0,
  "download": null
}
```

## Poll a conversion

```http
GET /api/conversions/:id
```

```json
{
  "id": "8b4c...",
  "status": "completed",
  "stage": "completed",
  "progress": 100,
  "report": {
    "source": {},
    "target": {},
    "settings": [],
    "filaments": [],
    "plates": [],
    "warnings": [],
    "stats": {}
  },
  "download": {
    "url": "/api/conversions/8b4c.../download",
    "filename": "model_ad5x.3mf",
    "size": 123456
  }
}
```

Status is `queued`, `converting`, `completed` or `failed`. While converting,
`stage` progresses through `analysing`, `profiling`, `rewriting`, `packaging` and
`validating`; `progress` follows the same order from 0 to 100. A failed job
includes an `error` object with `code`, `message` and optional `details`.

The status endpoint has its own rate-limit budget so frequent polling cannot
exhaust the limits for uploads, conversions and downloads. The UI retries
transient `429`, `5xx` and network failures while polling instead of abandoning
the conversion.

## Download

```http
GET /api/conversions/:id/download
```

Returns `application/octet-stream` with the converted `.3mf` as an attachment.
The job must be completed.

## Delete

```http
DELETE /api/conversions/:id
```

Removes the job and its temporary output.

## Error format

```json
{
  "error": {
    "code": "SLICED_FILE",
    "message": "This is a sliced print file...",
    "details": []
  }
}
```

Common codes: `INVALID_REQUEST`, `INVALID_FILE`, `INVALID_ZIP`, `ZIP_LIMIT`,
`UNSAFE_PATH`, `NO_MODEL`, `SLICED_FILE`, `UNSUPPORTED_FILE`, `PROFILE_ERROR`,
`PROFILE_CONFLICT`, `CONVERSION_FAILED`, `OUTPUT_VALIDATION_FAILED`.
