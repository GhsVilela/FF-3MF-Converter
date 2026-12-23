#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = process.env.VERSION ?? packageJson.version;
const nodeVersion = process.env.NODE_RUNTIME_VERSION ?? '22.20.0';
const electronVersion = '45.8.2';
const buildRoot = process.env.FF3MF_BUILD_DIR
  ? path.resolve(process.env.FF3MF_BUILD_DIR)
  : path.join(root, 'build');
const buildDir = path.join(buildRoot, 'portable');
const cacheDir = process.env.FF3MF_CACHE_DIR
  ? path.resolve(process.env.FF3MF_CACHE_DIR)
  : path.join(buildRoot, 'cache');
const artifactDir = path.join(buildRoot, 'artifacts');
const stageRoot = path.join(buildDir, 'stage');
const appDir = path.join(buildDir, 'app');
const platforms = process.env.FF3MF_PLATFORMS
  ? process.env.FF3MF_PLATFORMS.split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
  : ['win-x64', 'win-arm64', 'linux-x64', 'linux-arm64', 'macos-arm64', 'macos-x64'];
const knownPlatforms = new Set([
  'win-x64',
  'win-arm64',
  'linux-x64',
  'linux-arm64',
  'macos-arm64',
  'macos-x64',
]);
for (const platform of platforms) {
  if (!knownPlatforms.has(platform)) throw new Error(`Unknown portable platform: ${platform}`);
}

const electronDownloads = {
  'linux-x64': {
    archive: `electron-v${electronVersion}-linux-x64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-linux-x64.zip`,
    sha256: 'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
  },
  'linux-arm64': {
    archive: `electron-v${electronVersion}-linux-arm64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-linux-arm64.zip`,
    sha256: '95495383472fad0dd0ad369db46ec53b59ec74b47ce44efc3f67011b8b31eecc',
  },
  'win-x64': {
    archive: `electron-v${electronVersion}-win32-x64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-win32-x64.zip`,
    sha256: '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
  },
  'win-arm64': {
    archive: `electron-v${electronVersion}-win32-arm64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-win32-arm64.zip`,
    sha256: '5d12016a128e277d8f765daccd6102ceae349f526b6f77879fb7b75fe8a55e94',
  },
  'macos-arm64': {
    archive: `electron-v${electronVersion}-darwin-arm64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-darwin-arm64.zip`,
    sha256: '4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e',
  },
  'macos-x64': {
    archive: `electron-v${electronVersion}-darwin-x64.zip`,
    url: `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-darwin-x64.zip`,
    sha256: '5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f',
  },
};

