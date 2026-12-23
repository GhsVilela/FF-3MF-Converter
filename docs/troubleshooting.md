# Troubleshooting

## The app says "web UI build not found"

The API is running but the Vite build is missing. Run:

```bash
npm run build -w @ff3mf/web
```

In Docker this is handled by the image build. Check that `WEB_DIR` points to the
built `dist` directory if you override it.

## Upload fails with 413

The file exceeds `MAX_UPLOAD_MB`. Increase the limit and the reverse proxy body
limit (for Nginx, `client_max_body_size`). Also check available disk space in
`DATA_DIR`.

## "This is a sliced print file"

The uploaded 3MF contains `Metadata/plate_*.gcode`. It is a print job, not an
editable project. Upload the original project file.

## Flash Studio loads geometry only

Open the file with **File → Open Project**, not by dragging it onto the plate.
Drag-and-drop can import only the geometry and ignore the project settings.

If it still loads geometry only:

- Confirm the file was produced by FF-3MF, not the original source.
- Check the conversion report for warnings.
- Try a newer Flash Studio build, especially for Creator 5.
- Open an issue with the source file type, printer and the report JSON.

## Settings reset to defaults

This usually means `different_settings_to_system` is incomplete or the target
profile names do not match. Re-run the conversion with the current image and
check the report. If you are developing, run the tests and the OrcaSlicer CLI
slice check.

## Custom G-code is not applied

- Confirm the selected profile is for the exact printer and nozzle. The
  **G-code profile** selector on the target card shows which profile will run.
- Make sure the selector is not set to **Bundled stock**.
- If you are using the OrcaSlicer plugin, click the connection status pill to
  refresh the profile list after creating or editing a profile in the web UI.
- If the report does not list the G-code fields or profile name, the API may be
  running an older build or the profile file may be invalid. Check the server
  log for `invalid custom G-code profile`.
- Custom G-code is printer configuration. A saved Z-Mod macro will fail on a
  printer running stock firmware. Switch the selector to **Bundled stock** for
  that conversion, or create a separate stock-oriented profile.
- Profiles are stored under `DATA_DIR/profile-overrides/`. They survive
  application updates; review them after a profile or firmware update.
- A `PROFILE_CONFLICT` error means the profile changed in another tab. Reload the
  profile page and try again.

## Post-processing script does not run

- Confirm the selected custom profile contains the **Post-processing script**
  field and the conversion report lists `post_process`.
- The script is executed by Flash Studio or OrcaSlicer on the computer that
  slices or exports the project. It is not executed by the FF-3MF server or by
  the printer.
- The path must exist on that computer. A Windows path from a Docker-hosted
  FF-3MF instance will not work on Linux or macOS and vice versa.
- Check that Flash Studio/OrcaSlicer has permission to execute the script and
  that the command syntax matches what that slicer expects.
- Source-project post-processing scripts are deliberately not transferred.
  Create a target profile with the script instead.
- Only use scripts you trust. A post-processing command can run arbitrary code
  on the slicing computer.

## Wrong colours or merged colours

- Check the colour mapping in the UI before converting.
- Single-colour printers intentionally merge every painted region.
- A project with more than four colours must be merged for AD5X/Creator 5.
- Painted supports and seams are not colours; they are preserved separately.
- If the source uses an unsupported paint encoding, the report warns and the
  original attribute is left untouched.

## Model is off the plate or too large

The converter centres single-plate projects by default but never scales
automatically. Use **Scale to fit** only if changing dimensions is acceptable,
or arrange the model in Flash Studio. Multi-plate projects are preserved as-is;
review each plate.

## Conversion times out

The default `CONVERSION_TIMEOUT_SECONDS` is 600 (ten minutes). Increase it for
very large multi-plate projects or slower hardware. Each conversion is
CPU-bound and uses one worker thread, so a multi-core NAS will show roughly one
busy core per active job; raise `MAX_CONCURRENT_JOBS` only when memory allows.
Reduce concurrency on a memory-constrained host. Projects with millions of
triangles are ultimately limited by the machine running the container.

