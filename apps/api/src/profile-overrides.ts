import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  GCODE_PROFILE_NAME_MAX,
  GCODE_PROFILE_NOTES_MAX,
  MAX_GCODE_PROFILES_PER_TARGET,
  MAX_MACHINE_GCODE_TOTAL_BYTES,
  MACHINE_GCODE_KEYS,
  POST_PROCESS_KEY,
  gcodeProfileNameSchema,
  gcodeProfileNotesSchema,
  isMachineGcodeKey,
  isProfileOverrideKey,
  profileOverridesSchema,
  type CustomGcodeSummary,
  type GcodeProfileDetail,
  type GcodeProfileListResponse,
  type GcodeProfileSummary,
  type GcodeProfileTargetSummary,
  type MachineGcodeOverrides,
  type ProfileOverrideKey,
  type ProfileOverrides,
} from '@ff3mf/shared';
import { ConversionError } from '@ff3mf/core';
import { loadMachineProfile } from '@ff3mf/profiles';
import { config } from './config.js';

const STORED_SCHEMA_VERSION = 3;
const LEGACY_PROFILE_ID = 'legacy';

const storedProfileOverridesSchema = profileOverridesSchema.transform((value) => {
  const overrides: ProfileOverrides = {};
  for (const [key, text] of Object.entries(value)) {
    if (typeof text === 'string' && isProfileOverrideKey(key)) {
      overrides[key] = text;
    }
  }
  return overrides;
});

const legacyStoredSchema = z
  .object({
    schemaVersion: z.literal(1),
    printerId: z.string().min(1),
    nozzle: z.string().min(1),
    updatedAt: z.string().min(1),
    overrides: storedProfileOverridesSchema,
  })
  .strict();

const storedProfileSchema = z
  .object({
    id: z.string().min(1),
    name: gcodeProfileNameSchema,
    notes: gcodeProfileNotesSchema.optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    overrides: storedProfileOverridesSchema,
  })
  .strict();

const storedDocumentSchema = z
  .object({
    schemaVersion: z.union([z.literal(2), z.literal(3)]),
    printerId: z.string().min(1),
    nozzle: z.string().min(1),
    revision: z.number().int().min(0),
    defaultProfileId: z.string().min(1).nullable(),
    profiles: z.array(storedProfileSchema).max(MAX_GCODE_PROFILES_PER_TARGET),
  })
  .strict();

type StoredProfile = z.infer<typeof storedProfileSchema>;
interface StoredDocument {
  schemaVersion: typeof STORED_SCHEMA_VERSION;
  printerId: string;
  nozzle: string;
  revision: number;
  defaultProfileId: string | null;
  profiles: StoredProfile[];
}

interface TargetContext {
  printerId: string;
  nozzle: string;
  machine: Record<string, unknown>;
  supportedFields: ProfileOverrideKey[];
  defaults: Record<string, string>;
}

export interface ProfileOverrideDetails {
  printerId: string;
  nozzle: string;
  active: boolean;
  updatedAt?: string;
  supportedFields: ProfileOverrideKey[];
  defaults: Record<string, string>;
  overrides: ProfileOverrides;
  effective: Record<string, string>;
}

export class ProfileConflictError extends Error {
  constructor() {
    super('This profile changed in another tab or request. Reload and try again.');
    this.name = 'ProfileConflictError';
  }
}

function overridesRoot(): string {
  return path.join(config.dataDir, 'profile-overrides');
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

function stringValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return stringValue(value[0]);
  if (value === undefined || value === null) return '';
  return String(value);
}

function supportedFields(machine: Record<string, unknown>): ProfileOverrideKey[] {
  return [...MACHINE_GCODE_KEYS.filter((key) => key in machine), POST_PROCESS_KEY];
}

function defaultsFor(
  machine: Record<string, unknown>,
  fields: ProfileOverrideKey[],
): Record<string, string> {
  return Object.fromEntries(
    fields.map((key) => [key, key === POST_PROCESS_KEY ? '' : stringValue(machine[key])]),
  );
}