const nodeDownloads = {
  'linux-x64': {
    archive: `node-v${nodeVersion}-linux-x64.tar.xz`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-linux-x64.tar.xz`,
    sha256: '00bbd05e306ea68b6e13e17360d0e2f680b493ef95f2fea1c4296ff7437530bc',
  },
  'linux-arm64': {
    archive: `node-v${nodeVersion}-linux-arm64.tar.xz`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-linux-arm64.tar.xz`,
    sha256: '06907b9c088ce62305bc1530e5c1ae1510245114645768f7750c349c5b6fe667',
  },
  'win-x64': {
    archive: `node-v${nodeVersion}-win-x64.zip`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-win-x64.zip`,
    sha256: 'bb819d6eb8f5bfda294bbc83a7e4ec6539da67c4233d54b0d655b9248b15e29d',
  },
  'win-arm64': {
    archive: `node-v${nodeVersion}-win-arm64.zip`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-win-arm64.zip`,
    sha256: 'b12919e609b4fa1176ba8a155b49f761419a0c7cc97b42e6be09874a3f760ab6',
  },
  'macos-arm64': {
    archive: `node-v${nodeVersion}-darwin-arm64.tar.gz`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-darwin-arm64.tar.gz`,
    sha256: 'cc04a76a09f79290194c0646f48fec40354d88969bec467789a5d55dd097f949',
  },
  'macos-x64': {
    archive: `node-v${nodeVersion}-darwin-x64.tar.gz`,
    url: `https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-darwin-x64.tar.gz`,
    sha256: '00df9c5df3e4ec6848c26b70fb47bf96492f342f4bed6b17f12d99b3a45eeecc',
  },
};

function run(command, args, options = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  execFileSync(command, args, {
    cwd: options.cwd ?? root,
    stdio: options.stdio ?? 'inherit',
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

// npm creates workspace and .bin symlinks. fs.cpSync rewrites them as absolute
// build-machine paths, which are broken after extraction on another OS. The
// runtime never needs them, so strip symlinks and .bin folders.
function stripNodeModulesSymlinks(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      rmSync(target, { force: true });
    } else if (entry.isDirectory()) {
      if (entry.name === '.bin') {
        rmSync(target, { recursive: true, force: true });
      } else {
        stripNodeModulesSymlinks(target);
      }
    }
  }
}

async function download(url, destination) {
  if (existsSync(destination)) return;
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  const arrayBuffer = await response.arrayBuffer();
  writeFileSync(destination, Buffer.from(arrayBuffer));
}

async function ensureNodeRuntime(platform) {
  const entry = nodeDownloads[platform];
  mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, entry.archive);
  await download(entry.url, archivePath);
  const actual = sha256(archivePath);
  if (actual !== entry.sha256) {
    throw new Error(`Checksum mismatch for ${entry.archive}: ${actual}`);
  }

  const extractDir = path.join(cacheDir, `node-${platform}`);
  if (!existsSync(extractDir)) {
    mkdirSync(extractDir, { recursive: true });
    if (entry.archive.endsWith('.zip')) {
      run('python3', ['-m', 'zipfile', '-e', archivePath, extractDir]);
    } else if (entry.archive.endsWith('.tar.xz')) {
      run('tar', ['-xJf', archivePath, '-C', extractDir]);
    } else {
      run('tar', ['-xzf', archivePath, '-C', extractDir]);
    }
  }

  const folderName = entry.archive.replace(/\.(?:tar\.xz|tar\.gz|zip)$/, '');
  const base = path.join(extractDir, folderName);
  const nodeBinary = path.join(base, platform.startsWith('win-') ? 'node.exe' : 'bin/node');
  if (!existsSync(nodeBinary)) throw new Error(`Node runtime not found: ${nodeBinary}`);
  return { nodeBinary, base };
}

function extractZipPreserving(archivePath, destination) {
  const script = [
    'import os, shutil, stat, sys, zipfile',
    'archive, destination = sys.argv[1], os.path.abspath(sys.argv[2])',
    'os.makedirs(destination, exist_ok=True)',
    'with zipfile.ZipFile(archive) as archive_file:',
    '    for info in archive_file.infolist():',
    '        name = info.filename',
    '        normalized = os.path.normpath(name)',
    '        if os.path.isabs(normalized) or normalized.startswith(".."):',
    '            raise ValueError(f"unsafe zip path: {name}")',
    '        target = os.path.join(destination, normalized)',
    '        mode = info.external_attr >> 16',
    '        if name.endswith("/") or stat.S_ISDIR(mode):',
    '            os.makedirs(target, exist_ok=True)',
    '            continue',
    '        os.makedirs(os.path.dirname(target), exist_ok=True)',
    '        if stat.S_ISLNK(mode):',
    '            link = archive_file.read(info).decode("utf-8")',
    '            if os.path.lexists(target):',
    '                os.remove(target)',
    '            os.symlink(link, target)',
    '            continue',
    '        with archive_file.open(info) as source, open(target, "wb") as output:',
    '            shutil.copyfileobj(source, output)',
    '        permissions = mode & 0o777',
    '        if permissions:',
    '            os.chmod(target, permissions)',
  ].join('\n');
  run('python3', ['-c', script, archivePath, destination]);
}

async function ensureElectronRuntime(platform) {
  const entry = electronDownloads[platform];
  if (!entry) throw new Error(`No Electron runtime configured for ${platform}`);
  const cacheDirForElectron = path.join(cacheDir, 'electron');
  mkdirSync(cacheDirForElectron, { recursive: true });
  const archivePath = path.join(cacheDirForElectron, entry.archive);
  await download(entry.url, archivePath);
  const actual = sha256(archivePath);
  if (actual !== entry.sha256) {
    throw new Error(`Checksum mismatch for ${entry.archive}: ${actual}`);
  }

  const extractDir = path.join(cacheDirForElectron, `electron-v${electronVersion}-${platform}`);
  const stamp = path.join(extractDir, '.complete');
  if (!existsSync(stamp)) {
    rmSync(extractDir, { recursive: true, force: true });
    extractZipPreserving(archivePath, extractDir);
    writeFileSync(stamp, `${electronVersion}\n`);
  }
  return extractDir;
}

function buildProductionApp() {
  console.log('\nBuilding the application...');
  run('npm', ['run', 'build']);
  run('npm', ['run', 'build:desktop']);

  rmSync(appDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });

  for (const file of ['package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    copyFileSync(path.join(root, file), path.join(appDir, file));
  }

  for (const packageName of ['shared', 'profiles', 'core']) {
    const packageRoot = path.join(root, 'packages', packageName);
    cpSync(path.join(packageRoot, 'dist'), path.join(appDir, 'packages', packageName, 'dist'), {
      recursive: true,
    });
    copyFileSync(
      path.join(packageRoot, 'package.json'),
      path.join(appDir, 'packages', packageName, 'package.json'),
    );
  }

  for (const appName of ['api', 'cli']) {
    const appRoot = path.join(root, 'apps', appName);
    cpSync(path.join(appRoot, 'dist'), path.join(appDir, 'apps', appName, 'dist'), {
      recursive: true,
    });
    copyFileSync(
      path.join(appRoot, 'package.json'),
      path.join(appDir, 'apps', appName, 'package.json'),
    );
  }

  cpSync(path.join(root, 'apps', 'web', 'dist'), path.join(appDir, 'apps', 'web', 'dist'), {
    recursive: true,
  });
  cpSync(path.join(root, 'profiles'), path.join(appDir, 'profiles'), { recursive: true });

  // Install production dependencies in a clean workspace. This keeps the portable
  // build independent of the developer's node_modules.
  const prodDir = path.join(buildDir, 'prod-deps');
  rmSync(prodDir, { recursive: true, force: true });
  mkdirSync(prodDir, { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) {
    copyFileSync(path.join(root, file), path.join(prodDir, file));
  }
  for (const packageName of ['shared', 'profiles', 'core']) {
    mkdirSync(path.join(prodDir, 'packages', packageName), { recursive: true });
    copyFileSync(
      path.join(root, 'packages', packageName, 'package.json'),
      path.join(prodDir, 'packages', packageName, 'package.json'),
    );
  }
  for (const appName of ['api', 'cli', 'web']) {
    mkdirSync(path.join(prodDir, 'apps', appName), { recursive: true });
    copyFileSync(
      path.join(root, 'apps', appName, 'package.json'),
      path.join(prodDir, 'apps', appName, 'package.json'),
    );
  }
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: prodDir,
  });
  cpSync(path.join(prodDir, 'node_modules'), path.join(appDir, 'node_modules'), {
    recursive: true,
    dereference: false,
  });

  // Replace workspace symlinks with real directories. Windows zip extraction
  // does not reliably preserve symlinks.
  for (const packageName of ['shared', 'profiles', 'core']) {
    const target = path.join(appDir, 'node_modules', '@ff3mf', packageName);
    rmSync(target, { recursive: true, force: true });
    cpSync(path.join(root, 'packages', packageName), target, {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}src`) && !source.includes(`${path.sep}test`),
    });
    rmSync(path.join(target, 'tsconfig.json'), { force: true });
  }
  rmSync(path.join(appDir, 'node_modules', '@ff3mf', 'web'), { recursive: true, force: true });

  // Remove npm symlinks before packaging so archives work on every platform.
  stripNodeModulesSymlinks(path.join(appDir, 'node_modules'));

  // The UI is prebuilt; these packages are not needed at runtime.
  for (const packageName of [
    '@ff3mf/web',
    '@fontsource',
    '@fontsource-variable',
    '@playwright',
    '@tailwindcss',
    '@vitejs',
    'react',
    'react-dom',
    'lucide-react',
    'tailwindcss',
    'tailwind-merge',
    'clsx',
    'vite',
  ]) {
    rmSync(path.join(appDir, 'node_modules', packageName), { recursive: true, force: true });
  }

  writeFileSync(
    path.join(appDir, 'PORTABLE-README.txt'),
    `FF-3MF Converter ${version}\n\n` +
      `This folder contains the application, the bundled Node.js runtime and the\n` +
      `conversion profiles. The platform launcher is in the package root.\n\n` +
      `Data is stored in the user's data directory by default. Use --data-dir to\n` +
      `choose another folder. The launcher opens the browser automatically; use\n` +
      `--no-browser when running on a headless machine.\n\n` +
      `Command-line interface (use node.exe on Windows):\n` +
      `  runtime/node app/apps/cli/dist/index.js printers\n`,
  );
}

