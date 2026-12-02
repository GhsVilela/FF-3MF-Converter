import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  MAX_MACHINE_GCODE_TOTAL_BYTES,
  MACHINE_GCODE_KEYS,
  machineGcodeOverridesSchema,
  type CustomGcodeSummary,
  type MachineGcodeKey,
  type MachineGcodeOverrides,
} from '@ff3mf/shared';
import { ConversionError } from '@ff3mf/core';
import { loadMachineProfile } from '@ff3mf/profiles';
import { config } from './config.js';

const STORED_SCHEMA_VERSION = 1;
const storedOverrideSchema = z
  .object({
    schemaVersion: z.literal(STORED_SCHEMA_VERSION),
    printerId: z.string().min(1),
    nozzle: z.string().min(1),
    updatedAt: z.string().min(1),
    overrides: machineGcodeOverridesSchema,
  })
  .strict();

export interface ProfileOverrideDetails {
  printerId: string;
  nozzle: string;
  active: boolean;
  updatedAt?: string;
  supportedFields: MachineGcodeKey[];
  defaults: Record<string, string>;
  overrides: MachineGcodeOverrides;
  effective: Record<string, string>;
}

function overridesRoot(): string {
  return path.join(config.dataDir, 'profile-overrides');
}

function loadTarget(printerId: string, nozzle: string) {
  try {
    return loadMachineProfile(printerId, nozzle);
  } catch (error) {
    throw new ConversionError(
      'PROFILE_ERROR',
      error instanceof Error ? error.message : 'Unknown target profile',
    );
  }
}

function overridePath(printerId: string, nozzle: string): string {
  const root = overridesRoot();
  const full = path.resolve(root, printerId, `${nozzle}.json`);
  const relative = path.relative(root, full);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ConversionError('PROFILE_ERROR', 'Invalid custom profile path.');
  }
  return full;
}

function stringValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return stringValue(value[0]);
  if (value === undefined || value === null) return '';
  return String(value);
}

function supportedFields(machine: Record<string, unknown>): MachineGcodeKey[] {
  return MACHINE_GCODE_KEYS.filter((key) => key in machine);
}

function defaultsFor(
  machine: Record<string, unknown>,
  fields: MachineGcodeKey[],
): Record<string, string> {
  return Object.fromEntries(fields.map((key) => [key, stringValue(machine[key])]));
}

function validateOverrides(
  values: Record<string, unknown>,
  machine: Record<string, unknown>,
  fields: MachineGcodeKey[],
  defaults: Record<string, string>,
): MachineGcodeOverrides {
  const parsed = machineGcodeOverridesSchema.safeParse(values);
  if (!parsed.success) {
    throw new ConversionError(
      'PROFILE_ERROR',
      'The custom G-code override is invalid.',
      parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'overrides'}: ${issue.message}`,
      ),
    );
  }

  const allowed = new Set<string>(fields);
  const unsupported = Object.keys(parsed.data).filter((key) => !allowed.has(key));
  if (unsupported.length > 0) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `This printer profile does not support the requested G-code field${unsupported.length === 1 ? '' : 's'}.`,
      unsupported.map((key) => `${key} is not present in the target machine profile.`),
    );
  }

  const overrides: MachineGcodeOverrides = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === null || value === undefined) continue;
    if (!allowed.has(key)) continue;
    if (value === defaults[key]) continue;
    overrides[key as MachineGcodeKey] = value;
  }

  const totalBytes = Object.values(overrides).reduce(
    (sum, value) => sum + Buffer.byteLength(value, 'utf8'),
    0,
  );
  if (totalBytes > MAX_MACHINE_GCODE_TOTAL_BYTES) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `The combined custom G-code exceeds the ${MAX_MACHINE_GCODE_TOTAL_BYTES} byte limit.`,
    );
  }

  return overrides;
}

function readStoredOverride(file: string): z.infer<typeof storedOverrideSchema> {
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ConversionError('PROFILE_ERROR', 'The custom G-code override file is invalid.', [
      error instanceof Error ? error.message : String(error),
    ]);
  }
  const parsed = storedOverrideSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ConversionError('PROFILE_ERROR', 'The custom G-code override file is invalid.', [
      ...parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`),
    ]);
  }
  return parsed.data;
}

function detailsFor(
  printerId: string,
  nozzle: string,
  machine: Record<string, unknown>,
): ProfileOverrideDetails {
  const fields = supportedFields(machine);
  const defaults = defaultsFor(machine, fields);
  const file = overridePath(printerId, nozzle);
  let overrides: MachineGcodeOverrides = {};
  let updatedAt: string | undefined;

  if (existsSync(file)) {
    const stored = readStoredOverride(file);
    if (stored.printerId !== printerId || stored.nozzle !== nozzle) {
      throw new ConversionError(
        'PROFILE_ERROR',
        'The custom G-code override does not belong to this printer and nozzle.',
      );
    }
    overrides = validateOverrides(stored.overrides, machine, fields, defaults);
    updatedAt = stored.updatedAt;
  }

  return {
    printerId,
    nozzle,
    active: Object.keys(overrides).length > 0,
    updatedAt,
    supportedFields: fields,
    defaults,
    overrides,
    effective: { ...defaults, ...overrides },
  };
}

export function readProfileOverride(printerId: string, nozzle: string): ProfileOverrideDetails {
  const { printer, nozzle: target, machine } = loadTarget(printerId, nozzle);
  return detailsFor(printer.id, target.diameter, machine);
}

export function getProfileOverrideSummary(
  printerId: string,
  nozzle: string,
): CustomGcodeSummary | undefined {
  const details = readProfileOverride(printerId, nozzle);
  if (!details.active) return undefined;
  return {
    active: true,
    fields: Object.keys(details.overrides).length,
    updatedAt: details.updatedAt ?? new Date(0).toISOString(),
  };
}

export function saveProfileOverride(
  printerId: string,
  nozzle: string,
  values: Record<string, unknown>,
): ProfileOverrideDetails {
  const { printer, nozzle: target, machine } = loadTarget(printerId, nozzle);
  const fields = supportedFields(machine);
  const defaults = defaultsFor(machine, fields);
  const overrides = validateOverrides(values, machine, fields, defaults);
  const file = overridePath(printer.id, target.diameter);

  if (Object.keys(overrides).length === 0) {
    rmSync(file, { force: true });
    return detailsFor(printer.id, target.diameter, machine);
  }

  const payload: z.infer<typeof storedOverrideSchema> = {
    schemaVersion: STORED_SCHEMA_VERSION,
    printerId: printer.id,
    nozzle: target.diameter,
    updatedAt: new Date().toISOString(),
    overrides,
  };
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    renameSync(temporary, file);
  } catch {
    // Windows can refuse to replace an existing file with rename(). The
    // fallback still keeps the write inside the validated profile directory.
    writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    rmSync(temporary, { force: true });
  }
  return detailsFor(printer.id, target.diameter, machine);
}

export function deleteProfileOverride(printerId: string, nozzle: string): void {
  const { printer, nozzle: target } = loadTarget(printerId, nozzle);
  rmSync(overridePath(printer.id, target.diameter), { force: true });
}
