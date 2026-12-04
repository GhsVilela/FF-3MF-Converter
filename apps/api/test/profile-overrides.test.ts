import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST_PROCESS_KEY } from '@ff3mf/shared';

describe('custom G-code profile overrides', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'ff3mf-profile-overrides-'));
    process.env.DATA_DIR = directory;
    vi.resetModules();
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
    delete process.env.DATA_DIR;
    vi.resetModules();
  });

  it('stores, reads and deletes an override for a printer and nozzle', async () => {
    const store = await import('../src/store.js');
    const overrides = await import('../src/profile-overrides.js');
    store.ensureDataDirs();

    const empty = overrides.readProfileOverride('ad5m', '0.4');
    expect(empty.active).toBe(false);
    expect(empty.supportedFields).toContain('machine_start_gcode');

    const saved = overrides.saveProfileOverride('ad5m', '0.4', {
      machine_start_gcode: 'START_PRINT\nG28',
      machine_end_gcode: 'END_PRINT',
    });
    expect(saved.active).toBe(true);
    expect(saved.overrides).toEqual({
      machine_start_gcode: 'START_PRINT\nG28',
      machine_end_gcode: 'END_PRINT',
    });
    expect(saved.effective.machine_start_gcode).toBe('START_PRINT\nG28');
    expect(overrides.getProfileOverrideSummary('ad5m', '0.4')).toMatchObject({
      active: true,
      fields: 2,
    });
    expect(existsSync(path.join(directory, 'profile-overrides', 'ad5m', '0.4.json'))).toBe(true);

    vi.resetModules();
    const restored = await import('../src/profile-overrides.js');
    expect(restored.readProfileOverride('ad5m', '0.4').overrides.machine_end_gcode).toBe(
      'END_PRINT',
    );

    restored.deleteProfileOverride('ad5m', '0.4');
    expect(restored.readProfileOverride('ad5m', '0.4').active).toBe(false);
    expect(restored.getProfileOverrideSummary('ad5m', '0.4')).toBeUndefined();
  });

  it('drops values that match the bundled profile', async () => {
    const store = await import('../src/store.js');
    const overrides = await import('../src/profile-overrides.js');
    store.ensureDataDirs();
    const defaults = overrides.readProfileOverride('ad5m', '0.4').defaults;
    const saved = overrides.saveProfileOverride('ad5m', '0.4', {
      machine_start_gcode: defaults.machine_start_gcode,
    });
    expect(saved.active).toBe(false);
    expect(existsSync(path.join(directory, 'profile-overrides', 'ad5m', '0.4.json'))).toBe(false);
  });

  it('rejects unsupported fields, identity keys and traversal-shaped targets', async () => {
    const overrides = await import('../src/profile-overrides.js');

    expect(() =>
      overrides.saveProfileOverride('ad5m', '0.4', {
        printer_model: 'Hacked',
      }),
    ).toThrow(/invalid|Unrecognized/i);

    expect(() =>
      overrides.saveProfileOverride('ad5m', '0.4', {
        time_lapse_gcode: 'G4 P1',
      }),
    ).toThrow(/does not support|not present/i);

    expect(() => overrides.readProfileOverride('../../etc', '0.4')).toThrow(/Unknown printer/);
  });

  it('rejects oversized G-code and control characters', async () => {
    const overrides = await import('../src/profile-overrides.js');

    expect(() =>
      overrides.saveProfileOverride('ad5m', '0.4', {
        machine_start_gcode: 'x'.repeat(40 * 1024),
      }),
    ).toThrow(/invalid|exceeds|Too big/i);

    expect(() =>
      overrides.saveProfileOverride('ad5m', '0.4', {
        machine_start_gcode: 'G28\u0000',
      }),
    ).toThrow(/invalid|control characters/i);
  });

  it('manages multiple named profiles, defaults and duplicates', async () => {
    const store = await import('../src/store.js');
    const overrides = await import('../src/profile-overrides.js');
    store.ensureDataDirs();

    const first = overrides.createProfile('ad5m', '0.4', {
      name: 'Z-Mod native',
      notes: 'native screen',
      overrides: { machine_start_gcode: 'START_PRINT\nG28' },
    });
    expect(first.default).toBe(true);

    const second = overrides.createProfile('ad5m', '0.4', {
      name: 'Z-Mod screenless',
      overrides: { machine_end_gcode: 'END_PRINT' },
    });
    expect(second.default).toBe(false);

    let list = overrides.listProfiles('ad5m', '0.4');
    expect(list.profiles).toHaveLength(2);
    expect(list.defaultProfileId).toBe(first.id);

    expect(() =>
      overrides.createProfile('ad5m', '0.4', {
        name: 'z-mod native',
        overrides: {},
      }),
    ).toThrow(/already exists/i);

    list = overrides.setDefaultProfile('ad5m', '0.4', null, list.revision);
    expect(list.defaultProfileId).toBeNull();
    list = overrides.setDefaultProfile('ad5m', '0.4', second.id, list.revision);
    expect(list.defaultProfileId).toBe(second.id);
    expect(overrides.getProfile('ad5m', '0.4', second.id).default).toBe(true);

    const updated = overrides.updateProfile('ad5m', '0.4', first.id, {
      name: 'Z-Mod native screen',
      notes: 'updated',
      overrides: { machine_start_gcode: 'START_PRINT' },
      revision: list.revision,
    });
    expect(updated.name).toBe('Z-Mod native screen');
    expect(updated.revision).toBe(list.revision + 1);

    const duplicate = overrides.duplicateProfile('ad5m', '0.4', second.id, {
      name: 'Z-Mod screenless copy',
    });
    expect(duplicate.default).toBe(false);
    expect(duplicate.overrides.machine_end_gcode).toBe('END_PRINT');

    overrides.deleteProfile('ad5m', '0.4', second.id);
    list = overrides.listProfiles('ad5m', '0.4');
    expect(list.profiles).toHaveLength(2);
    expect(list.defaultProfileId).not.toBe(second.id);
  });

  it('detects stale profile revisions', async () => {
    const overrides = await import('../src/profile-overrides.js');
    const profile = overrides.createProfile('ad5m', '0.4', {
      name: 'Revision test',
      overrides: { machine_start_gcode: 'G28' },
    });
    overrides.updateProfile('ad5m', '0.4', profile.id, {
      name: 'Revision test',
      overrides: { machine_start_gcode: 'G29' },
      revision: profile.revision,
    });
    expect(() =>
      overrides.updateProfile('ad5m', '0.4', profile.id, {
        name: 'Revision test',
        overrides: { machine_start_gcode: 'G30' },
        revision: profile.revision,
      }),
    ).toThrow(/changed in another tab/i);
  });

  it('migrates the version 1 single override to a named default profile', async () => {
    const file = path.join(directory, 'profile-overrides', 'ad5m', '0.4.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        printerId: 'ad5m',
        nozzle: '0.4',
        updatedAt: '2026-01-01T00:00:00.000Z',
        overrides: { machine_start_gcode: 'LEGACY START' },
      }),
    );

    const overrides = await import('../src/profile-overrides.js');
    const list = overrides.listProfiles('ad5m', '0.4');
    expect(list.defaultProfileId).toBe('legacy');
    expect(list.profiles).toMatchObject([
      { id: 'legacy', name: 'Custom G-code', default: true, fields: 1 },
    ]);

    overrides.saveProfileOverride('ad5m', '0.4', {
      machine_start_gcode: 'UPDATED START',
    });
    const migrated = overrides.listProfiles('ad5m', '0.4');
    expect(migrated.defaultProfileId).toBe('legacy');
    expect(overrides.getProfile('ad5m', '0.4', 'legacy').overrides.machine_start_gcode).toBe(
      'UPDATED START',
    );
  });

  it('reads version 2 profile files and rewrites them as version 3', async () => {
    const file = path.join(directory, 'profile-overrides', 'ad5m', '0.4.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 2,
        printerId: 'ad5m',
        nozzle: '0.4',
        revision: 2,
        defaultProfileId: 'profile-v2',
        profiles: [
          {
            id: 'profile-v2',
            name: 'Version two',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            overrides: { machine_start_gcode: 'V2 START' },
          },
        ],
      }),
    );

    const overrides = await import('../src/profile-overrides.js');
    expect(overrides.listProfiles('ad5m', '0.4').defaultProfileId).toBe('profile-v2');
    overrides.saveProfileOverride('ad5m', '0.4', {
      machine_start_gcode: 'V3 START',
    });
    const stored = JSON.parse(readFileSync(file, 'utf8')) as { schemaVersion: number };
    expect(stored.schemaVersion).toBe(3);
  });

  it('keeps legacy reset semantics when multiple profiles exist', async () => {
    const overrides = await import('../src/profile-overrides.js');
    const first = overrides.createProfile('ad5m', '0.4', {
      name: 'First',
      overrides: { machine_start_gcode: 'G28' },
    });
    const second = overrides.createProfile('ad5m', '0.4', {
      name: 'Second',
      overrides: { machine_end_gcode: 'END_PRINT' },
    });
    let list = overrides.listProfiles('ad5m', '0.4');
    list = overrides.setDefaultProfile('ad5m', '0.4', second.id, list.revision);
    expect(list.defaultProfileId).toBe(second.id);

    overrides.deleteProfileOverride('ad5m', '0.4');
    expect(overrides.readProfileOverride('ad5m', '0.4').active).toBe(false);
    const remaining = overrides.listProfiles('ad5m', '0.4');
    expect(remaining.defaultProfileId).toBeNull();
    expect(remaining.profiles.map((profile) => profile.id)).toEqual([first.id]);
  });

  it('stores post-processing scripts and exposes them for conversion', async () => {
    const overrides = await import('../src/profile-overrides.js');
    const script = 'C:\\Tools\\add_md5.py';
    const profile = overrides.createProfile('ad5m', '0.4', {
      name: 'MD5 post-process',
      overrides: { [POST_PROCESS_KEY]: script },
    });
    expect(profile.overrides[POST_PROCESS_KEY]).toBe(script);

    const list = overrides.listProfiles('ad5m', '0.4');
    expect(list.supportedFields).toContain(POST_PROCESS_KEY);
    expect(list.defaults[POST_PROCESS_KEY]).toBe('');

    const selection = overrides.getProfileForConversion('ad5m', '0.4');
    expect(selection?.postProcess).toBe(script);
    expect(selection?.overrides).toEqual({});

    overrides.updateProfile('ad5m', '0.4', profile.id, {
      name: 'MD5 post-process',
      overrides: { [POST_PROCESS_KEY]: script },
      revision: profile.revision,
    });
    expect(overrides.getProfile('ad5m', '0.4', profile.id).overrides[POST_PROCESS_KEY]).toBe(
      script,
    );
  });

  it('selects the requested or default profile for conversion', async () => {
    const overrides = await import('../src/profile-overrides.js');
    const first = overrides.createProfile('ad5m', '0.4', {
      name: 'First',
      overrides: { machine_start_gcode: 'G28' },
    });
    const second = overrides.createProfile('ad5m', '0.4', {
      name: 'Second',
      overrides: { machine_end_gcode: 'END_PRINT' },
    });
    expect(overrides.getProfileForConversion('ad5m', '0.4')?.id).toBe(first.id);
    expect(overrides.getProfileForConversion('ad5m', '0.4', second.id)?.name).toBe('Second');
    expect(() => overrides.getProfileForConversion('ad5m', '0.4', 'missing')).toThrow(
      /does not exist/i,
    );
  });
});
