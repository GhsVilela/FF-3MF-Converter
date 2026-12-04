import { afterEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { readZip } from '../src/zip.js';
import { analyze3mf, analyze3mfProject, convert3mf } from '../src/convert.js';
import { ConversionError } from '../src/errors.js';
import { encodePaintState } from '../src/paint.js';
import { loadSourceAsync } from '../src/source.js';
import { createFixtureAsync } from './fixtures.js';
import { loadTargetProfile } from '@ff3mf/profiles';

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function paintValues(xml: string): string[] {
  return [...xml.matchAll(/paint_color="([^"]+)"/g)].map((match) => match[1] ?? '');
}

describe('3MF conversion', () => {
  it('converts a four-colour project for AD5X', async () => {
    const fixture = await createFixtureAsync({
      paintStates: ['4', '8', '0C', '1C'],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5x', '0.4', '0.16mm Standard @FF AD5X');
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5x',
      nozzle: '0.4',
      preserveTemperatures: true,
      layout: 'center',
    });

    expect(result.report.target.printerName).toBe('FlashForge AD5X');
    expect(result.report.target.processName).toBe('0.16mm Standard @FF AD5X');
    expect(result.report.filaments).toHaveLength(4);

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.printer_model).toBe('Flashforge AD5X');
    expect(config.filament_colour).toHaveLength(4);
    expect(config.filament_settings_id).toHaveLength(4);
    expect(config.nozzle_diameter).toEqual(['0.4']);
    expect(config.different_settings_to_system).toHaveLength(6);
    expect(config.print_compatible_printers).toContain('Flashforge AD5X 0.4 nozzle');
    expect(config.layer_height).toBe('0.16');
    expect(config.wall_loops).toBe('4');
    expect(config.enable_support).toBe('1');

    const part = contents.files.get('3D/Objects/part.model')!.toString('utf8');
    expect(new Set(paintValues(part))).toEqual(new Set(['4', '8', '0C', '1C']));
    expect(contents.files.get('Metadata/model_settings.config')).toBeDefined();
  });

  it('merges four colours into one slot on AD5M', async () => {
    const fixture = await createFixtureAsync({
      paintStates: ['4', '8', '0C', '1C'],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4');
    await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      preserveTemperatures: true,
      layout: 'center',
    });

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.printer_model).toBe('Flashforge Adventurer 5M');
    expect(config.filament_colour).toHaveLength(1);
    expect(config.filament_settings_id).toHaveLength(1);
    expect(config.different_settings_to_system).toHaveLength(3);
    expect(config.enable_prime_tower).toBe('0');

    const part = contents.files.get('3D/Objects/part.model')!.toString('utf8');
    expect(new Set(paintValues(part))).toEqual(new Set(['4']));
  });

  it('uses target defaults for a generic geometry-only 3MF', async () => {
    const fixture = await createFixtureAsync({ withSettings: false });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4');
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });

    expect(result.report.source.hasProjectSettings).toBe(false);
    expect(result.report.filaments).toHaveLength(1);
    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.printer_model).toBe('Flashforge Adventurer 5M');
    expect(config.filament_colour).toHaveLength(1);
  });

  it('converts for the four-toolhead Creator 5', async () => {
    const fixture = await createFixtureAsync({
      paintStates: ['4', '8', '0C', '1C'],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('creator-5', '0.4');
    await convert3mf(fixture.file, output, profile, {
      printerId: 'creator-5',
      nozzle: '0.4',
      preserveTemperatures: true,
      layout: 'center',
    });
    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.printer_model).toBe('Flashforge Creator 5');
    expect(config.nozzle_diameter).toHaveLength(4);
    expect(config.filament_colour).toHaveLength(4);
    expect(config.different_settings_to_system).toHaveLength(6);
    expect(config.filament_map_mode).toBe('Auto For Flush');
  });

  it('keeps all source colours when requested for a four-toolhead printer', async () => {
    const states = [1, 2, 3, 4, 5, 6];
    const fixture = await createFixtureAsync({
      paintStates: states.map((state) => encodePaintState(state)),
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('creator-5', '0.4');
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'creator-5',
      nozzle: '0.4',
      preserveTemperatures: true,
      keepAllColors: true,
      layout: 'center',
    });

    expect(result.report.filaments).toHaveLength(6);
    expect(result.report.warnings.join(' ')).toContain('Keeping all 6 source colours');

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.filament_colour).toHaveLength(6);
    expect(config.filament_settings_id).toHaveLength(6);
    expect(config.different_settings_to_system).toHaveLength(8);

    const part = contents.files.get('3D/Objects/part.model')!.toString('utf8');
    expect(new Set(paintValues(part))).toEqual(
      new Set(states.map((state) => encodePaintState(state))),
    );
  });

  it('counts and keeps a support-interface filament that is not painted', async () => {
    const fixture = await createFixtureAsync({
      paintStates: ['4', '8', '0C', '1C'],
      supportInterfaceFilament: 5,
      filamentColors: ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF', '#C0C0C0'],
      filamentTypes: ['PLA', 'PLA', 'PLA', 'PLA', 'PETG'],
      filamentNames: [
        'Bambu PLA Basic',
        'Bambu PLA Basic',
        'Bambu PLA Basic',
        'Bambu PLA Basic',
        'Bambu PETG Basic',
      ],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('creator-5', '0.4');

    const analysis = await analyze3mf(fixture.file);
    expect(analysis.usedColorCount).toBe(5);
    expect(analysis.colors[4]).toMatchObject({ slot: 5, type: 'PETG', used: true });

    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'creator-5',
      nozzle: '0.4',
      preserveTemperatures: true,
      keepAllColors: true,
      layout: 'center',
    });

    expect(result.report.filaments).toHaveLength(5);
    expect(result.report.filaments[4]).toMatchObject({
      sourceSlot: 5,
      sourceType: 'PETG',
      targetSlot: 5,
    });

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.filament_colour).toHaveLength(5);
    expect(config.filament_colour[4]).toBe('#C0C0C0');
    expect(config.filament_type[4]).toBe('PETG');

    const modelSettings = contents.files.get('Metadata/model_settings.config')!.toString('utf8');
    expect(modelSettings).toContain('key="support_interface_filament" value="5"');
  });

  it('applies object scale to world bounds', async () => {
    const fixture = await createFixtureAsync({
      itemTransform: '0.5 0 0 0 0.5 0 0 0 0.5 0 0 0',
    });
    cleanups.push(fixture.cleanup);
    const source = await loadSourceAsync(fixture.file);
    expect(source.worldBounds).not.toBeNull();
    expect((source.worldBounds?.max[0] ?? 0) - (source.worldBounds?.min[0] ?? 0)).toBeCloseTo(
      10,
      5,
    );
    expect((source.worldBounds?.max[1] ?? 0) - (source.worldBounds?.min[1] ?? 0)).toBeCloseTo(
      10,
      5,
    );
  });

  it('checks each build plate separately for multi-plate projects', async () => {
    const fixture = await createFixtureAsync({
      plateCount: 2,
      itemTransforms: ['1 0 0 0 1 0 0 0 1 90 90 0', '1 0 0 0 1 0 0 0 1 90 390 0'],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4');
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });

    expect(result.report.plates).toHaveLength(2);
    expect(result.report.plates.every((plate) => plate.fits)).toBe(true);
    expect(result.report.plates.map((plate) => plate.objects)).toEqual([1, 1]);
    expect(result.report.warnings.join(' ')).toContain('Multiple build plates');
    expect(result.report.warnings.join(' ')).not.toContain('does not fit');
  });

  it('generates model settings for a bare geometry 3MF', async () => {
    const fixture = await createFixtureAsync({
      withSettings: false,
      withModelSettings: false,
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4');
    await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });
    const contents = await readZip(output);
    const modelSettings = contents.files.get('Metadata/model_settings.config')!.toString('utf8');
    expect(modelSettings).toContain('plater_id');
    expect(modelSettings).toContain('value="1"');
  });

  it('reports conversion progress through each stage', async () => {
    const fixture = await createFixtureAsync({
      paintStates: ['4', '8', '0C', '1C'],
    });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5x', '0.4', '0.16mm Standard @FF AD5X');
    const updates: Array<{ stage: string; progress: number }> = [];

    await convert3mf(
      fixture.file,
      output,
      profile,
      {
        printerId: 'ad5x',
        nozzle: '0.4',
        preserveTemperatures: true,
        layout: 'center',
      },
      (update) => updates.push(update),
    );

    expect(updates[0]?.stage).toBe('analysing');
    expect(new Set(updates.map((update) => update.stage))).toEqual(
      new Set(['analysing', 'profiling', 'rewriting', 'packaging', 'validating']),
    );
    expect(updates.at(-1)?.stage).toBe('validating');
    const progresses = updates.map((update) => update.progress);
    expect(progresses).toEqual([...progresses].sort((left, right) => left - right));
    expect(progresses.at(-1)).toBeGreaterThan(90);
    expect(progresses.at(-1)).toBeLessThan(100);
  });

  it('extracts the first plate preview from the 3MF package', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
      'base64',
    );
    const fixture = await createFixtureAsync({ thumbnail: png });
    cleanups.push(fixture.cleanup);

    const result = await analyze3mfProject(fixture.file);
    expect(result.thumbnails).toHaveLength(1);
    expect(result.thumbnails[0]?.mime).toBe('image/png');
    expect(result.thumbnails[0]?.name).toBe('Metadata/plate_1.png');
    expect(result.thumbnails[0]?.plate).toBe(1);
    expect(result.thumbnails[0]?.data.equals(png)).toBe(true);

    const plainFixture = await createFixtureAsync();
    cleanups.push(plainFixture.cleanup);
    const withoutPreview = await analyze3mfProject(plainFixture.file);
    expect(withoutPreview.thumbnails).toHaveLength(0);
  });

  it('extracts every available plate preview', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
      'base64',
    );
    const fixture = await createFixtureAsync({
      plateCount: 3,
      thumbnails: [png, png, png],
    });
    cleanups.push(fixture.cleanup);

    const result = await analyze3mfProject(fixture.file);
    expect(result.analysis.plates).toBe(3);
    expect(result.thumbnails.map((thumbnail) => thumbnail.plate)).toEqual([1, 2, 3]);
  });

  it('rejects sliced print files', async () => {
    const fixture = await createFixtureAsync({ sliced: true });
    cleanups.push(fixture.cleanup);
    const profile = loadTargetProfile('ad5m', '0.4');
    await expect(
      convert3mf(fixture.file, path.join(fixture.directory, 'out.3mf'), profile, {
        printerId: 'ad5m',
        nozzle: '0.4',
      }),
    ).rejects.toMatchObject<Partial<ConversionError>>({ code: 'SLICED_FILE' });
  });

  it('applies custom machine G-code and records it in the printer overrides', async () => {
    const fixture = await createFixtureAsync();
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4', undefined, {
      machineOverrides: {
        machine_start_gcode: '; custom start\nG28',
        machine_end_gcode: 'END_PRINT',
      },
      machineGcodeProfile: { id: 'test-profile', name: 'Test profile' },
    });
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.machine_start_gcode).toBe('; custom start\nG28');
    expect(config.machine_end_gcode).toBe('END_PRINT');
    const diff = config.different_settings_to_system as string[];
    expect(diff.at(-1)?.split(';')).toEqual(
      expect.arrayContaining(['machine_start_gcode', 'machine_end_gcode']),
    );
    expect(result.report.target.customGcode).toEqual({
      active: true,
      profileId: 'test-profile',
      profileName: 'Test profile',
      fields: ['machine_start_gcode', 'machine_end_gcode'],
    });
    expect(result.report.warnings.join(' ')).toContain(
      'Custom G-code profile "Test profile" is applied',
    );
  });

  it('applies a post-processing script and never transfers the source script', async () => {
    const fixture = await createFixtureAsync({ sourcePostProcess: 'SOURCE SCRIPT' });
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const script = 'C:\\Tools\\add_md5.py';
    const profile = loadTargetProfile('ad5m', '0.4', undefined, {
      postProcess: script,
      machineGcodeProfile: { id: 'post-process-profile', name: 'MD5 profile' },
    });
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.post_process).toBe(script);
    expect(String(config.different_settings_to_system[0]).split(';')).toContain('post_process');
    expect(result.report.target.customGcode).toMatchObject({
      active: true,
      profileId: 'post-process-profile',
      profileName: 'MD5 profile',
      fields: ['post_process'],
    });
    expect(result.report.warnings.join(' ')).toContain('post-processing script');
    expect(
      result.report.settings.find(
        (entry) => entry.key === 'post_process' && entry.decision === 'dropped',
      )?.reason,
    ).toContain('Source post-processing scripts are not transferred');
  });

  it('ignores identity keys passed as custom G-code overrides', async () => {
    const fixture = await createFixtureAsync();
    cleanups.push(fixture.cleanup);
    const output = path.join(fixture.directory, 'out.3mf');
    const profile = loadTargetProfile('ad5m', '0.4', undefined, {
      machineOverrides: {
        printer_model: 'Not a FlashForge',
      } as never,
    });
    const result = await convert3mf(fixture.file, output, profile, {
      printerId: 'ad5m',
      nozzle: '0.4',
      layout: 'center',
    });

    const contents = await readZip(output);
    const config = JSON.parse(
      contents.files.get('Metadata/project_settings.config')!.toString('utf8'),
    );
    expect(config.printer_model).toBe('Flashforge Adventurer 5M');
    expect(result.report.target.customGcode).toBeUndefined();
  });
});
