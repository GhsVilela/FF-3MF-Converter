import net from 'node:net';
import path from 'node:path';

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '127.0.0.1';

export interface DesktopArgs {
  port: number;
  host: string;
  dataDir?: string;
  showVersion: boolean;
  smokeTest: boolean;
  hidden: boolean;
  help: boolean;
}

export interface DesktopSettings {
  launchAtLogin: boolean;
  minimizeToTray: boolean;
  startHiddenAtLogin: boolean;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  launchAtLogin: false,
  minimizeToTray: false,
  startHiddenAtLogin: true,
};

export interface ServerEnvironmentOptions {
  port: number;
  host: string;
  dataDir: string;
  webDir: string;
  version: string;
}

export interface WaitForHealthOptions {
  fetchImpl?: typeof fetch;
  intervalMs?: number;
  requestTimeoutMs?: number;
  now?: () => number;
  isCancelled?: () => boolean;
}

export interface DesktopWindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

export const DEFAULT_DESKTOP_WINDOW = { width: 1400, height: 900 };

export function parseWindowState(raw: string | undefined): DesktopWindowState | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const width = parsed.width;
    const height = parsed.height;
    if (
      typeof width !== 'number' ||
      !Number.isInteger(width) ||
      width < 800 ||
      width > 10000 ||
      typeof height !== 'number' ||
      !Number.isInteger(height) ||
      height < 600 ||
      height > 10000
    ) {
      return undefined;
    }
    const x = typeof parsed.x === 'number' && Number.isInteger(parsed.x) ? parsed.x : undefined;
    const y = typeof parsed.y === 'number' && Number.isInteger(parsed.y) ? parsed.y : undefined;
    return {
      width,
      height,
      ...(x !== undefined && y !== undefined ? { x, y } : {}),
      maximized: parsed.maximized === true,
    };
  } catch {
    return undefined;
  }
}

export function serializeWindowState(state: DesktopWindowState): string {
  return `${JSON.stringify(state)}\n`;
}

export function isWindowStateVisible(
  state: DesktopWindowState,
  displays: Array<{ workArea: { x: number; y: number; width: number; height: number } }>,
): boolean {
  if (state.x === undefined || state.y === undefined) return false;
  return displays.some(({ workArea }) => {
    const overlapX =
      Math.min(state.x! + state.width, workArea.x + workArea.width) -
      Math.max(state.x!, workArea.x);
    const overlapY =
      Math.min(state.y! + state.height, workArea.y + workArea.height) -
      Math.max(state.y!, workArea.y);
    return overlapX >= 120 && overlapY >= 80;
  });
}

export function parseArgs(argv: readonly string[]): DesktopArgs {
  let port = DEFAULT_PORT;
  let host = DEFAULT_HOST;
  let dataDir: string | undefined;
  let showVersion = false;
  let smokeTest = false;
  let hidden = false;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (!raw || !raw.startsWith('-')) continue;
    const separator = raw.indexOf('=');
    const flag = separator >= 0 ? raw.slice(0, separator) : raw;
    const inlineValue = separator >= 0 ? raw.slice(separator + 1) : undefined;
    const takeValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      const next = argv[index + 1];
      if (next === undefined) throw new Error(`Missing value for ${flag}`);
      index += 1;
      return next;
    };

    switch (flag) {
      case '--port': {
        const value = takeValue();
        const parsed = Number.parseInt(value, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
          throw new Error(`Invalid port: ${value}`);
        }
        port = parsed;
        break;
      }
      case '--host': {
        const value = takeValue();
        if (!value) throw new Error('Invalid host');
        host = value;
        break;
      }
      case '--data-dir': {
        const value = takeValue();
        if (!value) throw new Error('Missing value for --data-dir');
        dataDir = path.resolve(value);
        break;
      }
      case '--version':
        showVersion = true;
        break;
      case '--smoke-test':
        smokeTest = true;
        break;
      case '--hidden':
        hidden = true;
        break;
      case '--help':
      case '-h':
        help = true;
        break;
      default:
        // Electron and Chromium may receive their own switches. Ignore unknown flags.
        break;
    }
  }

  return {
    port,
    host,
    ...(dataDir ? { dataDir } : {}),
    showVersion,
    smokeTest,
    hidden,
    help,
  };
}

