import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import {
  autostartFilePath,
  buildAutostartDesktopEntry,
  choosePort,
  DEFAULT_DESKTOP_SETTINGS,
  DEFAULT_DESKTOP_WINDOW,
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
  type DesktopArgs,
  type DesktopSettings,
  type DesktopWindowState,
} from './paths.js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const smokeTimeoutMs = 30_000;

let mainWindow: BrowserWindow | null = null;
let serverChild: ChildProcess | null = null;
let serverExited = false;
let shuttingDown = false;
let smokeFinished = false;
let baseUrl = '';
let logStream: fs.WriteStream | null = null;
let resolvedDataDir = '';
let windowStateFile = '';
let settingsFile = '';
let currentTheme: 'light' | 'dark' = 'light';
let desktopSettings: DesktopSettings = { ...DEFAULT_DESKTOP_SETTINGS };
let tray: Tray | null = null;
let isQuitting = false;
let startHiddenOnLaunch = false;
let lastArgs: DesktopArgs | null = null;
let appVersion = 'dev';
let localApiUrl = '';

function readAppVersion(): string {
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')) as {
      version?: unknown;
    };
    if (typeof packageJson.version === 'string' && packageJson.version) {
      return packageJson.version;
    }
  } catch {
    // Fall back to Electron's version if the package manifest is unavailable.
  }
  return app.getVersion();
}

function writeLog(message: string, smokeTest = false): void {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  logStream?.write(line);
  if (smokeTest) process.stdout.write(line);
}

function usage(version: string): string {
  return [
    `FF-3MF Converter ${version}`,
    '',
    'Usage: FF-3MF [options]',
    '',
    'Options:',
    '  --port <port>       preferred HTTP port (default 8080)',
    '  --host <host>       HTTP bind address (default 127.0.0.1)',
    '  --data-dir <path>   data directory (defaults to the user data folder)',
    '  --smoke-test        verify startup and exit',
    '  --version           print the version and exit',
    '  --help              show this help',
    '',
  ].join('\n');
}

function openExternal(targetUrl: string, smokeTest: boolean): void {
  if (!isExternalWebUrl(targetUrl)) return;
  void shell.openExternal(targetUrl).catch((error: unknown) => {
    writeLog(`Could not open external URL ${targetUrl}: ${String(error)}`, smokeTest);
  });
}

function registerDownloadHandler(args: DesktopArgs, dataDir: string): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);

  session.defaultSession.on('will-download', (_event, item) => {
    let downloadsDir = dataDir;
    try {
      downloadsDir = app.getPath('downloads');
    } catch {
      // Use the data directory if Electron cannot resolve the Downloads folder.
    }
    const filename = sanitizeDownloadFilename(item.getFilename());
    item.setSaveDialogOptions({
      title: 'Save file',
      defaultPath: path.join(downloadsDir, filename),
    });
    item.on('done', (_doneEvent, state) => {
      writeLog(`Download ${filename}: ${state}`, args.smokeTest);
    });
  });
}

function stopServer(force = false): void {
  if (!serverChild) return;
  const child = serverChild;
  serverChild = null;
  if (child.exitCode === null && !child.killed) {
    child.kill(force ? 'SIGKILL' : 'SIGTERM');
  }
}

function shouldStartHiddenAtLogin(settings: DesktopSettings): boolean {
  return settings.minimizeToTray && settings.startHiddenAtLogin;
}

function loginItemArgs(settings: DesktopSettings): string[] {
  return shouldStartHiddenAtLogin(settings) ? ['--hidden'] : [];
}

function syncLoginItem(settings: DesktopSettings, removeWhenDisabled: boolean): void {
  const enabled = settings.launchAtLogin;
  if (!enabled && !removeWhenDisabled) return;
  try {
    if (process.platform === 'linux') {
      const autostartFile = autostartFilePath(process.env, os.homedir());
      if (enabled) {
        fs.mkdirSync(path.dirname(autostartFile), { recursive: true });
        fs.writeFileSync(
          autostartFile,
          buildAutostartDesktopEntry(process.execPath, loginItemArgs(settings)),
          { mode: 0o644 },
        );
      } else {
        fs.rmSync(autostartFile, { force: true });
      }
      return;
    }
    if (process.platform === 'win32') {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: loginItemArgs(settings),
      });
    } else {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch (error) {
    writeLog(`Could not update login item: ${String(error)}`);
  }
}

function broadcastSettings(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ff3mf:settings-changed', desktopSettings);
  }
}

