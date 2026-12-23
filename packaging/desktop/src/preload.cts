import { contextBridge, ipcRenderer } from 'electron';

interface DesktopConfig {
  platform: string;
  version: string;
  apiUrl: string;
}

interface DesktopSettings {
  launchAtLogin: boolean;
  minimizeToTray: boolean;
  startHiddenAtLogin: boolean;
}

const configPrefix = '--ff3mf-desktop-config=';
const configArg = process.argv.find((arg) => arg.startsWith(configPrefix));
let config: DesktopConfig = {
  platform: process.platform,
  version: 'dev',
  apiUrl: '',
};
if (configArg) {
  try {
    const parsed = JSON.parse(
      decodeURIComponent(configArg.slice(configPrefix.length)),
    ) as Partial<DesktopConfig>;
    config = {
      platform: typeof parsed.platform === 'string' ? parsed.platform : process.platform,
      version: typeof parsed.version === 'string' ? parsed.version : 'dev',
      apiUrl: typeof parsed.apiUrl === 'string' ? parsed.apiUrl : '',
    };
  } catch {
    // Keep the defaults if the configuration argument is malformed.
  }
}

contextBridge.exposeInMainWorld('ff3mfDesktop', {
  isDesktop: true,
  platform: config.platform,
  version: config.version,
  apiUrl: config.apiUrl,
  onCommand(callback: (command: string) => void): void {
    ipcRenderer.on('ff3mf:command', (_event, command) => {
      if (typeof command === 'string') callback(command);
    });
  },
  onSettingsChanged(callback: (settings: DesktopSettings) => void): void {
    ipcRenderer.on('ff3mf:settings-changed', (_event, settings) => {
      if (settings && typeof settings === 'object') callback(settings as DesktopSettings);
    });
  },
  getSettings(): Promise<DesktopSettings> {
    return ipcRenderer.invoke('ff3mf:settings:get') as Promise<DesktopSettings>;
  },
  updateSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings> {
    return ipcRenderer.invoke('ff3mf:settings:set', patch) as Promise<DesktopSettings>;
  },
  setTheme(theme: 'light' | 'dark'): void {
    ipcRenderer.send('ff3mf:theme', theme === 'dark' ? 'dark' : 'light');
  },
});