function writeLauncherReadme(destination, platform) {
  const isWindows = platform.startsWith('win-');
  const runCommand = isWindows ? 'FF-3MF.exe' : './ff3mf';
  const isMacOS = platform.startsWith('macos-');
  const dataLocation = isWindows
    ? `  %LOCALAPPDATA%\\FF-3MF\\data\n`
    : isMacOS
      ? `  ~/Library/Application Support/ff3mf\n`
      : `  $XDG_DATA_HOME/ff3mf or ~/.local/share/ff3mf\n`;
  const macOSNote = isMacOS
    ? `\nFirst launch:\n` +
      `  This build is not signed with an Apple Developer ID and is not notarized.\n` +
      `  If macOS blocks it after downloading, remove the quarantine flag from\n` +
      `  the extracted folder once:\n\n` +
      `    xattr -dr com.apple.quarantine "$(pwd)"\n\n` +
      `  Or allow it under System Settings > Privacy & Security > Open Anyway.\n` +
      `  Downloading with curl instead of a browser avoids the quarantine flag.\n`
    : '';
  writeFileSync(
    path.join(destination, 'README.txt'),
    `FF-3MF Converter ${version}\n` +
      `===============================\n\n` +
      `Run:\n  ${runCommand}\n\n` +
      `The launcher starts the local web app and opens it in your browser.\n` +
      `The default address is http://127.0.0.1:8080. If that port is busy,\n` +
      `the next free port is used.\n\n` +
      `Options:\n` +
      `  ${runCommand} --port 9000\n` +
      `  ${runCommand} --no-browser\n` +
      `  ${runCommand} --data-dir /path/to/data\n` +
      `  ${runCommand} --version\n\n` +
      `Data location:\n` +
      dataLocation +
      macOSNote +
      `\nNo installation is required. The package includes Node.js ${nodeVersion}.\n` +
      `See LICENSE and THIRD_PARTY_NOTICES.md for licensing information.\n`,
  );
}