## OrcaSlicer plugin

See [docs/orcaslicer-plugin.md](orcaslicer-plugin.md) for the full guide. Quick
checks:

- The plugin requires OrcaSlicer 2.5.0 or newer and a running FF-3MF instance.
- The default URL is `http://127.0.0.1:8080`; configure Docker/remote URLs in
  the plugin's Settings panel.
- If the FF-3MF tab is missing, enable the plugin and check the visible
  plugin page limit.
- If analysis/export fails, save the project once and make sure OrcaSlicer's 3D
  view is ready.
- Plugin messages are prefixed with `[ff3mf]` in OrcaSlicer's `python_*.log`.

## Authentication problems

If `AUTH_TOKEN` is set, enter it in the UI. The token is stored in the current
browser tab's session storage. A 401 means the token is missing or wrong. If you
use a reverse proxy, make sure it forwards the `Authorization` header.

## Container starts but is unhealthy

Check:

```bash
docker logs ff3mf
curl http://localhost:8080/api/health
```

The health check uses `fetch` from Node. If you changed the port, update the
health check or use the image's default `PORT=8080`.

## Portable executable will not start

- On Linux, make sure the extracted launcher is executable:
  `chmod +x ff3mf` for the web launcher or `chmod +x FF-3MF` for the native app.
- If the browser does not open, use `--no-browser` and open the printed URL
  manually.
- If port 8080 is busy, the launcher or native app selects the next free port.
  Pass `--port` to choose one explicitly.
- Windows SmartScreen may warn about an unsigned executable. The archives are
  built from the tagged source and checksums are published with each release.
- macOS Gatekeeper may block the launcher or native app because the build is
  not signed with an Apple Developer ID. Remove the quarantine flag from the
  extracted folder: `xattr -dr com.apple.quarantine FF-3MF-Converter-<version>-macos-arm64`
  (use `macos-x64` on Intel). Downloading with `curl -L` avoids the flag.

## Native desktop app problems

- The native app does not open a terminal. Check the log written to
  `logs/desktop.log` inside the data directory (see **Portable data location**).
- If a port is already in use or another instance is running, close it first;
  the native app uses a single-instance lock per data directory and selects the
  next free port when 8080 is busy.
- On Linux, if Chromium reports a sandbox helper error on distributions that
  restrict unprivileged user namespaces (for example Ubuntu 24.04), run the
  app with `./FF-3MF --no-sandbox` as a local workaround, or install the
  distribution's Electron/Chromium sandbox support. Prefer keeping the sandbox
  enabled when your system allows it.
- Native downloads open a save dialog. If a download is cancelled, start the
  conversion download again from the result screen.
- If closing the native window leaves FF-3MF running, check **Settings →
  Close to system tray**. Minimizing should still use the normal taskbar or
  dock. With tray mode enabled, use the tray icon menu to reopen the app or
  choose **Quit FF-3MF Converter** to stop it.
- **Start with computer** creates a startup entry pointing at the current
  executable. Keep portable builds in a permanent folder; if you move the folder,
  toggle the option off and on again. On Linux the entry is stored at
  `~/.config/autostart/ff3mf-converter.desktop` (respecting
  `XDG_CONFIG_HOME`).
- Desktop settings are stored in `desktop-settings.json` inside the application
  data directory. The native app still writes its log to `logs/desktop.log`.
- Windows ARM64 native users should use the `-native` archive for their
  architecture; do not mix files between archives.

## Portable data location

- Windows: `%LOCALAPPDATA%\FF-3MF\data`
- Linux: `$XDG_DATA_HOME/ff3mf` or `~/.local/share/ff3mf`
- macOS: `~/Library/Application Support/ff3mf`

Use `--data-dir` to choose another folder. Uploaded files and converted outputs
expire according to `JOB_TTL_MINUTES`.