function updateDesktopSettings(nextSettings: DesktopSettings): DesktopSettings {
  const previous = desktopSettings;
  desktopSettings = normalizeDesktopSettings(nextSettings);
  try {
    fs.writeFileSync(settingsFile, serializeDesktopSettings(desktopSettings));
  } catch (error) {
    writeLog(`Could not save desktop settings: ${String(error)}`);
  }
  if (
    previous.launchAtLogin ||
    desktopSettings.launchAtLogin ||
    previous.startHiddenAtLogin !== desktopSettings.startHiddenAtLogin ||
    previous.minimizeToTray !== desktopSettings.minimizeToTray
  ) {
    syncLoginItem(desktopSettings, true);
  }
  if (desktopSettings.minimizeToTray) {
    ensureTray();
  } else {
    destroyTray();
  }
  broadcastSettings();
  return desktopSettings;
}

function loadDesktopSettings(): DesktopSettings {
  if (!settingsFile) return { ...DEFAULT_DESKTOP_SETTINGS };
  try {
    return parseDesktopSettings(fs.readFileSync(settingsFile, 'utf8'));
  } catch {
    return { ...DEFAULT_DESKTOP_SETTINGS };
  }
}

function showMainWindow(command?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (lastArgs && localApiUrl) {
      mainWindow = createWindow(lastArgs, localApiUrl, appVersion);
    }
  }
  const window = mainWindow;
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  if (command) sendCommand(command);
}