function buildLaunchers() {
  const launcherDir = path.join(root, 'packaging', 'launcher');
  const launchers = {
    'linux-x64': path.join(buildDir, 'launchers', 'ff3mf-linux-amd64'),
    'linux-arm64': path.join(buildDir, 'launchers', 'ff3mf-linux-arm64'),
    'win-x64': path.join(buildDir, 'launchers', 'FF-3MF.exe'),
    'win-arm64': path.join(buildDir, 'launchers', 'FF-3MF-arm64.exe'),
    'macos-arm64': path.join(buildDir, 'launchers', 'ff3mf-darwin-arm64'),
    'macos-x64': path.join(buildDir, 'launchers', 'ff3mf-darwin-amd64'),
  };
  mkdirSync(path.join(buildDir, 'launchers'), { recursive: true });
  for (const arch of ['amd64', 'arm64']) {
    const iconResource = path.join(launcherDir, `rsrc_windows_${arch}.syso`);
    if (!existsSync(iconResource)) {
      run(
        'go',
        [
          'run',
          'github.com/akavel/rsrc@v0.10.2',
          '-arch',
          arch,
          '-ico',
          'app.ico',
          '-o',
          `rsrc_windows_${arch}.syso`,
        ],
        {
          cwd: launcherDir,
        },
      );
    }
  }
  for (const [goos, goarch, output] of [
    ['linux', 'amd64', launchers['linux-x64']],
    ['linux', 'arm64', launchers['linux-arm64']],
    ['windows', 'amd64', launchers['win-x64']],
    ['windows', 'arm64', launchers['win-arm64']],
    ['darwin', 'arm64', launchers['macos-arm64']],
    ['darwin', 'amd64', launchers['macos-x64']],
  ]) {
    run(
      'go',
      ['build', '-trimpath', '-ldflags', `-s -w -X main.version=${version}`, '-o', output, '.'],
      {
        cwd: launcherDir,
        env: { GOOS: goos, GOARCH: goarch, CGO_ENABLED: '0' },
      },
    );
  }
  return launchers;
}

