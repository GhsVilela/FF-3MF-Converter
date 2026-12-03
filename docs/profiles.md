# Profiles

The `profiles/` directory is generated from pinned OrcaSlicer releases. It is
data, not application code.

## Layout

```
profiles/
  catalog.json              printer catalog and source metadata
  templates/<printer>.json  full project_settings.config snapshot
  machines/<printer>/<nozzle>.json
  processes/<printer>/<nozzle>.json
  filaments/<printer>.json
```

### Catalog

`catalog.json` lists the supported printers, their maximum colour count, the
nozzle variants, the default process/filament, and the source versions and
licenses. The API and UI read it through `packages/profiles`.

### Templates

A template is a complete `project_settings.config` captured from a real
OrcaSlicer export. It supplies:

- The full key set and defaults for the target Flash Studio generation.
- The `Application` and `BambuStudio:3mfVersion` compatibility stamp.
- Target machine, process and filament values.

Templates are captured at the 0.4 mm nozzle and reused for other nozzles; the
selected machine/process/filament data is overlaid at conversion time.

### Machines

Resolved machine presets containing build volume, nozzle array, start/end
G-code, limits and FlashForge identity.

### Processes

Resolved process presets compatible with the printer/nozzle. The UI shows the
list; the API picks the closest layer height when the user does not choose one.

### Filaments

Resolved filament presets for the printer. The converter selects a preset by
material type, preferring Generic and FlashForge profiles.

## Custom G-code profiles

The generated files above stay read-only. Users can save **named machine G-code
profiles** for each printer and nozzle from the web UI under **G-code profiles**
or through `/api/gcode-profiles`. This is intended for firmware modifications
such as Z-Mod, Klipper macros or different screen modes.

Profiles are stored outside the generated profile data:

```text
DATA_DIR/profile-overrides/<printer>/<nozzle>.json
```

Each file is a version 3 profile document containing a list of named profiles,
one optional default profile and a revision number. Version 1 and version 2
files are migrated on read; the version 1 single `overrides` object becomes one
profile named **“Custom G-code”**, which becomes the default.

The converter keeps the bundled machine profile as the baseline and applies the
selected profile on top. Overridden machine keys are written to
`different_settings_to_system` as printer overrides, so Flash Studio does not
silently replace them with the stock profile. Do not edit `profiles/machines/`
to achieve the same result: the custom value would become the baseline and could
be lost when the project is opened.

Machine G-code fields present in the target machine profile can be overridden:
start, end, before-layer-change, layer-change, filament-change, pause and the
newer time-lapse, print-by-object, extrusion-role, file-start and custom
template fields. Printer identity, nozzle diameter, build volume, motion limits,
speeds and retraction settings cannot be changed this way.

Profiles can also carry the slicer's **post-processing script** setting
(`post_process`). It is applied at the process level for every process preset
selected for that printer/nozzle. The value is the command or script path
executed by Flash Studio/OrcaSlicer after slicing or exporting; it is not
executed by FF-3MF or by the printer.

The script path must exist on the computer that opens and slices the project,
not on the FF-3MF server. This matters when FF-3MF runs in Docker or on a NAS.
Use the exact command syntax expected by the slicer, including the syntax for
multiple scripts. Source-project post-processing scripts are never transferred;
only an explicit target profile can set one.

### Selecting a profile

Profiles are applied by the API, so web and OrcaSlicer plugin conversions use the
same saved profiles. The target card and the plugin target panel show a
**G-code profile** selector:

- **Bundled stock** — no custom profile.
- **A saved profile** — its G-code and post-processing setting are applied for
  that conversion.

If no profile is explicitly selected, the default profile is used. A target can
also have no default, in which case the default is stock. Conversions snapshot
the selected profile when the job is created; editing or deleting a profile does
not change a queued job.

The CLI remains file-based. It accepts an explicit JSON file with
`--gcode-overrides`:

```json
{
  "overrides": {
    "machine_start_gcode": "START_PRINT ...",
    "machine_end_gcode": "END_PRINT",
    "post_process": "C:/Tools/add_md5.py"
  }
}
```

The legacy `/api/profile-overrides/:printerId/:nozzle` endpoints still map to the
default profile. Older clients that do not send `gcodeProfileId` or
`useProfileOverrides` receive the default profile.

Back up `DATA_DIR/profile-overrides/` with the rest of the instance
configuration. Review saved profiles after updating the bundled profiles or the
printer firmware.

### Z-Mod example

The Z-Mod project publishes recommended OrcaSlicer G-code. For an Adventurer 5M,
the start field commonly becomes:

```gcode
START_PRINT EXTRUDER_TEMP=[nozzle_temperature_initial_layer] BED_TEMP=[bed_temperature_initial_layer_single]
M190 S[bed_temperature_initial_layer_single]
M104 S[nozzle_temperature_initial_layer]
SET_PRINT_STATS_INFO TOTAL_LAYER=[total_layer_count]
```

Use `END_PRINT` for the end field and the Z-Mod layer-tracking macro in the
before-layer-change or layer-change field. Parameter names and screen-mode
requirements differ between printers and Z-Mod versions; follow the
[Z-Mod documentation](https://wiki.zmod.link/Main/) for the exact values. FF-3MF
does not bundle or validate third-party firmware macros.

## Source pins

| Target generation                      | OrcaSlicer |
| -------------------------------------- | ---------- |
| AD5X, Adventurer 5M, Adventurer 5M Pro | 2.3.0      |
| Creator 5, Creator 5 Pro               | 2.5.0      |

## Regenerating

The generation process is intentionally separate from the runtime image:

1. Obtain the pinned OrcaSlicer release (AppImage or source tree).
2. Resolve the `inherits` chains for the FlashForge profiles.
3. Generate a target template by exporting a small test project with headless
   OrcaSlicer.
4. Write the catalog, machine, process and filament files.
5. Run the test suite and an OrcaSlicer CLI slice check.
6. Review the diff and update `THIRD_PARTY_NOTICES.md`.

Do not ship profiles extracted from proprietary applications. The templates and
profiles in this repository come from the open-source OrcaSlicer project and are
distributed under AGPL-3.0-or-later.

## Adding a printer

Add a catalog entry, template, machine/process/filament data and tests. Validate
at least one single-colour and one multi-colour project in Flash Studio before a
release.
