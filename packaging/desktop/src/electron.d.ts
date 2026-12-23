declare module 'electron' {
  export interface Event {
    preventDefault(): void;
  }

  export interface SaveDialogOptions {
    title?: string;
    defaultPath?: string;
    buttonLabel?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
    properties?: string[];
  }

  export interface MessageBoxOptions {
    type?: 'none' | 'info' | 'error' | 'question' | 'warning';
    title?: string;
    message: string;
    detail?: string;
    buttons?: string[];
    defaultId?: number;
    cancelId?: number;
  }

  export interface DownloadItem extends NodeJS.EventEmitter {
    getFilename(): string;
    setSaveDialogOptions(options: SaveDialogOptions): void;
    cancel(): void;
    getSavePath(): string;
    on(event: 'done', listener: (event: Event, state: string) => void): this;
  }

  export interface Session extends NodeJS.EventEmitter {
    on(
      event: 'will-download',
      listener: (event: Event, item: DownloadItem, webContents: WebContents) => void,
    ): this;
    setPermissionRequestHandler(
      handler:
        | ((
            webContents: WebContents,
            permission: string,
            callback: (granted: boolean) => void,
            details: unknown,
          ) => void)
        | null,
    ): void;
    setPermissionCheckHandler(
      handler:
        | ((
            webContents: WebContents | null,
            permission: string,
            requestingOrigin: string,
            details: unknown,
          ) => boolean)
        | null,
    ): void;
  }

  export interface WebContents extends NodeJS.EventEmitter {
    session: Session;
    setWindowOpenHandler(handler: (details: { url: string }) => { action: 'allow' | 'deny' }): void;
    on(event: 'will-navigate', listener: (event: Event, url: string) => void): this;
    on(event: 'did-finish-load', listener: () => void): this;
    on(
      event: 'did-fail-load',
      listener: (
        event: Event,
        errorCode: number,
        errorDescription: string,
        validatedURL: string,
        isMainFrame: boolean,
      ) => void,
    ): this;
    loadURL(url: string): Promise<void>;
    executeJavaScript(code: string): Promise<unknown>;
    send(channel: string, ...args: unknown[]): void;
    isDestroyed(): boolean;
  }

  export interface TitleBarOverlayOptions {
    color?: string;
    symbolColor?: string;
    height?: number;
  }

  export interface BrowserWindowOptions {
    width?: number;
    height?: number;
    x?: number;
    y?: number;
    minWidth?: number;
    minHeight?: number;
    show?: boolean;
    title?: string;
    backgroundColor?: string;
    icon?: string;
    titleBarStyle?: 'default' | 'hidden' | 'hiddenInset' | 'customButtonsOnHover';
    titleBarOverlay?: boolean | TitleBarOverlayOptions;
    trafficLightPosition?: { x: number; y: number };
    autoHideMenuBar?: boolean;
    webPreferences?: {
      preload?: string;
      additionalArguments?: string[];
      contextIsolation?: boolean;
      nodeIntegration?: boolean;
      sandbox?: boolean;
      spellcheck?: boolean;
    };
  }

  export interface NativeImage {
    resize(options: { width?: number; height?: number }): NativeImage;
    setTemplateImage(flag: boolean): void;
  }

  export interface Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  export class BrowserWindow extends NodeJS.EventEmitter {
    constructor(options?: BrowserWindowOptions);
    static getAllWindows(): BrowserWindow[];
    webContents: WebContents;
    loadURL(url: string): Promise<void>;
    isDestroyed(): boolean;
    isMinimized(): boolean;
    isMaximized(): boolean;
    restore(): void;
    maximize(): void;
    focus(): void;
    show(): void;
    hide(): void;
    isVisible(): boolean;
    getNormalBounds(): Rectangle;
    setBackgroundColor(color: string): void;
    setTitleBarOverlay(options: TitleBarOverlayOptions): void;
    on(event: 'closed', listener: () => void): this;
    on(event: 'close', listener: (event: Event) => void): this;
    on(event: 'minimize', listener: (event: Event) => void): this;
    on(event: 'query-session-end', listener: (event: Event) => void): this;
  }

  export interface ElectronApp {
    readonly isPackaged: boolean;
    getVersion(): string;
    getAppPath(): string;
    getName(): string;
    setName(name: string): void;
    setPath(name: string, path: string): void;
    getPath(name: string): string;
    setAppUserModelId(id: string): void;
    requestSingleInstanceLock(): boolean;
    setLoginItemSettings(settings: { openAtLogin: boolean; path?: string; args?: string[] }): void;
    getLoginItemSettings(options?: { path?: string; args?: string[] }): {
      openAtLogin?: boolean;
      wasOpenedAtLogin?: boolean;
    };
    whenReady(): Promise<void>;
    quit(): void;
    exit(code?: number): void;
    on(
      event: 'second-instance',
      listener: (event: Event, argv: string[], cwd: string) => void,
    ): void;
    on(event: 'window-all-closed', listener: () => void): void;
    on(event: 'activate', listener: () => void): void;
    on(event: 'before-quit', listener: (event: Event) => void): void;
    on(event: 'will-quit', listener: (event: Event) => void): void;
  }

  export const app: ElectronApp;

  export const dialog: {
    showErrorBox(title: string, content: string): void;
    showSaveDialog(options: SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }>;
    showMessageBox(options: MessageBoxOptions): Promise<{ response: number }>;
  };

  export const session: {
    defaultSession: Session;
  };

  export const shell: {
    openExternal(url: string): Promise<void>;
    openPath(path: string): Promise<string>;
  };

  export const screen: {
    getAllDisplays(): Array<{ workArea: Rectangle }>;
  };

  export const nativeTheme: {
    themeSource: 'system' | 'light' | 'dark';
  };

  export const Menu: {
    setApplicationMenu(menu: unknown): void;
    buildFromTemplate(template: unknown[]): unknown;
  };

  export interface IpcMain extends NodeJS.EventEmitter {
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
  }

  export const ipcMain: IpcMain;

  export interface IpcRenderer extends NodeJS.EventEmitter {
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    send(channel: string, ...args: unknown[]): void;
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  }

  export const ipcRenderer: IpcRenderer;

  export const contextBridge: {
    exposeInMainWorld(apiKey: string, api: unknown): void;
  };

  export const nativeImage: {
    createFromPath(path: string): NativeImage;
  };

  export class Tray extends NodeJS.EventEmitter {
    constructor(image: string | NativeImage);
    setToolTip(tooltip: string): void;
    setContextMenu(menu: unknown): void;
    on(event: 'click', listener: () => void): this;
    on(event: 'double-click', listener: () => void): this;
    destroy(): void;
  }
}