export function normalizeDesktopSettings(input: unknown): DesktopSettings {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  return {
    launchAtLogin:
      typeof value.launchAtLogin === 'boolean'
        ? value.launchAtLogin
        : DEFAULT_DESKTOP_SETTINGS.launchAtLogin,
    minimizeToTray:
      typeof value.minimizeToTray === 'boolean'
        ? value.minimizeToTray
        : DEFAULT_DESKTOP_SETTINGS.minimizeToTray,
    startHiddenAtLogin:
      typeof value.startHiddenAtLogin === 'boolean'
        ? value.startHiddenAtLogin
        : DEFAULT_DESKTOP_SETTINGS.startHiddenAtLogin,
  };
}

export function parseDesktopSettings(raw: string | undefined): DesktopSettings {
  if (!raw) return { ...DEFAULT_DESKTOP_SETTINGS };
  try {
    return normalizeDesktopSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DESKTOP_SETTINGS };
  }
}

export function serializeDesktopSettings(settings: DesktopSettings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

export function autostartFilePath(env: NodeJS.ProcessEnv, homeDir: string): string {
  const configHome = env.XDG_CONFIG_HOME || path.posix.join(homeDir, '.config');
  return path.posix.join(configHome, 'autostart', 'ff3mf-converter.desktop');
}

export function quoteDesktopExecArg(value: string): string {
  return `"${value.replace(/(["`$\\])/g, '\\$1')}"`;
}

export function buildAutostartDesktopEntry(execPath: string, args: readonly string[] = []): string {
  const exec = [quoteDesktopExecArg(execPath), ...args.map(quoteDesktopExecArg)].join(' ');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=FF-3MF Converter',
    'Comment=Local 3MF to FlashForge project converter',
    `Exec=${exec}`,
    'Terminal=false',
    'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

export function defaultDataDir(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  homeDir: string,
  executableDir: string,
): string {
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || env.APPDATA;
    if (base) return pathImpl.join(base, 'FF-3MF', 'data');
  } else if (platform === 'darwin') {
    if (homeDir) return pathImpl.join(homeDir, 'Library', 'Application Support', 'ff3mf');
  } else {
    if (env.XDG_DATA_HOME) return pathImpl.join(env.XDG_DATA_HOME, 'ff3mf');
    if (homeDir) return pathImpl.join(homeDir, '.local', 'share', 'ff3mf');
  }
  return pathImpl.join(executableDir, 'data');
}

export function formatBaseUrl(host: string, port: number): string {
  const normalized = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const urlHost = normalized.includes(':') ? `[${normalized}]` : normalized;
  return `http://${urlHost}:${port}`;
}

export function desktopLogPath(dataDir: string): string {
  return path.join(dataDir, 'logs', 'desktop.log');
}

export function serverEnvironment(
  baseEnv: NodeJS.ProcessEnv,
  options: ServerEnvironmentOptions,
): NodeJS.ProcessEnv {
  return {
    ...baseEnv,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    PORT: String(options.port),
    HOST: options.host,
    DATA_DIR: options.dataDir,
    WEB_DIR: options.webDir,
    APP_VERSION: options.version,
  };
}

export function sanitizeDownloadFilename(filename: string): string {
  const basename = filename.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = [...basename]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'download';
  return cleaned;
}

export function isSameOriginUrl(targetUrl: string, origin: string): boolean {
  try {
    return new URL(targetUrl).origin === origin;
  } catch {
    return false;
  }
}

export function isExternalWebUrl(targetUrl: string): boolean {
  try {
    const protocol = new URL(targetUrl).protocol;
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}

function isPortAvailable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ host, port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function choosePort(host: string, preferred: number, attempts = 100): Promise<number> {
  const checkHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const last = Math.min(preferred + attempts - 1, 65535);
  for (let port = preferred; port <= last; port += 1) {
    if (await isPortAvailable(checkHost, port)) return port;
  }
  throw new Error(`No free HTTP port found starting at ${preferred}`);
}

export async function waitForHealth(
  baseUrl: string,
  timeoutMs: number,
  options: WaitForHealthOptions = {},
): Promise<boolean> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const intervalMs = options.intervalMs ?? 300;
  const requestTimeoutMs = options.requestTimeoutMs ?? 800;
  const now = options.now ?? Date.now;
  const deadline = now() + timeoutMs;

  while (now() <= deadline) {
    if (options.isCancelled?.()) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}/api/health`, { signal: controller.signal });
      if (response.ok) return true;
    } catch {
      // The server is still starting.
    } finally {
      clearTimeout(timer);
    }
    if (options.isCancelled?.()) return false;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}