function updateTrayMenu(): void {
  if (!tray) return;
  const endpoint = localApiUrl.replace(/^https?:\/\//, '');
  const menu = Menu.buildFromTemplate([
    { label: 'Open FF-3MF Converter', click: () => showMainWindow() },
    { label: 'Converter', click: () => showMainWindow('converter') },
    { label: 'G-code Profiles', click: () => showMainWindow('profiles') },
    { label: 'Settings…', click: () => showMainWindow('settings') },
    { type: 'separator' },
    { label: endpoint ? `Local API: ${endpoint}` : 'Local API', enabled: false },
    { type: 'separator' },
    {
      label: 'Quit FF-3MF Converter',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function ensureTray(): boolean {
  if (tray) return true;
  try {
    const PNG = path.join(appRoot, 'desktop', 'icon.png');
    const ico = path.join(appRoot, 'desktop', 'icon.ico');
    let trayImage: string | ReturnType<typeof nativeImage.createFromPath>;
    if (process.platform === 'win32' && fs.existsSync(ico)) {
      trayImage = ico;
    } else {
      const source = nativeImage.createFromPath(PNG);
      const size = process.platform === 'darwin' ? 18 : 22;
      trayImage = source.resize({ width: size, height: size });
    }
    tray = new Tray(trayImage);
    const endpoint = localApiUrl.replace(/^https?:\/\//, '');
    tray.setToolTip(
      endpoint
        ? `FF-3MF Converter — local API ${endpoint}`
        : 'FF-3MF Converter — local desktop app',
    );
    updateTrayMenu();
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
    return true;
  } catch (error) {
    tray = null;
    writeLog(`Could not create tray icon: ${String(error)}`);
    return false;
  }
}

function destroyTray(): void {
  if (!tray) return;
  try {
    tray.destroy();
  } catch {
    // Ignore tray teardown errors during shutdown.
  }
  tray = null;
}

function finishSmoke(code: number, message: string): void {
  if (smokeFinished) return;
  smokeFinished = true;
  writeLog(`Smoke test ${code === 0 ? 'passed' : 'failed'}: ${message}`, true);
  shuttingDown = true;
  stopServer(true);
  destroyTray();
  app.exit(code);
}

function showFatal(args: DesktopArgs, message: string): void {
  writeLog(message, args.smokeTest);
  if (args.smokeTest) {
    process.stderr.write(`${message}\n`);
  } else {
    dialog.showErrorBox('FF-3MF Converter', message);
  }
}

function sendCommand(command: string): void {
  const windows =
    mainWindow && !mainWindow.isDestroyed() ? [mainWindow] : BrowserWindow.getAllWindows();
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('ff3mf:command', command);
  }
}

function showAbout(version: string): void {
  const versions = process.versions as Record<string, string | undefined>;
  void dialog.showMessageBox({
    type: 'info',
    title: 'About FF-3MF Converter',
    message: `FF-3MF Converter ${version}`,
    detail: [
      'Native desktop app for converting 3MF projects to FlashForge Flash Studio projects.',
      '',
      `Electron ${versions.electron ?? 'unknown'}`,
      `Chromium ${versions.chrome ?? 'unknown'}`,
      `Node.js ${versions.node ?? 'unknown'}`,
      '',
      `Data directory: ${resolvedDataDir}`,
    ].join('\n'),
    buttons: ['OK'],
    defaultId: 0,
  });
}

function applyTheme(theme: 'light' | 'dark'): void {
  currentTheme = theme;
  nativeTheme.themeSource = theme;
  const window = mainWindow;
  if (!window || window.isDestroyed()) return;
  window.setBackgroundColor(theme === 'dark' ? '#0a0f15' : '#eef2f4');
  if (process.platform !== 'darwin') {
    window.setTitleBarOverlay({
      color: theme === 'dark' ? '#101820' : '#ffffff',
      symbolColor: theme === 'dark' ? '#eef4f7' : '#09121a',
      height: 44,
    });
  }
}

function buildApplicationMenu(version: string, dataDir: string, args: DesktopArgs): void {
  const isMac = process.platform === 'darwin';
  const documentationUrl = 'https://github.com/GhsVilela/FF-3MF-Converter#readme';
  const issueUrl = 'https://github.com/GhsVilela/FF-3MF-Converter/issues';
  const template: Array<Record<string, unknown>> = [
    ...(isMac
      ? [
          {
            label: app.getName(),
            submenu: [
              { label: 'About FF-3MF Converter', click: () => showAbout(version) },
              { type: 'separator' },
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendCommand('settings'),
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Open 3MF Project…',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendCommand('open-file'),
        },
        {
          label: 'G-code Profiles',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => sendCommand('profiles'),
        },
        {
          label: 'Converter',
          accelerator: 'CmdOrCtrl+1',
          click: () => sendCommand('converter'),
        },
        ...(isMac
          ? []
          : [
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendCommand('settings'),
              },
              { type: 'separator' },
              { role: 'quit' },
            ]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Theme',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => sendCommand('toggle-theme'),
        },
        {
          label: 'Toggle Language',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => sendCommand('toggle-language'),
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Documentation',
          click: () => openExternal(documentationUrl, args.smokeTest),
        },
        {
          label: 'Report an Issue',
          click: () => openExternal(issueUrl, args.smokeTest),
        },
        { type: 'separator' },
        {
          label: 'Open Data Folder',
          click: () => {
            void shell.openPath(dataDir).catch((error: unknown) => {
              writeLog(`Could not open data folder: ${String(error)}`, args.smokeTest);
            });
          },
        },
        {
          label: 'Open Log File',
          click: () => {
            void shell.openPath(desktopLogPath(dataDir)).catch((error: unknown) => {
              writeLog(`Could not open log file: ${String(error)}`, args.smokeTest);
            });
          },
        },
        ...(isMac
          ? []
          : [
              { type: 'separator' },
              { label: 'About FF-3MF Converter', click: () => showAbout(version) },
            ]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function loadWindowState(): DesktopWindowState | undefined {
  if (!windowStateFile) return undefined;
  try {
    return parseWindowState(fs.readFileSync(windowStateFile, 'utf8'));
  } catch {
    return undefined;
  }
}

function saveWindowState(window: BrowserWindow): void {
  if (!windowStateFile) return;
  try {
    const bounds = window.getNormalBounds();
    const state: DesktopWindowState = {
      width: Math.max(800, Math.round(bounds.width)),
      height: Math.max(600, Math.round(bounds.height)),
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      maximized: window.isMaximized(),
    };
    fs.writeFileSync(windowStateFile, serializeWindowState(state));
  } catch {
    // Ignore persistence failures; they should not prevent closing the app.
  }
}

function createWindow(args: DesktopArgs, url: string, version: string): BrowserWindow {
  const origin = new URL(url).origin;
  const iconPath = path.join(appRoot, 'desktop', 'icon.png');
  const isMac = process.platform === 'darwin';
  const savedState = loadWindowState();
  const displays = screen.getAllDisplays().map((display) => ({ workArea: display.workArea }));
  const visibleState =
    savedState && isWindowStateVisible(savedState, displays) ? savedState : undefined;
  const desktopConfig = encodeURIComponent(
    JSON.stringify({
      platform: process.platform,
      version,
      apiUrl: url,
    }),
  );
  const hideOnLaunch = startHiddenOnLaunch;
  startHiddenOnLaunch = false;

  const window = new BrowserWindow({
    width: savedState?.width ?? DEFAULT_DESKTOP_WINDOW.width,
    height: savedState?.height ?? DEFAULT_DESKTOP_WINDOW.height,
    ...(visibleState?.x !== undefined && visibleState?.y !== undefined
      ? { x: visibleState.x, y: visibleState.y }
      : {}),
    minWidth: 1024,
    minHeight: 700,
    show: !args.smokeTest && !hideOnLaunch,
    title: `FF-3MF Converter ${version}`,
    backgroundColor: '#eef2f4',
    autoHideMenuBar: !isMac,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    ...(isMac
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 15 } }
      : {
          titleBarStyle: 'hidden',
          titleBarOverlay: { color: '#ffffff', symbolColor: '#09121a', height: 44 },
        }),
    webPreferences: {
      preload: path.join(appRoot, 'desktop', 'preload.cjs'),
      additionalArguments: [`--ff3mf-desktop-config=${desktopConfig}`],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  if (savedState?.maximized && !args.smokeTest && !hideOnLaunch) window.maximize();
  applyTheme(currentTheme);
  window.on('close', (event) => {
    saveWindowState(window);
    if (!isQuitting && desktopSettings.minimizeToTray) {
      event.preventDefault();
      window.hide();
      ensureTray();
    }
  });
  window.on('query-session-end', () => {
    isQuitting = true;
  });

  window.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (!isSameOriginUrl(targetUrl, origin)) {
      openExternal(targetUrl, args.smokeTest);
    }
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (isSameOriginUrl(targetUrl, origin)) return;
    event.preventDefault();
    openExternal(targetUrl, args.smokeTest);
  });

  window.webContents.on(
    'did-fail-load',
    (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      event.preventDefault();
      const message = `Could not load the FF-3MF UI (${errorCode} ${errorDescription}): ${validatedURL}`;
      if (args.smokeTest) {
        finishSmoke(1, message);
      } else {
        showFatal(args, message);
        shuttingDown = true;
        app.quit();
      }
    },
  );

  let smokeTimer: NodeJS.Timeout | undefined;
  if (args.smokeTest) {
    smokeTimer = setTimeout(() => finishSmoke(1, 'timed out waiting for the UI'), smokeTimeoutMs);
    window.webContents.on('did-finish-load', () => {
      const checkRendered = `new Promise((resolve, reject) => {
        const started = Date.now();
        const check = () => {
          const root = document.getElementById('root');
          if (window.ff3mfDesktop && window.ff3mfDesktop.isDesktop && root && root.childElementCount > 0) {
            resolve(document.title);
            return;
          }
          if (Date.now() - started > 10000) {
            reject(new Error('UI or desktop bridge did not load'));
            return;
          }
          setTimeout(check, 100);
        };
        check();
      })`;
      void window.webContents
        .executeJavaScript(checkRendered)
        .then((title) => {
          if (smokeTimer) clearTimeout(smokeTimer);
          finishSmoke(0, `loaded "${String(title)}" from ${url}`);
        })
        .catch((error: unknown) => {
          if (smokeTimer) clearTimeout(smokeTimer);
          finishSmoke(1, `UI check failed: ${String(error)}`);
        });
    });
  }

  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  void window.loadURL(url).catch((error: unknown) => {
    if (args.smokeTest) {
      finishSmoke(1, `loadURL failed: ${String(error)}`);
    } else if (!shuttingDown) {
      showFatal(args, `Could not open the FF-3MF window: ${String(error)}`);
      shuttingDown = true;
      app.quit();
    }
  });

  return window;
}

async function startServer(args: DesktopArgs, dataDir: string, version: string): Promise<string> {
  const serverPath = path.join(appRoot, 'apps', 'api', 'dist', 'server.js');
  const webDir = path.join(appRoot, 'apps', 'web', 'dist');
  if (!fs.existsSync(serverPath)) {
    throw new Error(`The application files are missing at ${serverPath}`);
  }
  if (!fs.existsSync(path.join(webDir, 'index.html'))) {
    throw new Error(`The web UI build is missing at ${webDir}`);
  }

  const port = await choosePort(args.host, args.port);
  const url = formatBaseUrl(args.host, port);
  serverExited = false;

  const child = spawn(process.execPath, [serverPath], {
    cwd: appRoot,
    env: serverEnvironment(process.env, {
      port,
      host: args.host,
      dataDir,
      webDir,
      version,
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  serverChild = child;

  const forward = (chunk: Buffer) => {
    logStream?.write(chunk);
    if (args.smokeTest) process.stdout.write(chunk);
  };
  child.stdout?.on('data', forward);
  child.stderr?.on('data', forward);
  child.on('error', (error) => {
    serverExited = true;
    writeLog(`API server process error: ${String(error)}`, args.smokeTest);
  });
  child.on('exit', (code, signal) => {
    serverExited = true;
    writeLog(
      `API server exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
      args.smokeTest,
    );
    if (!shuttingDown) {
      const message = `The FF-3MF API server stopped unexpectedly. See ${desktopLogPath(dataDir)}.`;
      if (args.smokeTest) {
        finishSmoke(1, message);
      } else {
        showFatal(args, message);
        shuttingDown = true;
        app.quit();
      }
    }
  });

  const healthy = await waitForHealth(url, 25_000, { isCancelled: () => serverExited });
  if (!healthy) {
    throw new Error(`The local API did not become ready at ${url}`);
  }
  localApiUrl = url;
  updateTrayMenu();
  writeLog(`API ready at ${url}`, args.smokeTest);
  return url;
}

async function main(): Promise<void> {
  let args: DesktopArgs;
  const version = readAppVersion();
  try {
    args = parseArgs(process.argv.slice(1));
  } catch (error) {
    process.stderr.write(`FF-3MF: ${String(error)}\n`);
    app.exit(2);
    return;
  }

  if (args.help) {
    process.stdout.write(usage(version));
    app.exit(0);
    return;
  }
  if (args.showVersion) {
    process.stdout.write(`FF-3MF Converter ${version}\n`);
    app.exit(0);
    return;
  }
  lastArgs = args;
  appVersion = version;

  const executableDir = path.dirname(process.execPath);
  resolvedDataDir =
    args.dataDir ?? defaultDataDir(process.platform, process.env, os.homedir(), executableDir);
  fs.mkdirSync(resolvedDataDir, { recursive: true });
  const logPath = desktopLogPath(resolvedDataDir);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  logStream = fs.createWriteStream(logPath, { flags: 'a' });

  const userDataDir = path.join(resolvedDataDir, 'desktop');
  fs.mkdirSync(userDataDir, { recursive: true });
  windowStateFile = path.join(userDataDir, 'window-state.json');
  settingsFile = path.join(userDataDir, 'desktop-settings.json');
  desktopSettings = loadDesktopSettings();
  app.setName('FF-3MF Converter');
  app.setPath('userData', userDataDir);

  if (!app.requestSingleInstanceLock()) {
    writeLog('Another FF-3MF desktop instance is already running', args.smokeTest);
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    showMainWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !desktopSettings.minimizeToTray) app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    shuttingDown = true;
    stopServer();
    destroyTray();
  });

  app.on('will-quit', () => {
    stopServer();
    destroyTray();
    logStream?.end();
  });

  process.on('exit', () => {
    stopServer();
  });

  await app.whenReady();
  app.setAppUserModelId('com.ff3mf.converter');
  nativeTheme.themeSource = 'light';
  const openedAtLogin =
    process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin === true;
  startHiddenOnLaunch =
    desktopSettings.minimizeToTray &&
    (args.hidden || (openedAtLogin && desktopSettings.startHiddenAtLogin));
  if (desktopSettings.launchAtLogin) syncLoginItem(desktopSettings, false);

  ipcMain.on('ff3mf:theme', (_event, value) => {
    applyTheme(value === 'dark' ? 'dark' : 'light');
  });
  ipcMain.handle('ff3mf:settings:get', () => desktopSettings);
  ipcMain.handle('ff3mf:settings:set', (_event, patch) => {
    if (!patch || typeof patch !== 'object') return desktopSettings;
    const next = normalizeDesktopSettings({
      ...desktopSettings,
      ...(patch as Record<string, unknown>),
    });
    return updateDesktopSettings(next);
  });
  buildApplicationMenu(version, resolvedDataDir, args);
  writeLog(`Starting FF-3MF Converter ${version} (data: ${resolvedDataDir})`, args.smokeTest);

  registerDownloadHandler(args, resolvedDataDir);

  try {
    baseUrl = await startServer(args, resolvedDataDir, version);
    localApiUrl = baseUrl;
    mainWindow = createWindow(args, baseUrl, version);
    if (desktopSettings.minimizeToTray) {
      const trayReady = ensureTray();
      if (!trayReady && mainWindow && !mainWindow.isVisible() && !args.smokeTest) {
        mainWindow.show();
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showFatal(args, `${message}. See ${logPath}.`);
    shuttingDown = true;
    stopServer();
    app.exit(1);
    return;
  }

  app.on('activate', () => {
    showMainWindow();
  });
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`FF-3MF: ${message}\n`);
  stopServer();
  app.exit(1);
});
