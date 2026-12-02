import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
});
