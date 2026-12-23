import net from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  autostartFilePath,
  buildAutostartDesktopEntry,
  choosePort,
  defaultDataDir,
  desktopLogPath,
  formatBaseUrl,
  isExternalWebUrl,
  isSameOriginUrl,
  isWindowStateVisible,
  normalizeDesktopSettings,
  parseArgs,
  parseDesktopSettings,
  parseWindowState,
  sanitizeDownloadFilename,
  serializeDesktopSettings,
  serializeWindowState,
  serverEnvironment,
  waitForHealth,
} from '../src/paths.js';

describe('desktop argument parsing', () => {
  it('uses defaults and ignores Electron switches', () => {
    expect(parseArgs(['--inspect=9229', '--enable-logging'])).toEqual({
      port: 8080,
      host: '127.0.0.1',
      showVersion: false,
      smokeTest: false,
      hidden: false,
      help: false,
    });
  });

  it('parses space and equals forms', () => {
    expect(
      parseArgs([
        '--port',
        '9100',
        '--host=0.0.0.0',
        '--data-dir',
        './tmp/data',
        '--version',
        '--smoke-test',
        '--hidden',
      ]),
    ).toEqual({
      port: 9100,
      host: '0.0.0.0',
      dataDir: expect.stringMatching(/tmp[/\\]data$/),
      showVersion: true,
      smokeTest: true,
      hidden: true,
      help: false,
    });
  });

  it('rejects invalid ports and missing values', () => {
    expect(() => parseArgs(['--port', '0'])).toThrow(/Invalid port/);
    expect(() => parseArgs(['--port', '70000'])).toThrow(/Invalid port/);
    expect(() => parseArgs(['--port'])).toThrow(/Missing value/);
  });
});