async function assemble(platform, launchers) {
  const isWindows = platform.startsWith('win-');
  const node = await ensureNodeRuntime(platform);
  const folderName = `FF-3MF-Converter-${version}-${platform}`;
  const destination = path.join(stageRoot, folderName);
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });

  cpSync(appDir, path.join(destination, 'app'), { recursive: true });
  mkdirSync(path.join(destination, 'runtime'), { recursive: true });
  const nodeName = isWindows ? 'node.exe' : 'node';
  copyFileSync(node.nodeBinary, path.join(destination, 'runtime', nodeName));
  const nodeLicense = path.join(node.base, 'LICENSE');
  if (existsSync(nodeLicense))
    copyFileSync(nodeLicense, path.join(destination, 'runtime', 'LICENSE'));
  copyFileSync(path.join(root, 'LICENSE'), path.join(destination, 'LICENSE'));
  copyFileSync(
    path.join(root, 'THIRD_PARTY_NOTICES.md'),
    path.join(destination, 'THIRD_PARTY_NOTICES.md'),
  );

  if (isWindows) {
    copyFileSync(launchers[platform], path.join(destination, 'FF-3MF.exe'));
    copyFileSync(
      path.join(root, 'packaging', 'launcher', 'app.ico'),
      path.join(destination, 'FF-3MF.ico'),
    );
  } else {
    copyFileSync(launchers[platform], path.join(destination, 'ff3mf'));
    run('chmod', ['+x', path.join(destination, 'ff3mf')]);
  }
  writeLauncherReadme(destination, platform);

  mkdirSync(artifactDir, { recursive: true });
  const artifact = path.join(
    artifactDir,
    `FF-3MF-Converter-${version}-${platform}${isWindows ? '.zip' : '.tar.gz'}`,
  );
  rmSync(artifact, { force: true });
  if (isWindows) {
    run('python3', [
      '-c',
      'import shutil,sys; shutil.make_archive(sys.argv[1], "zip", root_dir=sys.argv[2], base_dir=sys.argv[3])',
      artifact.slice(0, -4),
      stageRoot,
      folderName,
    ]);
  } else {
    run('tar', ['-czf', artifact, '-C', stageRoot, folderName]);
  }
  return artifact;
}

function copyTree(source, destination) {
  cpSync(source, destination, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
  });
}

function numericVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(value);
  if (!match) return [0, 0, 0];
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function escapeXml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function setPlistString(plist, key, value, addIfMissing = true) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(<key>${escapedKey}</key>\\s*<string>)[\\s\\S]*?(</string>)`);
  if (pattern.test(plist)) return plist.replace(pattern, `$1${escapeXml(value)}$2`);
  if (!addIfMissing) return plist;
  return plist.replace(
    '</dict>',
    `\t<key>${escapeXml(key)}</key>\n\t<string>${escapeXml(value)}</string>\n</dict>`,
  );
}

function patchWindowsExecutable(exePath) {
  const executable = ResEdit.NtExecutable.from(readFileSync(exePath), { ignoreCert: true });
  const resources = ResEdit.NtExecutableResource.from(executable);
  const iconFile = ResEdit.Data.IconFile.from(
    readFileSync(path.join(root, 'packaging', 'launcher', 'app.ico')),
  );
  const icons = iconFile.icons.map((icon) => icon.data);
  const iconGroups = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
  if (iconGroups.length === 0) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 1033, icons);
  } else {
    for (const group of iconGroups) {
      ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
        resources.entries,
        group.id,
        group.lang,
        icons,
      );
    }
  }

  let versionInfo = ResEdit.Resource.VersionInfo.fromEntries(resources.entries)[0];
  if (!versionInfo) versionInfo = ResEdit.Resource.VersionInfo.createEmpty();
  const [major, minor, micro] = numericVersion(version);
  versionInfo.setFileVersion(major, minor, micro, 0, 1033);
  versionInfo.setProductVersion(major, minor, micro, 0, 1033);
  versionInfo.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      CompanyName: 'FF-3MF',
      FileDescription: 'FF-3MF Converter',
      FileVersion: `${major}.${minor}.${micro}.0`,
      InternalName: 'FF-3MF',
      LegalCopyright: 'AGPL-3.0-or-later',
      OriginalFilename: 'FF-3MF.exe',
      ProductName: 'FF-3MF Converter',
      ProductVersion: version,
    },
  );
  versionInfo.outputToResourceEntries(resources.entries);

  resources.outputResource(executable);
  writeFileSync(exePath, Buffer.from(executable.generate()));
}

function patchMacBundle(bundlePath) {
  const contents = path.join(bundlePath, 'Contents');
  const resources = path.join(contents, 'Resources');
  const frameworks = path.join(contents, 'Frameworks');
  const mainExecutable = path.join(contents, 'MacOS', 'Electron');
  const renamedExecutable = path.join(contents, 'MacOS', 'FF-3MF');
  if (existsSync(mainExecutable)) renameSync(mainExecutable, renamedExecutable);

  copyFileSync(
    path.join(root, 'packaging', 'desktop', 'app.icns'),
    path.join(resources, 'app.icns'),
  );
  rmSync(path.join(resources, 'electron.icns'), { force: true });

  const shortVersion = version.split('-')[0] || version;
  const infoPath = path.join(contents, 'Info.plist');
  let info = readFileSync(infoPath, 'utf8');
  info = setPlistString(info, 'CFBundleDisplayName', 'FF-3MF Converter');
  info = setPlistString(info, 'CFBundleExecutable', 'FF-3MF');
  info = setPlistString(info, 'CFBundleIconFile', 'app.icns');
  info = setPlistString(info, 'CFBundleIdentifier', 'com.ff3mf.converter');
  info = setPlistString(info, 'CFBundleName', 'FF-3MF Converter');
  info = setPlistString(info, 'CFBundleShortVersionString', shortVersion);
  info = setPlistString(info, 'CFBundleVersion', shortVersion);
  info = setPlistString(info, 'LSApplicationCategoryType', 'public.app-category.utilities');
  writeFileSync(infoPath, info);

  const helpers = [
    ['Electron Helper', 'FF-3MF Helper'],
    ['Electron Helper (GPU)', 'FF-3MF Helper (GPU)'],
    ['Electron Helper (Renderer)', 'FF-3MF Helper (Renderer)'],
    ['Electron Helper (Plugin)', 'FF-3MF Helper (Plugin)'],
  ];
  for (const [oldName, newName] of helpers) {
    const oldBundle = path.join(frameworks, `${oldName}.app`);
    const newBundle = path.join(frameworks, `${newName}.app`);
    if (existsSync(oldBundle)) renameSync(oldBundle, newBundle);
    const oldExecutable = path.join(newBundle, 'Contents', 'MacOS', oldName);
    const newExecutable = path.join(newBundle, 'Contents', 'MacOS', newName);
    if (existsSync(oldExecutable)) renameSync(oldExecutable, newExecutable);
    const helperInfoPath = path.join(newBundle, 'Contents', 'Info.plist');
    if (!existsSync(helperInfoPath)) continue;
    let helperInfo = readFileSync(helperInfoPath, 'utf8');
    helperInfo = setPlistString(helperInfo, 'CFBundleIdentifier', 'com.ff3mf.converter.helper');
    helperInfo = setPlistString(helperInfo, 'CFBundleName', newName);
    helperInfo = setPlistString(helperInfo, 'CFBundleExecutable', newName);
    writeFileSync(helperInfoPath, helperInfo);
  }
}

function populateNativeApp(destination) {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  for (const entry of ['apps', 'packages', 'profiles', 'node_modules']) {
    copyTree(path.join(appDir, entry), path.join(destination, entry));
  }
  copyTree(path.join(root, 'packaging', 'desktop', 'dist'), path.join(destination, 'desktop'));
  copyFileSync(
    path.join(root, 'packaging', 'desktop', 'app.png'),
    path.join(destination, 'desktop', 'icon.png'),
  );
  copyFileSync(
    path.join(root, 'packaging', 'launcher', 'app.ico'),
    path.join(destination, 'desktop', 'icon.ico'),
  );
  writeFileSync(
    path.join(destination, 'package.json'),
    `${JSON.stringify(
      {
        name: 'ff3mf-desktop',
        productName: 'FF-3MF Converter',
        version,
        private: true,
        type: 'module',
        description: 'FF-3MF Converter desktop application',
        main: 'desktop/main.js',
      },
      null,
      2,
    )}\n`,
  );
}

function writeNativeReadme(destination, platform) {
  const isWindows = platform.startsWith('win-');
  const isMacOS = platform.startsWith('macos-');
  const dataLocation = isWindows
    ? `  %LOCALAPPDATA%\\FF-3MF\\data\n`
    : isMacOS
      ? `  ~/Library/Application Support/ff3mf\n`
      : `  $XDG_DATA_HOME/ff3mf or ~/.local/share/ff3mf\n`;
  const runInstructions = isWindows
    ? `Run:\n  FF-3MF.exe\n`
    : isMacOS
      ? `Run:\n  Open FF-3MF.app (double-click it in Finder).\n`
      : `Run:\n  ./FF-3MF\n`;
  const macOSNote = isMacOS
    ? `\nFirst launch:\n` +
      `  This build is not signed with an Apple Developer ID and is not notarized.\n` +
      `  If macOS blocks it after downloading, remove the quarantine flag from\n` +
      `  the extracted folder once:\n\n` +
      `    xattr -dr com.apple.quarantine "$(pwd)"\n\n` +
      `  Or allow it under System Settings > Privacy & Security > Open Anyway.\n` +
      `  Downloading with curl instead of a browser avoids the quarantine flag.\n`
    : '';
  writeFileSync(
    path.join(destination, 'README.txt'),
    `FF-3MF Converter ${version} — native desktop app\n` +
      `==================================================\n\n` +
      `${runInstructions}\n` +
      `This is the native desktop option. It opens its own application window\n` +
      `instead of a terminal and browser. The local web/API server still runs in\n` +
      `the background on http://127.0.0.1:8080 (the next free port is used if\n` +
      `8080 is busy), so the OrcaSlicer plugin can connect to it.\n\n` +
      `Downloads open a native save dialog. Application logs are written to\n` +
      `logs/desktop.log inside the data directory.\n\n` +
      `Options:\n` +
      `  --port 9000\n` +
      `  --host 127.0.0.1\n` +
      `  --data-dir /path/to/data\n` +
      `  --smoke-test\n` +
      `  --version\n\n` +
      `Data location:\n` +
      dataLocation +
      macOSNote +
      `\nNo installation is required. The package includes Electron ${electronVersion}\n` +
      `with its bundled Node.js runtime.\n` +
      `See LICENSE, THIRD_PARTY_NOTICES.md, LICENSE-ELECTRON.txt and\n` +
      `LICENSES.chromium.html for licensing information.\n`,
  );
}

