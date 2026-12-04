import { z } from 'zod';

export const PROFILE_SOURCE_KEYS = ['230', '250'] as const;

/**
 * Machine G-code fields that may be overridden for a printer/nozzle target.
 *
 * This list is intentionally narrow. Printer identity, build volume, motion
 * limits, speeds and retraction settings belong to the bundled target profile
 * and must never be replaced by user input.
 */
export const MACHINE_GCODE_KEYS = [
  'machine_start_gcode',
  'machine_end_gcode',
  'before_layer_change_gcode',
  'layer_change_gcode',
  'change_filament_gcode',
  'machine_pause_gcode',
  'time_lapse_gcode',
  'printing_by_object_gcode',
  'change_extrusion_role_gcode',
  'file_start_gcode',
  'template_custom_gcode',
] as const;

export const POST_PROCESS_KEY = 'post_process' as const;

export type MachineGcodeKey = (typeof MACHINE_GCODE_KEYS)[number];
export type ProfileOverrideKey = MachineGcodeKey | typeof POST_PROCESS_KEY;
export type MachineGcodeOverrides = Partial<Record<MachineGcodeKey, string>>;
export type ProfileOverrides = Partial<Record<ProfileOverrideKey, string>>;

export const PROFILE_OVERRIDE_KEYS = [...MACHINE_GCODE_KEYS, POST_PROCESS_KEY] as const;

export const MAX_MACHINE_GCODE_FIELD_BYTES = 32 * 1024;
export const MAX_MACHINE_GCODE_TOTAL_BYTES = 64 * 1024;
export const GCODE_PROFILE_NAME_MAX = 60;
export const GCODE_PROFILE_NOTES_MAX = 240;
export const MAX_GCODE_PROFILES_PER_TARGET = 20;

const textEncoder = new TextEncoder();

function byteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function hasDisallowedControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function isMachineGcodeKey(value: string): value is MachineGcodeKey {
  return (MACHINE_GCODE_KEYS as readonly string[]).includes(value);
}

export function isProfileOverrideKey(value: string): value is ProfileOverrideKey {
  return (PROFILE_OVERRIDE_KEYS as readonly string[]).includes(value);
}

function refineOverrideValues(
  value: Record<string, string | null | undefined>,
  context: z.RefinementCtx,
): void {
  let total = 0;
  for (const [key, text] of Object.entries(value)) {
    if (text === null || text === undefined) continue;
    if (hasDisallowedControlCharacters(text)) {
      context.addIssue({
        code: 'custom',
        path: [key],
        message:
          'Profile values cannot contain control characters other than tab, newline or carriage return.',
      });
    }
    const bytes = byteLength(text);
    if (bytes > MAX_MACHINE_GCODE_FIELD_BYTES) {
      context.addIssue({
        code: 'custom',
        path: [key],
        message: `The value for ${key} exceeds the ${MAX_MACHINE_GCODE_FIELD_BYTES} byte limit.`,
      });
    }
    total += bytes;
  }
  if (total > MAX_MACHINE_GCODE_TOTAL_BYTES) {
    context.addIssue({
      code: 'custom',
      message: `Combined profile values exceed the ${MAX_MACHINE_GCODE_TOTAL_BYTES} byte limit.`,
    });
  }
}

export const machineGcodeOverridesSchema = z
  .partialRecord(
    z.enum(MACHINE_GCODE_KEYS),
    z.string().max(MAX_MACHINE_GCODE_FIELD_BYTES).nullable(),
  )
  .superRefine(refineOverrideValues);

export const profileOverridesSchema = z
  .partialRecord(
    z.enum(PROFILE_OVERRIDE_KEYS),
    z.string().max(MAX_MACHINE_GCODE_FIELD_BYTES).nullable(),
  )
  .superRefine(refineOverrideValues);

export const updateProfileOverrideSchema = z
  .object({
    overrides: profileOverridesSchema,
  })
  .strict();

export type UpdateProfileOverrideRequest = z.infer<typeof updateProfileOverrideSchema>;

export const gcodeProfileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(GCODE_PROFILE_NAME_MAX)
  .refine(
    (value) => !hasDisallowedControlCharacters(value),
    'Profile names cannot contain control characters.',
  );

export const gcodeProfileNotesSchema = z
  .string()
  .trim()
  .max(GCODE_PROFILE_NOTES_MAX)
  .refine(
    (value) => !hasDisallowedControlCharacters(value),
    'Profile notes cannot contain control characters.',
  );

export const createGcodeProfileSchema = z
  .object({
    name: gcodeProfileNameSchema,
    notes: gcodeProfileNotesSchema.optional(),
    overrides: profileOverridesSchema,
  })
  .strict();

export const updateGcodeProfileSchema = z
  .object({
    name: gcodeProfileNameSchema,
    notes: gcodeProfileNotesSchema.optional(),
    overrides: profileOverridesSchema,
    revision: z.number().int().min(0),
  })
  .strict();

export const setDefaultGcodeProfileSchema = z
  .object({
    profileId: z.string().min(1).nullable(),
    revision: z.number().int().min(0),
  })
  .strict();

export const duplicateGcodeProfileSchema = z
  .object({
    name: gcodeProfileNameSchema,
    notes: gcodeProfileNotesSchema.optional(),
  })
  .strict();

export type CreateGcodeProfileRequest = z.infer<typeof createGcodeProfileSchema>;
export type UpdateGcodeProfileRequest = z.infer<typeof updateGcodeProfileSchema>;
export type SetDefaultGcodeProfileRequest = z.infer<typeof setDefaultGcodeProfileSchema>;
export type DuplicateGcodeProfileRequest = z.infer<typeof duplicateGcodeProfileSchema>;