function targetContext(printerId: string, nozzle: string): TargetContext {
  const { printer, nozzle: target, machine } = loadTarget(printerId, nozzle);
  const fields = supportedFields(machine);
  return {
    printerId: printer.id,
    nozzle: target.diameter,
    machine,
    supportedFields: fields,
    defaults: defaultsFor(machine, fields),
  };
}

function validateOverrides(
  values: Record<string, unknown>,
  context: TargetContext,
): ProfileOverrides {
  const parsed = profileOverridesSchema.safeParse(values);
  if (!parsed.success) {
    throw new ConversionError(
      'PROFILE_ERROR',
      'The custom G-code override is invalid.',
      parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'overrides'}: ${issue.message}`,
      ),
    );
  }

  const allowed = new Set<string>(context.supportedFields);
  const unsupported = Object.keys(parsed.data).filter((key) => !allowed.has(key));
  if (unsupported.length > 0) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `This printer profile does not support the requested field${unsupported.length === 1 ? '' : 's'}.`,
      unsupported.map((key) => `${key} is not supported by the target profile.`),
    );
  }

  const overrides: ProfileOverrides = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === null || value === undefined) continue;
    if (!allowed.has(key)) continue;
    if (value === context.defaults[key]) continue;
    overrides[key as ProfileOverrideKey] = value;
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

function cleanName(value: string): string {
  const parsed = gcodeProfileNameSchema.safeParse(value);
  if (!parsed.success) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `Profile names must be 1 to ${GCODE_PROFILE_NAME_MAX} characters and cannot contain control characters.`,
    );
  }
  return parsed.data;
}

function cleanNotes(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = gcodeProfileNotesSchema.safeParse(value);
  if (!parsed.success) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `Profile notes must be at most ${GCODE_PROFILE_NOTES_MAX} characters and cannot contain control characters.`,
    );
  }
  return parsed.data;
}

function ensureUniqueName(profiles: StoredProfile[], name: string, excludeId?: string): void {
  const normalized = name.toLocaleLowerCase();
  const duplicate = profiles.find(
    (profile) => profile.id !== excludeId && profile.name.toLocaleLowerCase() === normalized,
  );
  if (duplicate) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `A profile named "${name}" already exists for this printer and nozzle.`,
    );
  }
}

function emptyDocument(context: TargetContext): StoredDocument {
  return {
    schemaVersion: STORED_SCHEMA_VERSION,
    printerId: context.printerId,
    nozzle: context.nozzle,
    revision: 0,
    defaultProfileId: null,
    profiles: [],
  };
}

function normalizeDocument(raw: unknown, context: TargetContext): StoredDocument {
  if (!raw || typeof raw !== 'object') {
    throw new ConversionError('PROFILE_ERROR', 'The custom G-code profile file is invalid.');
  }
  const version = (raw as { schemaVersion?: unknown }).schemaVersion;

  if (version === 1) {
    const parsed = legacyStoredSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ConversionError('PROFILE_ERROR', 'The custom G-code profile file is invalid.', [
        ...parsed.error.issues.map(
          (issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`,
        ),
      ]);
    }
    if (parsed.data.printerId !== context.printerId || parsed.data.nozzle !== context.nozzle) {
      throw new ConversionError(
        'PROFILE_ERROR',
        'The custom G-code override does not belong to this printer and nozzle.',
      );
    }
    const overrides = validateOverrides(parsed.data.overrides, context);
    if (Object.keys(overrides).length === 0) {
      return emptyDocument(context);
    }
    return {
      schemaVersion: STORED_SCHEMA_VERSION,
      printerId: context.printerId,
      nozzle: context.nozzle,
      revision: 1,
      defaultProfileId: LEGACY_PROFILE_ID,
      profiles: [
        {
          id: LEGACY_PROFILE_ID,
          name: 'Custom G-code',
          createdAt: parsed.data.updatedAt,
          updatedAt: parsed.data.updatedAt,
          overrides,
        },
      ],
    };
  }

  const parsed = storedDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConversionError('PROFILE_ERROR', 'The custom G-code profile file is invalid.', [
      ...parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`),
    ]);
  }
  if (parsed.data.printerId !== context.printerId || parsed.data.nozzle !== context.nozzle) {
    throw new ConversionError(
      'PROFILE_ERROR',
      'The custom G-code profile file does not belong to this printer and nozzle.',
    );
  }

  const ids = new Set<string>();
  const names = new Set<string>();
  const profiles: StoredProfile[] = [];
  for (const profile of parsed.data.profiles) {
    if (ids.has(profile.id)) {
      throw new ConversionError(
        'PROFILE_ERROR',
        'The profile file contains duplicate profile IDs.',
      );
    }
    const nameKey = profile.name.toLocaleLowerCase();
    if (names.has(nameKey)) {
      throw new ConversionError(
        'PROFILE_ERROR',
        'The profile file contains duplicate profile names.',
      );
    }
    ids.add(profile.id);
    names.add(nameKey);
    profiles.push({
      ...profile,
      name: cleanName(profile.name),
      notes: cleanNotes(profile.notes),
      overrides: validateOverrides(profile.overrides, context),
    });
  }

  let defaultProfileId = parsed.data.defaultProfileId;
  if (defaultProfileId !== null && !profiles.some((profile) => profile.id === defaultProfileId)) {
    defaultProfileId = null;
  }

  return {
    schemaVersion: STORED_SCHEMA_VERSION,
    printerId: parsed.data.printerId,
    nozzle: parsed.data.nozzle,
    revision: parsed.data.revision,
    defaultProfileId,
    profiles,
  };
}

function readDocument(context: TargetContext): StoredDocument {
  const file = overridePath(context.printerId, context.nozzle);
  if (!existsSync(file)) return emptyDocument(context);
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ConversionError('PROFILE_ERROR', 'The custom G-code profile file is invalid.', [
      error instanceof Error ? error.message : String(error),
    ]);
  }
  return normalizeDocument(payload, context);
}

function writeDocument(context: TargetContext, document: StoredDocument): void {
  const file = overridePath(context.printerId, context.nozzle);
  if (document.profiles.length === 0) {
    rmSync(file, { force: true });
    return;
  }

  const payload: StoredDocument = {
    ...document,
    schemaVersion: STORED_SCHEMA_VERSION,
    printerId: context.printerId,
    nozzle: context.nozzle,
  };
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temporary, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    renameSync(temporary, file);
  } catch {
    // Windows can refuse to replace an existing file with rename(). The
    // fallback still keeps the write inside the validated profile directory.
    writeFileSync(file, serialized, { encoding: 'utf8', mode: 0o600 });
    rmSync(temporary, { force: true });
  }
}

function summaryFor(profile: StoredProfile, defaultProfileId: string | null): GcodeProfileSummary {
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.notes ? { notes: profile.notes } : {}),
    fields: Object.keys(profile.overrides).length,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    default: profile.id === defaultProfileId,
  };
}

function detailFor(
  context: TargetContext,
  document: StoredDocument,
  profile: StoredProfile,
): GcodeProfileDetail {
  return {
    id: profile.id,
    printerId: context.printerId,
    nozzle: context.nozzle,
    name: profile.name,
    ...(profile.notes ? { notes: profile.notes } : {}),
    overrides: profile.overrides,
    effective: { ...context.defaults, ...profile.overrides },
    defaults: context.defaults,
    supportedFields: context.supportedFields,
    default: profile.id === document.defaultProfileId,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    revision: document.revision,
  };
}

function listFor(context: TargetContext, document: StoredDocument): GcodeProfileListResponse {
  return {
    printerId: context.printerId,
    nozzle: context.nozzle,
    revision: document.revision,
    defaultProfileId: document.defaultProfileId,
    profiles: document.profiles.map((profile) => summaryFor(profile, document.defaultProfileId)),
    supportedFields: context.supportedFields,
    defaults: context.defaults,
  };
}

export function listProfiles(printerId: string, nozzle: string): GcodeProfileListResponse {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  return listFor(context, document);
}

export function getProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
): GcodeProfileDetail {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  const profile = document.profiles.find((entry) => entry.id === profileId);
  if (!profile) {
    throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
  }
  return detailFor(context, document, profile);
}

export function createProfile(
  printerId: string,
  nozzle: string,
  input: { name: string; notes?: string; overrides: Record<string, unknown> },
): GcodeProfileDetail {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  if (document.profiles.length >= MAX_GCODE_PROFILES_PER_TARGET) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `This printer and nozzle already have the maximum of ${MAX_GCODE_PROFILES_PER_TARGET} G-code profiles.`,
    );
  }
  const name = cleanName(input.name);
  ensureUniqueName(document.profiles, name);
  const notes = cleanNotes(input.notes);
  const now = new Date().toISOString();
  const profile: StoredProfile = {
    id: randomUUID(),
    name,
    ...(notes ? { notes } : {}),
    createdAt: now,
    updatedAt: now,
    overrides: validateOverrides(input.overrides, context),
  };
  document.profiles.push(profile);
  if (document.profiles.length === 1) document.defaultProfileId = profile.id;
  document.revision += 1;
  writeDocument(context, document);
  return detailFor(context, document, profile);
}

export function updateProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
  input: { name: string; notes?: string; overrides: Record<string, unknown>; revision: number },
): GcodeProfileDetail {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  if (input.revision !== document.revision) throw new ProfileConflictError();
  const profile = document.profiles.find((entry) => entry.id === profileId);
  if (!profile) {
    throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
  }
  const name = cleanName(input.name);
  ensureUniqueName(document.profiles, name, profileId);
  profile.name = name;
  const notes = cleanNotes(input.notes);
  if (notes) profile.notes = notes;
  else delete profile.notes;
  profile.overrides = validateOverrides(input.overrides, context);
  profile.updatedAt = new Date().toISOString();
  document.revision += 1;
  writeDocument(context, document);
  return detailFor(context, document, profile);
}

export function deleteProfile(printerId: string, nozzle: string, profileId: string): void {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  const profile = document.profiles.find((entry) => entry.id === profileId);
  if (!profile) {
    throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
  }
  document.profiles = document.profiles.filter((entry) => entry.id !== profileId);
  if (document.defaultProfileId === profileId) {
    document.defaultProfileId =
      [...document.profiles].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
        ?.id ?? null;
  }
  document.revision += 1;
  writeDocument(context, document);
}

export function setDefaultProfile(
  printerId: string,
  nozzle: string,
  profileId: string | null,
  revision: number,
): GcodeProfileListResponse {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  if (revision !== document.revision) throw new ProfileConflictError();
  if (profileId !== null && !document.profiles.some((profile) => profile.id === profileId)) {
    throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
  }
  document.defaultProfileId = profileId;
  document.revision += 1;
  writeDocument(context, document);
  return listFor(context, document);
}

export function duplicateProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
  input: { name: string; notes?: string },
): GcodeProfileDetail {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  if (document.profiles.length >= MAX_GCODE_PROFILES_PER_TARGET) {
    throw new ConversionError(
      'PROFILE_ERROR',
      `This printer and nozzle already have the maximum of ${MAX_GCODE_PROFILES_PER_TARGET} G-code profiles.`,
    );
  }
  const source = document.profiles.find((entry) => entry.id === profileId);
  if (!source) {
    throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
  }
  const name = cleanName(input.name);
  ensureUniqueName(document.profiles, name);
  const notes = cleanNotes(input.notes) ?? source.notes;
  const now = new Date().toISOString();
  const profile: StoredProfile = {
    id: randomUUID(),
    name,
    ...(notes ? { notes } : {}),
    createdAt: now,
    updatedAt: now,
    overrides: { ...source.overrides },
  };
  document.profiles.push(profile);
  document.revision += 1;
  writeDocument(context, document);
  return detailFor(context, document, profile);
}

function legacyDetails(context: TargetContext, document: StoredDocument): ProfileOverrideDetails {
  const profile = document.profiles.find((entry) => entry.id === document.defaultProfileId);
  const overrides = profile?.overrides ?? {};
  return {
    printerId: context.printerId,
    nozzle: context.nozzle,
    active: Object.keys(overrides).length > 0,
    ...(profile ? { updatedAt: profile.updatedAt } : {}),
    supportedFields: context.supportedFields,
    defaults: context.defaults,
    overrides,
    effective: { ...context.defaults, ...overrides },
  };
}

export function readProfileOverride(printerId: string, nozzle: string): ProfileOverrideDetails {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  return legacyDetails(context, document);
}

export function saveProfileOverride(
  printerId: string,
  nozzle: string,
  values: Record<string, unknown>,
): ProfileOverrideDetails {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  const overrides = validateOverrides(values, context);
  let profile = document.profiles.find((entry) => entry.id === document.defaultProfileId);
  if (!profile) {
    profile = document.profiles.find((entry) => entry.name === 'Custom G-code');
  }
  const now = new Date().toISOString();
  if (profile) {
    profile.overrides = overrides;
    profile.updatedAt = now;
    document.defaultProfileId = profile.id;
  } else if (Object.keys(overrides).length > 0) {
    if (document.profiles.length >= MAX_GCODE_PROFILES_PER_TARGET) {
      throw new ConversionError(
        'PROFILE_ERROR',
        `This printer and nozzle already have the maximum of ${MAX_GCODE_PROFILES_PER_TARGET} G-code profiles.`,
      );
    }
    let name = 'Custom G-code';
    let index = 2;
    while (
      document.profiles.some((entry) => entry.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    ) {
      name = `Custom G-code ${index}`;
      index += 1;
    }
    profile = {
      id: randomUUID(),
      name,
      createdAt: now,
      updatedAt: now,
      overrides,
    };
    document.profiles.push(profile);
    document.defaultProfileId = profile.id;
  }

  document.revision += 1;
  writeDocument(context, document);
  return legacyDetails(context, document);
}

export function deleteProfileOverride(printerId: string, nozzle: string): void {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  if (document.defaultProfileId === null) return;
  document.profiles = document.profiles.filter(
    (profile) => profile.id !== document.defaultProfileId,
  );
  document.defaultProfileId = null;
  document.revision += 1;
  writeDocument(context, document);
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

export function getGcodeProfileTargetSummary(
  printerId: string,
  nozzle: string,
): GcodeProfileTargetSummary | undefined {
  const list = listProfiles(printerId, nozzle);
  if (list.profiles.length === 0) return undefined;
  return {
    defaultProfileId: list.defaultProfileId,
    profiles: list.profiles,
  };
}

export function getProfileForConversion(
  printerId: string,
  nozzle: string,
  profileId?: string,
):
  | {
      id: string;
      name: string;
      overrides: MachineGcodeOverrides;
      postProcess?: string;
    }
  | undefined {
  const context = targetContext(printerId, nozzle);
  const document = readDocument(context);
  const profile = profileId
    ? document.profiles.find((entry) => entry.id === profileId)
    : document.profiles.find((entry) => entry.id === document.defaultProfileId);
  if (!profile) {
    if (profileId) {
      throw new ConversionError('PROFILE_ERROR', 'The selected G-code profile does not exist.');
    }
    return undefined;
  }
  const overrides: MachineGcodeOverrides = {};
  for (const [key, value] of Object.entries(profile.overrides)) {
    if (isMachineGcodeKey(key) && typeof value === 'string') {
      overrides[key] = value;
    }
  }
  const postProcess = profile.overrides[POST_PROCESS_KEY];
  if (Object.keys(overrides).length === 0 && postProcess === undefined) return undefined;
  return {
    id: profile.id,
    name: profile.name,
    overrides,
    ...(postProcess !== undefined ? { postProcess } : {}),
  };
}