async function assembleNative(platform, runtimeDir) {
  const isWindows = platform.startsWith('win-');
  const isMacOS = platform.startsWith('macos-');
  const folderName = `FF-3MF-Converter-${version}-${platform}-native`;
  const destination = path.join(stageRoot, folderName);
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });

  if (isMacOS) {
    const bundlePath = path.join(destination, 'FF-3MF.app');
    copyTree(path.join(runtimeDir, 'Electron.app'), bundlePath);
    patchMacBundle(bundlePath);
    populateNativeApp(path.join(bundlePath, 'Contents', 'Resources', 'app'));
    copyFileSync(path.join(runtimeDir, 'LICENSE'), path.join(destination, 'LICENSE-ELECTRON.txt'));
  } else {
    for (const entry of readdirSync(runtimeDir)) {
      if (entry === '.complete') continue;
      copyTree(path.join(runtimeDir, entry), path.join(destination, entry));
    }
    renameSync(path.join(destination, 'LICENSE'), path.join(destination, 'LICENSE-ELECTRON.txt'));
    if (isWindows) {
      renameSync(path.join(destination, 'electron.exe'), path.join(destination, 'FF-3MF.exe'));
      patchWindowsExecutable(path.join(destination, 'FF-3MF.exe'));
      copyFileSync(
        path.join(root, 'packaging', 'launcher', 'app.ico'),
        path.join(destination, 'FF-3MF.ico'),
      );
    } else {
      renameSync(path.join(destination, 'electron'), path.join(destination, 'FF-3MF'));
      copyFileSync(
        path.join(root, 'packaging', 'desktop', 'app.png'),
        path.join(destination, 'FF-3MF.png'),
      );
    }
    populateNativeApp(path.join(destination, 'resources', 'app'));
  }

  copyFileSync(
    path.join(runtimeDir, 'LICENSES.chromium.html'),
    path.join(destination, 'LICENSES.chromium.html'),
  );
  copyFileSync(path.join(root, 'LICENSE'), path.join(destination, 'LICENSE'));
  copyFileSync(
    path.join(root, 'THIRD_PARTY_NOTICES.md'),
    path.join(destination, 'THIRD_PARTY_NOTICES.md'),
  );
  writeNativeReadme(destination, platform);

  mkdirSync(artifactDir, { recursive: true });
  const artifact = path.join(
    artifactDir,
    `FF-3MF-Converter-${version}-${platform}-native${isWindows ? '.zip' : '.tar.gz'}`,
  );
  rmSync(artifact, { force: true });
  if (isWindows) {
    run('python3', [
      '-c',
      'import shutil,sys; shutil.make_archive(sys.argv[1], "zip", root_dir=sys.argv[2], base_dir=sys.argv[3])',
      artifact.slice(0, -4),
      stageRoot,
      folderName,
    ]);
  } else {
    run('tar', ['-czf', artifact, '-C', stageRoot, folderName]);
  }
  return artifact;
}

async function main() {
  console.log(`Building FF-3MF portable executables ${version}`);
  rmSync(buildDir, { recursive: true, force: true });
  rmSync(artifactDir, { recursive: true, force: true });
  mkdirSync(buildDir, { recursive: true });

  buildProductionApp();
  const launchers = buildLaunchers();
  const artifacts = [];
  for (const platform of platforms) {
    artifacts.push(await assemble(platform, launchers));
    const electronRuntime = await ensureElectronRuntime(platform);
    artifacts.push(await assembleNative(platform, electronRuntime));
  }

  const checksums = artifacts
    .map((artifact) => `${sha256(artifact)}  ${path.basename(artifact)}`)
    .join('\n');
  writeFileSync(path.join(artifactDir, 'SHA256SUMS.txt'), `${checksums}\n`);
  console.log('\nArtifacts:');
  for (const artifact of artifacts) {
    console.log(
      `  ${path.relative(root, artifact)} (${(statSync(artifact).size / 1024 / 1024).toFixed(1)} MB)`,
    );
  }
  console.log(`  ${path.relative(root, path.join(artifactDir, 'SHA256SUMS.txt'))}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