export interface ProfileSource {
  name: string;
  version: string;
  license: string;
  url: string;
}

export interface BuildVolume {
  area: string[];
  height: number;
  extruders: number;
}

export interface ProcessSummary {
  name: string;
  layerHeight: string;
}

export interface CustomGcodeSummary {
  active: boolean;
  fields: number;
  updatedAt: string;
}

export interface GcodeProfileSummary {
  id: string;
  name: string;
  notes?: string;
  fields: number;
  createdAt: string;
  updatedAt: string;
  default: boolean;
}

export interface GcodeProfileTargetSummary {
  defaultProfileId: string | null;
  profiles: GcodeProfileSummary[];
}

export interface GcodeProfileListResponse {
  printerId: string;
  nozzle: string;
  revision: number;
  defaultProfileId: string | null;
  profiles: GcodeProfileSummary[];
  supportedFields: ProfileOverrideKey[];
  defaults: Record<string, string>;
}

export interface GcodeProfileDetail {
  id: string;
  printerId: string;
  nozzle: string;
  name: string;
  notes?: string;
  overrides: ProfileOverrides;
  effective: Record<string, string>;
  defaults: Record<string, string>;
  supportedFields: ProfileOverrideKey[];
  default: boolean;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface NozzleSummary {
  diameter: string;
  machineProfile: string;
  template: string;
  defaultProcess: string;
  defaultFilament: string;
  build: BuildVolume;
  processes: ProcessSummary[];
  customGcode?: CustomGcodeSummary;
  gcodeProfiles?: GcodeProfileTargetSummary;
}

export interface PrinterSummary {
  id: string;
  name: string;
  series: string;
  maxColors: number;
  compatibility: {
    templateSource: string;
    flashStudio: string;
  };
  nozzles: NozzleSummary[];
}

export interface ProfileCatalog {
  generatedAt: string;
  sources: Record<string, ProfileSource>;
  printers: PrinterSummary[];
}

export interface SourceFilament {
  slot: number;
  color: string;
  type: string;
  name: string;
  used: boolean;
}

export interface SourceAnalysis {
  fileName: string;
  fileSize: number;
  sourceApp: string;
  sourcePrinter?: string;
  sourceProcess?: string;
  layerHeight?: number;
  nozzle?: string;
  plates: number;
  objects: number;
  triangles: number;
  colors: SourceFilament[];
  usedColorCount: number;
  hasPaint: boolean;
  hasCustomSupports: boolean;
  hasCustomSeams: boolean;
  hasProjectSettings: boolean;
  isSliced: boolean;
  warnings: string[];
}

export type ConversionStage = 'analysing' | 'profiling' | 'rewriting' | 'packaging' | 'validating';

export type JobStage = 'queued' | ConversionStage | 'completed' | 'failed';

export interface ConversionProgress {
  stage: ConversionStage;
  progress: number;
}

export type ConversionProgressHandler = (update: ConversionProgress) => void;

export type LayoutMode = 'center' | 'keep' | 'scale';

export interface ConversionOptions {
  printerId: string;
  nozzle: string;
  processName?: string;
  colorMapping?: Record<string, number>;
  preserveTemperatures?: boolean;
  keepAllColors?: boolean;
  layout?: LayoutMode;
  useProfileOverrides?: boolean;
  gcodeProfileId?: string;
}

export interface FilamentMapping {
  sourceSlot: number;
  sourceColor: string;
  sourceType: string;
  targetSlot: number;
  targetPreset: string;
  targetColor: string;
  targetType: string;
  merged: boolean;
}

export type Decision = 'kept' | 'translated' | 'clamped' | 'replaced' | 'dropped';

export interface ChangeEntry {
  key: string;
  category:
    | 'quality'
    | 'supports'
    | 'adhesion'
    | 'temperature'
    | 'filament'
    | 'machine'
    | 'metadata'
    | 'other';
  decision: Decision;
  sourceValue?: unknown;
  targetValue?: unknown;
  reason: string;
}

export interface PlateInfo {
  plate: number;
  objects: number;
  fits: boolean;
  moved: boolean;
  note?: string;
}

export interface ConversionReport {
  source: SourceAnalysis;
  target: {
    printerId: string;
    printerName: string;
    nozzle: string;
    processName: string;
    maxColors: number;
    filamentPresets: string[];
    templateSource: string;
    customGcode?: {
      active: boolean;
      profileId?: string;
      profileName?: string;
      fields: string[];
    };
  };
  settings: ChangeEntry[];
  filaments: FilamentMapping[];
  plates: PlateInfo[];
  warnings: string[];
  stats: {
    settingsKept: number;
    settingsChanged: number;
    settingsDropped: number;
    durationMs: number;
    outputBytes: number;
  };
}

export interface ConversionResult {
  report: ConversionReport;
  outputPath: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: string[];
  };
}

export const conversionOptionsSchema = z.object({
  printerId: z.string().min(1),
  nozzle: z.string().regex(/^\d+(\.\d+)?$/, 'Nozzle must be a decimal diameter such as 0.4'),
  processName: z.string().min(1).optional(),
  colorMapping: z.record(z.string(), z.number().int().min(1)).optional(),
  preserveTemperatures: z.boolean().optional(),
  keepAllColors: z.boolean().optional(),
  layout: z.enum(['center', 'keep', 'scale']).optional(),
  useProfileOverrides: z.boolean().optional(),
  gcodeProfileId: z.string().min(1).optional(),
});

export const createConversionSchema = conversionOptionsSchema.extend({
  uploadId: z.string().uuid(),
});

export type CreateConversionRequest = z.infer<typeof createConversionSchema>;
