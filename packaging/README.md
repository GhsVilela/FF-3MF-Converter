# Packaging and launchers

The portable builds produce two options for Windows, Linux and macOS:

- **Web / browser launcher:** the Go launcher under `packaging/launcher/` starts
  the bundled Node.js runtime, serves the web app locally and opens the browser.
- **Native desktop app:** the Electron shell under `packaging/desktop/` opens a
  native application window with no terminal and no browser. It starts the same
  Fastify API in the background and reuses the same web UI and data directory.

Both variants ship the application, profiles and license notices in
`build/artifacts/`. The web archives keep their existing names; native archives
add `-native`, for example `FF-3MF-Converter-<version>-win-x64-native.zip`.

## Native desktop app

`packaging/desktop` is a small Electron main process written in TypeScript. It:

- selects a free loopback port starting at `8080` on `127.0.0.1`;
- spawns `apps/api/dist/server.js` with Electron's bundled Node runtime using
  `ELECTRON_RUN_AS_NODE=1`;
- waits for `/api/health`, then loads the local UI in a `BrowserWindow` with a
  custom title bar, native window controls (`titleBarOverlay` on Windows/Linux,
  inset traffic lights on macOS), a desktop sidebar/status bar, native menus,
  and persisted window bounds;
- exposes a minimal `preload.cjs` bridge for desktop metadata, menu commands,
  title-bar/theme overlay color and desktop settings;
- provides a Settings page for starting with the computer and closing to a
  system tray icon while the local API keeps running for the OrcaSlicer plugin.
  Minimizing continues to use the normal taskbar/dock; only closing hides to the
  tray. Tray mode adds a menu to reopen the converter, profiles or settings,
  shows the local API address and offers a real Quit action. On Linux the
  startup entry is a freedesktop autostart `.desktop` file; Windows and macOS use
  Electron's login-item API. When both startup and tray mode are enabled, the
  login entry passes `--hidden` on Linux/Windows (and uses macOS
  `wasOpenedAtLogin`) so the app can start hidden in the tray;
- persists desktop settings in `desktop/desktop-settings.json` under the data
  directory;
- uses the same default data directory as the web launcher;
- handles downloads with a native save dialog and opens external links in the
  system browser;
- stops the API process when the app quits;
- writes startup and API output to `logs/desktop.log` inside the data directory.

The desktop shell supports `--port`, `--host`, `--data-dir`, `--version`,
`--help` and `--smoke-test` (used by CI).

On Windows the Electron executable is renamed to `FF-3MF.exe` and its icon and
version resource are updated with the pure-JavaScript `resedit` build tool. On
macOS the app is assembled as `FF-3MF.app`, with the product name, bundle ID,
version, icon and helper app names patched. On Linux the executable is
`FF-3MF`.

The build downloads a pinned Electron release (currently `45.8.2`) for each
target from GitHub, verifies its SHA-256 checksum and caches the archive under
`build/cache/electron/`. Update the version and checksums in
`scripts/build-portable.mjs` together when upgrading Electron.

The native archives bundle Electron and Chromium license texts as
`LICENSE-ELECTRON.txt` and `LICENSES.chromium.html`.

## Windows icon and app icons

The icon source is `packaging/icon/main.go`. It generates:

- `packaging/launcher/app.ico` — multi-resolution ICO (16–256 px), embedded in
  the Go web launcher through the `.syso` files and in the native Windows
  executable at build time;
- `packaging/desktop/app.icns` — macOS app icon;
- `packaging/desktop/app.png` — Linux window/archive icon.

Regenerate them with:

```bash
cd packaging/icon
go run . -ico ../launcher/app.ico -icns ../desktop/app.icns -png ../desktop/app.png
```

The Go web launcher's Windows resource files are generated with
[`rsrc`](https://github.com/akavel/rsrc):

```bash
cd packaging/launcher
go run github.com/akavel/rsrc@v0.10.2 -arch amd64 -ico app.ico -o rsrc_windows_amd64.syso
go run github.com/akavel/rsrc@v0.10.2 -arch arm64 -ico app.ico -o rsrc_windows_arm64.syso
```

Regenerate the icon and resource files whenever the brand mark changes.

## Build

```bash
npm run build:portable
```

This produces both the web and native archives for `win-x64`, `win-arm64`,
`linux-x64`, `linux-arm64`, `macos-arm64` and `macos-x64` in
`build/artifacts/`. The Windows web archives contain `FF-3MF.exe` with the
embedded icon, the bundled `runtime/node.exe`, the app and the FlashForge
profiles. The macOS web archives are built for Apple Silicon (`macos-arm64`) and
Intel (`macos-x64`). Native archives contain Electron instead of the standalone
Node runtime, and macOS native archives contain a `FF-3MF.app` bundle.

The build strips npm `.bin` and workspace symlinks from the bundled
`node_modules`. They point at build-machine paths and are not needed at runtime;
keeping them produced broken links and noisy `xattr` warnings on macOS. The
macOS Electron bundle keeps its required relative framework symlinks.

The macOS launchers and native app are not signed with an Apple Developer ID
and are not notarized. If Gatekeeper blocks the first launch after a browser
download, remove the quarantine flag from the extracted folder:

```bash
xattr -dr com.apple.quarantine FF-3MF-Converter-<version>-macos-arm64
```

Use the `-native` archive name for the desktop app and `macos-x64` on Intel
Macs. No Apple Developer account is required for the build or for this
workaround.
