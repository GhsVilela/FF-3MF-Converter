export type DesktopCommand =
  'open-file' | 'converter' | 'profiles' | 'settings' | 'toggle-theme' | 'toggle-language';

export interface DesktopSettings {
  launchAtLogin: boolean;
  minimizeToTray: boolean;
  startHiddenAtLogin: boolean;
}

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  readonly version: string;
  readonly apiUrl: string;
  onCommand(callback: (command: string) => void): void;
  onSettingsChanged(callback: (settings: DesktopSettings) => void): void;
  getSettings(): Promise<DesktopSettings>;
  updateSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  setTheme(theme: 'light' | 'dark'): void;
}

declare global {
  interface Window {
    ff3mfDesktop?: DesktopBridge;
  }
}

let cachedBridge: DesktopBridge | undefined;

export function getDesktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  if (!cachedBridge) cachedBridge = window.ff3mfDesktop;
  return cachedBridge;
}

export function initializeDesktopDocument(): DesktopBridge | undefined {
  const bridge = getDesktopBridge();
  if (!bridge) return undefined;
  document.documentElement.classList.add('desktop-app');
  document.documentElement.dataset.platform = bridge.platform;
  return bridge;
}
