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
  "version": "0.5.1",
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
The UI builds its printer picker from this response. Nozzles with a saved custom
G-code profile include:

```json
"customGcode": { "active": true, "fields": 2, "updatedAt": "2026-12-02T12:00:00.000Z" }
```

## Custom G-code profiles

Custom machine G-code is saved per printer and nozzle and applied to every
conversion unless `useProfileOverrides` is `false`.

```http
GET    /api/profile-overrides/:printerId/:nozzle
PUT    /api/profile-overrides/:printerId/:nozzle
DELETE /api/profile-overrides/:printerId/:nozzle
```

`GET` returns the stock defaults, the saved overrides and the effective values:

```json
{
  "printerId": "ad5m",
  "nozzle": "0.4",
  "active": true,
  "updatedAt": "2026-12-02T12:00:00.000Z",
  "supportedFields": ["machine_start_gcode", "machine_end_gcode", "..."],
  "defaults": { "machine_start_gcode": "M190 ..." },
  "overrides": { "machine_start_gcode": "START_PRINT ...", "machine_end_gcode": "END_PRINT" },
  "effective": { "machine_start_gcode": "START_PRINT ...", "machine_end_gcode": "END_PRINT" }
}
```

`PUT` replaces the saved override set:

```json
{
  "overrides": {
    "machine_start_gcode": "START_PRINT ...",
    "machine_end_gcode": "END_PRINT",
    "before_layer_change_gcode": null
  }
}
```

Use `null` or omit a field to fall back to the bundled profile. An empty string
is a valid override that emits no G-code. Values equal to the stock profile are
dropped. Only allowlisted machine G-code fields present in the target profile
are accepted. A bad target, unsupported field, control character or oversized
value returns `400` or `422`.

Overrides are stored under `DATA_DIR/profile-overrides/` and are not removed by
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
  "useProfileOverrides": true
}
```

`processName` is optional; without it the API picks the process closest to the
source layer height. `useProfileOverrides` defaults to `true`; set it to `false`
to ignore saved custom G-code for this conversion. `layout` is `center`, `keep` or `scale`. Set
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

Common codes: `INVALID_FILE`, `INVALID_ZIP`, `ZIP_LIMIT`, `UNSAFE_PATH`,
`NO_MODEL`, `SLICED_FILE`, `UNSUPPORTED_FILE`, `PROFILE_ERROR`,
`CONVERSION_FAILED`, `OUTPUT_VALIDATION_FAILED`.