describe('desktop paths and URLs', () => {
  it('resolves platform-specific data directories', () => {
    expect(
      defaultDataDir('win32', { LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local' }, '', '/app'),
    ).toBe('C:\\Users\\test\\AppData\\Local\\FF-3MF\\data');
    expect(defaultDataDir('darwin', {}, '/Users/test', '/app')).toBe(
      '/Users/test/Library/Application Support/ff3mf',
    );
    expect(defaultDataDir('linux', { XDG_DATA_HOME: '/tmp/xdg' }, '/home/test', '/app')).toBe(
      '/tmp/xdg/ff3mf',
    );
    expect(defaultDataDir('linux', {}, '/home/test', '/app')).toBe('/home/test/.local/share/ff3mf');
    expect(defaultDataDir('linux', {}, '', '/app')).toBe('/app/data');
  });

  it('formats loopback and IPv6 URLs', () => {
    expect(formatBaseUrl('0.0.0.0', 8080)).toBe('http://127.0.0.1:8080');
    expect(formatBaseUrl('::', 8080)).toBe('http://127.0.0.1:8080');
    expect(formatBaseUrl('127.0.0.1', 9000)).toBe('http://127.0.0.1:9000');
    expect(formatBaseUrl('::1', 9000)).toBe('http://[::1]:9000');
  });

  it('builds the server environment and log path', () => {
    const env = serverEnvironment(
      { PATH: '/bin', ELECTRON_RUN_AS_NODE: '0', AUTH_TOKEN: 'test' },
      {
        port: 8123,
        host: '127.0.0.1',
        dataDir: '/tmp/data',
        webDir: '/app/web',
        version: '1.2.3',
      },
    );
    expect(env).toMatchObject({
      PATH: '/bin',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: '8123',
      HOST: '127.0.0.1',
      DATA_DIR: '/tmp/data',
      WEB_DIR: '/app/web',
      APP_VERSION: '1.2.3',
      AUTH_TOKEN: 'test',
    });
    expect(desktopLogPath('/tmp/data')).toBe('/tmp/data/logs/desktop.log');
  });

  it('sanitizes download names and validates URLs', () => {
    expect(sanitizeDownloadFilename('../../report.json')).toBe('report.json');
    expect(sanitizeDownloadFilename('C:\\temp\\converted.3mf')).toBe('converted.3mf');
    expect(sanitizeDownloadFilename('bad\u0000name')).toBe('badname');
    expect(sanitizeDownloadFilename('..')).toBe('download');
    expect(isSameOriginUrl('http://127.0.0.1:8080/api/health', 'http://127.0.0.1:8080')).toBe(true);
    expect(isSameOriginUrl('http://127.0.0.1:8081/', 'http://127.0.0.1:8080')).toBe(false);
    expect(isExternalWebUrl('https://github.com/GhsVilela/FF-3MF-Converter')).toBe(true);
    expect(isExternalWebUrl('file:///etc/passwd')).toBe(false);
  });

  it('parses, serializes and validates saved window state', () => {
    const state = {
      width: 1400,
      height: 900,
      x: 80,
      y: 40,
      maximized: false,
    };
    expect(parseWindowState(serializeWindowState(state))).toEqual(state);
    expect(parseWindowState('{"width":200,"height":200}')).toBeUndefined();
    expect(parseWindowState('not-json')).toBeUndefined();
    expect(parseWindowState(undefined)).toBeUndefined();

    const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
    expect(isWindowStateVisible(state, displays)).toBe(true);
    expect(isWindowStateVisible({ ...state, x: 5000, y: 5000 }, displays)).toBe(false);
    expect(isWindowStateVisible({ width: 1400, height: 900, maximized: true }, displays)).toBe(
      false,
    );
  });

  it('normalizes and serializes desktop settings', () => {
    expect(normalizeDesktopSettings(undefined)).toEqual({
      launchAtLogin: false,
      minimizeToTray: false,
      startHiddenAtLogin: true,
    });
    expect(normalizeDesktopSettings({ launchAtLogin: true, minimizeToTray: 'yes' })).toEqual({
      launchAtLogin: true,
      minimizeToTray: false,
      startHiddenAtLogin: true,
    });
    const settings = {
      launchAtLogin: true,
      minimizeToTray: true,
      startHiddenAtLogin: false,
    };
    expect(parseDesktopSettings(serializeDesktopSettings(settings))).toEqual(settings);
    expect(parseDesktopSettings('not-json')).toEqual({
      launchAtLogin: false,
      minimizeToTray: false,
      startHiddenAtLogin: true,
    });
    expect(parseDesktopSettings(undefined)).toEqual({
      launchAtLogin: false,
      minimizeToTray: false,
      startHiddenAtLogin: true,
    });
  });

  it('builds the Linux autostart entry', () => {
    expect(autostartFilePath({}, '/home/test')).toBe(
      '/home/test/.config/autostart/ff3mf-converter.desktop',
    );
    expect(autostartFilePath({ XDG_CONFIG_HOME: '/tmp/config' }, '/home/test')).toBe(
      '/tmp/config/autostart/ff3mf-converter.desktop',
    );
    const entry = buildAutostartDesktopEntry('/opt/FF 3MF/FF-3MF', ['--hidden']);
    expect(entry).toContain('Exec="/opt/FF 3MF/FF-3MF" "--hidden"');
    expect(entry).toContain('Terminal=false');
    expect(entry).toContain('X-GNOME-Autostart-enabled=true');
    expect(buildAutostartDesktopEntry('/tmp/a"b')).toContain('Exec="/tmp/a\\"b"');
  });
});

describe('desktop port and health helpers', () => {
  it('skips a port that is already in use', async () => {
    const occupied = net.createServer();
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', resolve));
    const address = occupied.address();
    expect(address && typeof address === 'object').toBe(true);
    const port = address && typeof address === 'object' ? address.port : 0;
    try {
      const selected = await choosePort('127.0.0.1', port, 5);
      expect(selected).toBeGreaterThan(port);
    } finally {
      await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }
  });

  it('polls health until the server responds', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return { ok: calls >= 2 } as Response;
    }) as typeof fetch;
    await expect(
      waitForHealth('http://127.0.0.1:8080', 1000, {
        fetchImpl,
        intervalMs: 1,
        requestTimeoutMs: 50,
      }),
    ).resolves.toBe(true);
    expect(calls).toBe(2);
  });

  it('stops polling when cancelled or timed out', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    await expect(
      waitForHealth('http://127.0.0.1:8080', 50, {
        fetchImpl,
        intervalMs: 1,
        requestTimeoutMs: 10,
        isCancelled: () => true,
      }),
    ).resolves.toBe(false);
    await expect(
      waitForHealth('http://127.0.0.1:8080', 0, {
        fetchImpl,
        intervalMs: 1,
        requestTimeoutMs: 10,
      }),
    ).resolves.toBe(false);
  });
});
