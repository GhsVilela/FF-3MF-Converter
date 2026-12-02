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

## Custom G-code overrides

The generated files above stay read-only. Users can save a **machine G-code
override** for one printer and nozzle from the web UI under **Printer profiles**
or through `/api/profile-overrides`. This is intended for firmware
modifications such as Z-Mod that need different start, end or layer-change
macros.

Overrides are stored outside the generated profile data:

```text
DATA_DIR/profile-overrides/<printer>/<nozzle>.json
```

The converter keeps the bundled machine profile as the baseline and applies the
override on top. The overridden keys are written to
`different_settings_to_system` as printer overrides, so Flash Studio does not
silently replace them with the stock profile. Do not edit `profiles/machines/`
to achieve the same result: the custom value would become the baseline and could
be lost when the project is opened.

Only G-code fields present in the target machine profile can be overridden:
start, end, before-layer-change, layer-change, filament-change, pause and the
newer time-lapse, print-by-object, extrusion-role, file-start and custom
template fields. Printer identity, nozzle diameter, build volume, motion limits,
speeds and retraction settings cannot be changed this way.

The override is applied by the API, so web conversions, OrcaSlicer plugin
conversions and the portable application all use the same value. The CLI accepts
an explicit JSON file with `--gcode-overrides`:

```json
{
  "overrides": {
    "machine_start_gcode": "START_PRINT ...",
    "machine_end_gcode": "END_PRINT"
  }
}
```

Older clients that do not send `useProfileOverrides` get the saved override by
default; send `useProfileOverrides: false` for a stock conversion.

Back up `DATA_DIR/profile-overrides/` with the rest of the instance
configuration. Review saved overrides after updating the bundled profiles or the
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
