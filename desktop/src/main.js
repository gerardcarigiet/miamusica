const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  dialog,
  ipcMain,
  globalShortcut,
  nativeImage,
  session,
  Notification,
  shell,
  powerSaveBlocker,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const analogRecorder = require('./modules/analogRecorder');
const usbExporter = require('./modules/usbExporter');
const localAudioFx = require('./modules/localAudioFx');
const lanCast = require('./modules/lanCast');
const miniPlayer = require('./modules/miniPlayer');

const execFileAsync = promisify(execFile);

const AUDIO_EXTS = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.aiff', '.aif']);
const DIRECT_UPLOAD_AUDIO_EXTS = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg']);
const TRANSCODE_CD_AUDIO_EXTS = new Set(['.aiff', '.aif', '.aac', '.wma', '.opus', '.mp4', '.m4b', '.caf']);
const AFCONVERT_INPUT_EXTS = new Set(['.aiff', '.aif', '.aac', '.caf']);
const CD_AUDIO_EXTS = new Set([...DIRECT_UPLOAD_AUDIO_EXTS, ...TRANSCODE_CD_AUDIO_EXTS]);

let mainWindow = null;
let tray = null;
let watchInterval = null;
let isSyncing = false;
let lastSyncStatus = 'Bereit';
let sleepBlockerId = null;
const uploadedCache = new Set();

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf-8');
    return JSON.parse(raw);
  } catch {
    return { serverUrl: '', watchFolder: '' };
  }
}

function saveConfig(cfg) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf-8');
}

function isSleepBlockerActive() {
  return sleepBlockerId !== null && powerSaveBlocker.isStarted(sleepBlockerId);
}

function applySleepBlocker(enabled) {
  const want = Boolean(enabled);
  if (want) {
    if (sleepBlockerId === null || !powerSaveBlocker.isStarted(sleepBlockerId)) {
      sleepBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    }
  } else if (sleepBlockerId !== null) {
    if (powerSaveBlocker.isStarted(sleepBlockerId)) {
      powerSaveBlocker.stop(sleepBlockerId);
    }
    sleepBlockerId = null;
  }
  return isSleepBlockerActive();
}

function setSleepBlockerPreference(enabled) {
  const active = applySleepBlocker(enabled);
  const next = { ...loadConfig(), preventSleep: active };
  saveConfig(next);
  refreshAppMenu();
  refreshTrayMenu();
  return active;
}

function normalizeServerUrl(url) {
  let clean = (url || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = 'https://' + clean;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function isTrustedIpcSender(event) {
  try {
    const senderUrl = event?.senderFrame?.url || '';
    if (!senderUrl) return false;
    const setupUrl = `file://${path.join(__dirname, 'setup.html')}`;
    if (senderUrl.startsWith(setupUrl)) return true;
    const cfg = loadConfig();
    if (cfg.serverUrl) {
      const allowedOrigin = new URL(cfg.serverUrl).origin;
      const actualOrigin = new URL(senderUrl).origin;
      if (actualOrigin === allowedOrigin) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isAllowedCdSourcePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  try {
    const resolved = path.resolve(filePath);
    const ext = path.extname(resolved).toLowerCase();
    if (!CD_AUDIO_EXTS.has(ext)) return false;
    const allowedRoots = ['/Volumes', '/media', '/mnt', '/run/media'];
    return allowedRoots.some((root) => resolved.startsWith(root + path.sep));
  } catch {
    return false;
  }
}

function getFfmpegBinary() {
  const candidates =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']
      : ['ffmpeg'];
  for (const bin of candidates) {
    if (bin === 'ffmpeg' || fs.existsSync(bin)) return bin;
  }
  return 'ffmpeg';
}

function collectCdAudioFilesRecursive(dir, depth = 0, maxDepth = 6, results = [], maxFiles = 2000) {
  if (!dir || depth > maxDepth || results.length >= maxFiles || !fs.existsSync(dir)) return results;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const entry of entries) {
    if (results.length >= maxFiles) break;
    if (entry.name.startsWith('.') || entry.name.startsWith('._')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectCdAudioFilesRecursive(full, depth + 1, maxDepth, results, maxFiles);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (CD_AUDIO_EXTS.has(ext)) {
        results.push(full);
      }
    }
  }
  return results;
}

function parseFilenameMetadata(filePath, rootPath) {
  const base = path.basename(filePath, path.extname(filePath));
  const cleaned = base.replace(/^\d{1,3}\s*[-._)]\s*/, '').replace(/^\d{1,3}\s+/, '').trim();
  const relDir = path.dirname(path.relative(rootPath, filePath));
  const folderHint = relDir && relDir !== '.' ? path.basename(relDir) : '';
  const dashParts = cleaned.split(/\s+-\s+/);
  if (dashParts.length >= 2) {
    return {
      artist: dashParts[0].trim() || 'Unknown Artist',
      title: dashParts.slice(1).join(' - ').trim() || cleaned || base,
      folderHint,
    };
  }
  return {
    artist: 'Unknown Artist',
    title: cleaned || base,
    folderHint,
  };
}

async function getMacMountTable() {
  const map = new Map();
  try {
    const { stdout } = await execFileAsync('mount', [], { timeout: 3000 });
    for (const line of stdout.split('\n')) {
      const match = line.match(/^(.+?)\s+on\s+(.+?)\s+\(([^)]+)\)\s*$/);
      if (!match) continue;
      const device = match[1].trim();
      const mountPath = match[2].trim();
      const opts = match[3].split(',').map((s) => s.trim().toLowerCase());
      map.set(mountPath, { device, fsType: opts[0] || '', options: opts });
    }
  } catch {
    // ignore mount errors
  }
  return map;
}

async function isMacOpticalVolume(volPath, mountInfo) {
  const fsType = mountInfo?.fsType || '';
  if (fsType === 'cd9660' || fsType === 'udf' || fsType === 'cddafs') {
    return true;
  }
  try {
    const { stdout } = await execFileAsync('diskutil', ['info', volPath], { timeout: 3000 });
    if (/Virtual:\s*Yes/i.test(stdout) || /Protocol:\s*Disk Image/i.test(stdout)) {
      return false;
    }
    if (/Optical Media Type:\s*(?!None\b)\S+/i.test(stdout) || /Optical Device Type:\s*\S+/i.test(stdout)) {
      return true;
    }
    if (/File System Personality:\s*(ISO 9660|Joliet|UDF|CD Audio)/i.test(stdout)) {
      return true;
    }
    const isReadOnly = /Read-Only Media:\s*Yes/i.test(stdout);
    const isRemovable = /Removable Media:\s*Removable/i.test(stdout);
    const isInternal = /Device Location:\s*Internal/i.test(stdout);
    if (isReadOnly && isRemovable && !isInternal) {
      return true;
    }
    return false;
  } catch {
    // Fallback if diskutil is unavailable: treat read-only optical/hybrid mounts as potential discs
    const isReadOnlyMount = Boolean(mountInfo?.options?.includes('read-only'));
    return isReadOnlyMount && ['cd9660', 'udf', 'hfs', 'msdos'].includes(fsType);
  }
}

function isAllowedEjectMountPath(mountPath) {
  if (!mountPath || typeof mountPath !== 'string' || mountPath.startsWith('-')) return false;
  try {
    const resolved = path.resolve(mountPath);
    return path.dirname(resolved) === '/Volumes';
  } catch {
    return false;
  }
}

function collectAudioFilesRecursive(dir) {
  const results = [];
  if (!dir || !fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAudioFilesRecursive(full));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTS.has(ext)) {
        results.push(full);
      }
    }
  }
  return results;
}

async function getSessionCookieHeader(serverUrl) {
  try {
    const cookies = await session.defaultSession.cookies.get({ url: serverUrl });
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  } catch {
    return '';
  }
}

async function syncWatchFolderNow(notifyUser = false) {
  const cfg = loadConfig();
  if (!cfg.serverUrl || !cfg.watchFolder || isSyncing) return;
  if (!fs.existsSync(cfg.watchFolder)) return;

  const cookieHeader = await getSessionCookieHeader(cfg.serverUrl);
  if (!cookieHeader) {
    lastSyncStatus = 'Bitte zuerst in MiaMusica anmelden';
    refreshTrayMenu();
    return;
  }

  isSyncing = true;
  lastSyncStatus = 'Synchronisiere Ordner...';
  refreshTrayMenu();

  let uploaded = 0;
  let skipped = 0;
  try {
    const manifestRes = await fetch(`${cfg.serverUrl}/api/extras/sync-manifest`, {
      headers: { Cookie: cookieHeader },
    });
    if (!manifestRes.ok) {
      lastSyncStatus = 'Warte auf Anmeldung';
      return;
    }
    const manifest = await manifestRes.json();
    const existingNames = new Set(
      (manifest.tracks || []).map((t) => (t.filename || '').toLowerCase())
    );

    const files = collectAudioFilesRecursive(cfg.watchFolder);
    for (const filePath of files) {
      const stat = fs.statSync(filePath);
      const cacheKey = `${filePath}::${stat.size}::${stat.mtimeMs}`;
      if (uploadedCache.has(cacheKey) || existingNames.has(path.basename(filePath).toLowerCase())) {
        skipped++;
        continue;
      }

      const buf = fs.readFileSync(filePath);
      const form = new FormData();
      form.append('file', new Blob([buf]), path.basename(filePath));

      const upRes = await fetch(`${cfg.serverUrl}/api/import/file`, {
        method: 'POST',
        headers: { Cookie: cookieHeader },
        body: form,
      });

      if (upRes.ok || upRes.status === 409) {
        uploadedCache.add(cacheKey);
        if (upRes.ok) uploaded++;
        else skipped++;
      }
    }

    lastSyncStatus = `Synchron (${uploaded} neu, ${skipped} vorhanden)`;
    if (notifyUser || uploaded > 0) {
      new Notification({
        title: 'MiaMusica Sync',
        body: uploaded > 0 ? `${uploaded} neue Titel per HTTPS übertragen.` : 'Ordner ist auf dem neuesten Stand.',
      }).show();
    }
  } catch (err) {
    lastSyncStatus = `Sync-Fehler: ${err.message}`;
  } finally {
    isSyncing = false;
    refreshTrayMenu();
  }
}

function startWatchFolderLoop() {
  if (watchInterval) clearInterval(watchInterval);
  watchInterval = setInterval(() => {
    syncWatchFolderNow(false);
  }, 30000);
}

function getMacAppBundlePath() {
  if (process.platform !== 'darwin') return null;
  const idx = process.execPath.indexOf('.app/');
  if (idx !== -1) {
    return process.execPath.slice(0, idx + 4);
  }
  return '/Applications/MiaMusica.app';
}

async function setMacDefaultCdApp(mode = 'miamusica') {
  if (process.platform !== 'darwin') {
    return { ok: false, error: 'Diese Einstellung ist nur auf macOS verfügbar.' };
  }
  try {
    if (mode === 'none') {
      await execFileAsync('defaults', [
        'write',
        'com.apple.digihub',
        'com.apple.digihub.cd.music.appeared',
        '-dict',
        'action',
        '-int',
        '1',
      ]);
      try { await execFileAsync('killall', ['cfprefsd']); } catch { /* ignore */ }
      new Notification({
        title: 'MiaMusica',
        body: 'Audio-CD Autostart wurde deaktiviert (Keine Aktion).',
      }).show();
      return { ok: true, mode: 'none' };
    }
    const appPath = getMacAppBundlePath();
    await execFileAsync('defaults', [
      'write',
      'com.apple.digihub',
      'com.apple.digihub.cd.music.appeared',
      '-dict',
      'action',
      '-int',
      '5',
      'otherapp',
      '-string',
      appPath,
    ]);
    try { await execFileAsync('killall', ['cfprefsd']); } catch { /* ignore */ }
    new Notification({
      title: 'MiaMusica als CD-App aktiv',
      body: 'Beim Einlegen einer Audio-CD startet ab sofort MiaMusica statt Apple Music.',
    }).show();
    return { ok: true, mode: 'miamusica', appPath };
  } catch (err) {
    return { ok: false, error: err.message || 'Einstellung konnte nicht gespeichert werden.' };
  }
}

async function promptMacCdHandlerOnce() {
  if (process.platform !== 'darwin') return;
  const cfg = loadConfig();
  if (cfg.cdHandlerAsked) return;
  saveConfig({ ...cfg, cdHandlerAsked: true });
  try {
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Ja, als CD-App festlegen', 'Später'],
      defaultId: 0,
      cancelId: 1,
      title: 'Audio-CDs direkt mit MiaMusica öffnen?',
      message: 'Soll MiaMusica automatisch starten, wenn du eine Audio-CD einlegst (statt Apple Music)?',
      detail: 'Du kannst dies jederzeit über das MiaMusica-Menü in der Menüleiste wieder ändern.',
    });
    if (res.response === 0) {
      await setMacDefaultCdApp('miamusica');
    }
  } catch {
    // ignore
  }
}

function createTrayIcon() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="14" fill="#111827" stroke="#ec4899" stroke-width="3"/>
    <circle cx="16" cy="16" r="4" fill="#22d3ee"/>
  </svg>`;
  const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 18, height: 18 });
}

async function chooseWatchFolder() {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Musik-Ordner für automatischen HTTPS-Sync wählen',
  });
  if (!res.canceled && res.filePaths[0]) {
    const next = { ...loadConfig(), watchFolder: res.filePaths[0] };
    saveConfig(next);
    refreshTrayMenu();
    syncWatchFolderNow(true);
    return { ok: true, watchFolder: res.filePaths[0] };
  }
  return { ok: false };
}

function injectDesktopStatusBar() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cfg = loadConfig();
  const statusEscaped = JSON.stringify(lastSyncStatus || 'Bereit');
  const folderEscaped = JSON.stringify(cfg.watchFolder ? path.basename(cfg.watchFolder) : 'Kein Watch-Folder');
  const syncingFlag = isSyncing ? 'true' : 'false';
  mainWindow.webContents
    .executeJavaScript(`
      (function() {
        var existing = document.getElementById('miamusica-desktop-bar');
        if (window.location && window.location.pathname && window.location.pathname.indexOf('/signage') === 0) {
          if (existing) existing.remove();
          return;
        }
        var el = existing;
        if (!el) {
          el = document.createElement('div');
          el.id = 'miamusica-desktop-bar';
          el.style.cssText = 'position:fixed;bottom:84px;right:14px;z-index:45;display:flex;align-items:center;gap:7px;padding:4px 10px;border-radius:999px;background:rgba(14,7,27,0.82);border:1px solid rgba(34,211,238,0.32);color:#cbd5e1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;box-shadow:0 4px 14px rgba(0,0,0,0.38);backdrop-filter:blur(10px);pointer-events:none;opacity:0.88;';
          document.body.appendChild(el);
        }
        el.textContent = '';
        var dot = document.createElement('span');
        dot.style.cssText = 'width:6px;height:6px;border-radius:50%;display:inline-block;background:' + (${syncingFlag} ? '#f59e0b' : '#10b981') + ';';
        var label = document.createElement('strong');
        label.style.color = '#67e8f9';
        label.textContent = 'Desktop';
        var sep = document.createElement('span');
        sep.style.opacity = '0.55';
        sep.textContent = '·';
        var st = document.createElement('span');
        st.textContent = ${statusEscaped};
        var fld = document.createElement('span');
        fld.style.opacity = '0.5';
        fld.textContent = '(' + ${folderEscaped} + ')';
        el.append(dot, label, sep, st, fld);
      })();
    `)
    .catch(() => {});
}

function refreshTrayMenu() {
  injectDesktopStatusBar();
  if (!tray) return;
  const cfg = loadConfig();
  const menu = Menu.buildFromTemplate([
    { label: `MiaMusica · ${lastSyncStatus}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Fenster öffnen',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: cfg.watchFolder ? `Watch-Folder: ${path.basename(cfg.watchFolder)}` : 'Watch-Folder wählen...',
      click: () => chooseWatchFolder(),
    },
    {
      label: 'Jetzt synchronisieren',
      enabled: Boolean(cfg.serverUrl && cfg.watchFolder && !isSyncing),
      click: () => syncWatchFolderNow(true),
    },
    {
      label: '☀️ Ruhezustand verhindern (24/7-Modus)',
      type: 'checkbox',
      checked: isSleepBlockerActive(),
      click: (menuItem) => setSleepBlockerPreference(menuItem.checked),
    },
    { type: 'separator' },
    {
      label: 'Server-Adresse ändern...',
      click: () => {
        if (mainWindow) {
          mainWindow.loadFile(path.join(__dirname, 'setup.html'));
          mainWindow.show();
        }
      },
    },
    ...(process.platform === 'darwin'
      ? [
          {
            label: '💿 Als Standard-App für Audio-CDs setzen',
            click: () => setMacDefaultCdApp('miamusica'),
          },
          {
            label: 'CD-Autostart deaktivieren (Keine Aktion)',
            click: () => setMacDefaultCdApp('none'),
          },
        ]
      : []),
    {
      label: 'Beenden',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createWindow() {
  const cfg = loadConfig();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title: 'MiaMusica',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#0a0512',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Restrict external popups and untrusted navigations
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const setupUrl = `file://${path.join(__dirname, 'setup.html')}`;
      if (targetUrl.startsWith(setupUrl)) return;
      const activeCfg = loadConfig();
      if (activeCfg.serverUrl) {
        const allowedOrigin = new URL(activeCfg.serverUrl).origin;
        const targetOrigin = new URL(targetUrl).origin;
        if (targetOrigin === allowedOrigin) return;
      }
    } catch {
      // block on error
    }
    event.preventDefault();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    injectDesktopStatusBar();
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[Desktop] Failed to load:', code, desc);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'setup.html'));
    }
  });

  // Always clear stale HTTP/chunk cache on startup (keeps Cookies & login intact!)
  session.defaultSession.clearCache().finally(() => {
    if (cfg.serverUrl) {
      mainWindow.loadURL(cfg.serverUrl);
    } else {
      mainWindow.loadFile(path.join(__dirname, 'setup.html'));
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function registerMediaKeys() {
  const sendKey = (action) => {
    if (!mainWindow) return;
    const selector =
      action === 'playpause'
        ? 'button[data-player-action="toggle"], button[title="Abspielen"], button[title="Pausieren"], button[title="Play"], button[title="Pause"]'
        : action === 'next'
        ? 'button[data-player-action="next"], button[title="Nächster Titel"], button[title="Next"]'
        : 'button[data-player-action="prev"], button[title="Vorheriger Titel"], button[title="Prev"]';
    mainWindow.webContents.executeJavaScript(`document.querySelector('${selector}')?.click()`).catch(() => {});
  };
  globalShortcut.register('MediaPlayPause', () => sendKey('playpause'));
  globalShortcut.register('MediaNextTrack', () => sendKey('next'));
  globalShortcut.register('MediaPreviousTrack', () => sendKey('prev'));
  globalShortcut.register('CommandOrControl+Shift+M', () => {
    miniPlayer.toggleMiniPlayer(mainWindow, path.join(__dirname, 'preload.js'));
  });
  globalShortcut.register('CommandOrControl+Shift+L', () => {
    if (!mainWindow) return;
    mainWindow.webContents
      .executeJavaScript(`document.querySelector('button[title*="Favorit"], button[title*="Herzen"]')?.click()`)
      .catch(() => {});
  });
}

ipcMain.handle('get-config', (e) => {
  if (!isTrustedIpcSender(e)) return { serverUrl: '', watchFolder: '' };
  return loadConfig();
});
ipcMain.handle('save-server-url', (e, rawUrl) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisierte Anfrage.' };
  const url = normalizeServerUrl(rawUrl);
  if (!url) return { ok: false, error: 'Bitte eine gültige http(s) Server-URL eingeben.' };
  const next = { ...loadConfig(), serverUrl: url, mode: 'server' };
  saveConfig(next);
  if (mainWindow) mainWindow.loadURL(url);
  refreshTrayMenu();
  return { ok: true, serverUrl: url };
});

ipcMain.handle('start-local-mode', async (e) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisierte Anfrage.' };
  const localUrl = 'http://localhost:3000';
  try {
    const res = await fetch(localUrl, { method: 'HEAD' });
    if (res.ok || res.status < 500) {
      const next = { ...loadConfig(), serverUrl: localUrl, mode: 'local' };
      saveConfig(next);
      if (mainWindow) mainWindow.loadURL(localUrl);
      refreshTrayMenu();
      return { ok: true };
    }
  } catch {
    // local server not running yet
  }
  return {
    ok: false,
    error: 'Lokaler Modus benötigt aktuell den lokalen MiaMusica-Dienst auf Port 3000 (eingebetteter Zero-Config-Server ist der nächste Schritt!).',
  };
});

ipcMain.handle('select-watch-folder', async (e) => {
  if (!isTrustedIpcSender(e)) return { ok: false };
  return chooseWatchFolder();
});

ipcMain.handle('sync-watch-folder-now', async (e) => {
  if (!isTrustedIpcSender(e)) return { ok: false };
  await syncWatchFolderNow(true);
  return { ok: true, status: lastSyncStatus };
});

// ---------------------------------------------------------------------------
// Native Desktop Audio-CD Bridge (macOS / Linux / Windows)
// ---------------------------------------------------------------------------
async function computeMacDiscId() {
  try {
    const { stdout } = await execFileAsync('drutil', ['toc'], { timeout: 6000 });
    if (!stdout) return null;

    const toSectors = (m, s, f) => (parseInt(m, 10) * 60 + parseInt(s, 10)) * 75 + parseInt(f, 10);
    const tracks = [];
    let leadout = null;

    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      if (/lead[\s-]*out/i.test(line)) {
        const lbaMatch = line.match(/LBA[:\s]+(\d+)/i);
        if (lbaMatch) {
          leadout = parseInt(lbaMatch[1], 10) + 150;
          continue;
        }
        const msfMatch = line.match(/(\d{2}):(\d{2})[.:](\d{2})/);
        if (msfMatch) {
          leadout = toSectors(msfMatch[1], msfMatch[2], msfMatch[3]);
          continue;
        }
      }

      const trackMatch = line.match(/^(?:Track\s+)?(\d+)\s*[:.]/i);
      if (trackMatch) {
        const trackNum = parseInt(trackMatch[1], 10);
        if (trackNum >= 1 && trackNum <= 99) {
          const lbaMatch = line.match(/LBA[:\s]+(\d+)/i);
          if (lbaMatch) {
            tracks.push([trackNum, parseInt(lbaMatch[1], 10) + 150]);
            continue;
          }
          const msfMatch = line.match(/(\d{2}):(\d{2})[.:](\d{2})/);
          if (msfMatch) {
            tracks.push([trackNum, toSectors(msfMatch[1], msfMatch[2], msfMatch[3])]);
            continue;
          }
        }
      }
    }

    if (tracks.length === 0 || leadout === null) return null;
    tracks.sort((a, b) => a[0] - b[0]);

    const firstTrack = tracks[0][0];
    const lastTrack = tracks[tracks.length - 1][0];
    const offsets = new Array(100).fill(0);
    offsets[0] = leadout;
    for (const [idx, sector] of tracks) {
      if (idx >= 1 && idx <= 99) {
        offsets[idx] = sector;
      }
    }

    const sha = crypto.createHash('sha1');
    sha.update(firstTrack.toString(16).toUpperCase().padStart(2, '0'));
    sha.update(lastTrack.toString(16).toUpperCase().padStart(2, '0'));
    for (let i = 0; i < 100; i++) {
      sha.update(offsets[i].toString(16).toUpperCase().padStart(8, '0'));
    }
    return sha
      .digest('base64')
      .replace(/\+/g, '.')
      .replace(/\//g, '_')
      .replace(/=/g, '-');
  } catch {
    return null;
  }
}

async function lookupMusicBrainzDisc(discId) {
  if (!discId) return null;
  try {
    const res = await fetch(
      `https://musicbrainz.org/ws/2/discid/${encodeURIComponent(discId)}?inc=recordings+artist-credits+genres+tags&fmt=json`,
      { headers: { 'User-Agent': 'MiaMusicaDesktop/1.0 (+https://miamusica.io)' } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const release = (data.releases || [])[0];
    if (!release) return null;
    const artist =
      (release['artist-credit'] || [])
        .map((a) => `${a.name || a.artist?.name || ''}${a.joinphrase || ''}`)
        .join('')
        .trim() || 'Unknown Artist';
    const album = release.title || 'Audio CD';
    const year = (release.date || '').slice(0, 4);

    // Pick best genre from MusicBrainz genres or tags
    const genreCandidates = [
      ...(release.genres || []),
      ...(release.tags || []),
    ].sort((a, b) => (b.count || 0) - (a.count || 0));
    const rawGenre = genreCandidates[0]?.name || '';
    const genre = rawGenre
      ? rawGenre
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
      : 'Unbekannt';

    // Select the exact media matching this DiscID
    const mediaList = release.media || [];
    const media =
      mediaList.find((m) => (m.discs || []).some((d) => d.id === discId)) ||
      mediaList[0] ||
      {};
    const mbTracks = {};
    for (const [idx, t] of (media.tracks || []).entries()) {
      const num = parseInt(t.position || t.number || idx + 1, 10);
      if (num) {
        const tArtist =
          (t['artist-credit'] || t.recording?.['artist-credit'] || [])
            .map((a) => `${a.name || a.artist?.name || ''}${a.joinphrase || ''}`)
            .join('')
            .trim() || artist;
        const lenMs = t.length || t.recording?.length || 0;
        mbTracks[num] = {
          title: t.title || t.recording?.title || `Titel ${num}`,
          artist: tArtist,
          duration: lenMs ? Math.round(lenMs / 1000) : 0,
        };
      }
    }
    let coverUrl = null;
    if (release.id) {
      const candidateCover = `https://coverartarchive.org/release/${release.id}/front-500`;
      try {
        const headRes = await fetch(candidateCover, { method: 'HEAD', redirect: 'follow' });
        if (headRes.ok) {
          coverUrl = candidateCover;
        }
      } catch {
        // ignore if Cover Art Archive is unreachable or 404
      }
    }
    return { album, artist, year, genre, coverUrl, tracks: mbTracks };
  } catch {
    return null;
  }
}

async function detectCdDiscsInternal() {
  const discs = [];
  if (process.platform === 'darwin') {
    const volumesDir = '/Volumes';
    if (fs.existsSync(volumesDir)) {
      const mountTable = await getMacMountTable();
      for (const volName of fs.readdirSync(volumesDir)) {
        if (volName.startsWith('.')) continue;
        const volPath = path.join(volumesDir, volName);
        try {
          const lstat = fs.lstatSync(volPath);
          if (lstat.isSymbolicLink() || !lstat.isDirectory()) continue;

          const entries = fs.readdirSync(volPath);
          const aiffFiles = entries
            .filter((f) => /\.(aiff|aif)$/i.test(f) && !f.startsWith('._'))
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

          if (aiffFiles.length > 0) {
            const discId = await computeMacDiscId();
            const mb = await lookupMusicBrainzDisc(discId);

            const tracks = aiffFiles.map((fname, idx) => {
              const num = idx + 1;
              const mbInfo = mb?.tracks?.[num];
              const cleanName = fname.replace(/\.(aiff|aif)$/i, '').replace(/^\d+\s*/, '');
              return {
                track_number: num,
                filename: fname,
                source_path: path.join(volPath, fname),
                title: mbInfo?.title || cleanName || `Titel ${num}`,
                artist: mbInfo?.artist || mb?.artist || 'Unknown Artist',
                duration: mbInfo?.duration || 0,
              };
            });

            discs.push({
              volume_name: volName,
              mount_path: volPath,
              discid: discId,
              disc_type: 'audio',
              metadata_matched: Boolean(mb),
              album: mb?.album || volName,
              artist: mb?.artist || 'Unknown Artist',
              year: mb?.year || '',
              genre: mb?.genre || 'Unbekannt',
              cover_url: mb?.coverUrl || null,
              track_count: tracks.length,
              tracks,
            });
            continue;
          }

          // Check for Data / MP3 / FLAC / M4A optical discs (CD-R, MP3-CD, DVD)
          const mountInfo = mountTable.get(volPath);
          const isOptical = await isMacOpticalVolume(volPath, mountInfo);
          if (!isOptical) continue;

          const audioFiles = collectCdAudioFilesRecursive(volPath);
          if (audioFiles.length === 0) continue;

          const tracks = audioFiles.map((filePath, idx) => {
            const num = idx + 1;
            const parsed = parseFilenameMetadata(filePath, volPath);
            const relName = path.relative(volPath, filePath);
            return {
              track_number: num,
              filename: relName,
              source_path: filePath,
              title: parsed.title || `Titel ${num}`,
              artist: parsed.artist || 'Unknown Artist',
              duration: 0,
            };
          });

          const uniqueArtists = new Set(
            tracks.map((t) => t.artist).filter((a) => a && a !== 'Unknown Artist')
          );
          const inferredArtist = uniqueArtists.size === 1 ? [...uniqueArtists][0] : 'Unknown Artist';

          discs.push({
            volume_name: volName,
            mount_path: volPath,
            discid: null,
            disc_type: 'data',
            metadata_matched: false,
            album: volName,
            artist: inferredArtist,
            year: '',
            genre: 'Unbekannt',
            cover_url: null,
            track_count: tracks.length,
            tracks,
          });
        } catch {
          continue;
        }
      }
    }
  } else if (process.platform === 'linux') {
    const mountTable = await getMacMountTable();
    for (const [mountPath, info] of mountTable.entries()) {
      if (!['iso9660', 'udf'].includes(info.fsType)) continue;
      if (!['/media', '/run/media', '/mnt'].some((root) => mountPath.startsWith(root + '/'))) continue;
      try {
        const audioFiles = collectCdAudioFilesRecursive(mountPath);
        if (audioFiles.length === 0) continue;
        const volName = path.basename(mountPath);
        const tracks = audioFiles.map((filePath, idx) => {
          const num = idx + 1;
          const parsed = parseFilenameMetadata(filePath, mountPath);
          return {
            track_number: num,
            filename: path.relative(mountPath, filePath),
            source_path: filePath,
            title: parsed.title || `Titel ${num}`,
            artist: parsed.artist || 'Unknown Artist',
            duration: 0,
          };
        });
        discs.push({
          volume_name: volName,
          mount_path: mountPath,
          discid: null,
          disc_type: 'data',
          metadata_matched: false,
          album: volName,
          artist: 'Unknown Artist',
          year: '',
          genre: 'Unbekannt',
          cover_url: null,
          track_count: tracks.length,
          tracks,
        });
      } catch {
        continue;
      }
    }
  }

  const formats =
    process.platform === 'darwin'
      ? [
          { id: 'm4a', label: 'M4A (AAC 256 kbps)', description: 'Nativ via macOS CoreAudio (schnell & kompakt)' },
          { id: 'flac', label: 'FLAC (Verlustfrei)', description: 'Original-CD-Qualität ohne Qualitätsverlust' },
        ]
      : [{ id: 'flac', label: 'FLAC (Verlustfrei)', description: 'Original-CD-Qualität' }];

  return {
    is_docker: false,
    is_desktop: true,
    discs,
    encoders: { formats },
    format_qualities: {},
  };
}

ipcMain.handle('cd-detect', async (e) => {
  if (!isTrustedIpcSender(e)) {
    return { is_docker: false, is_desktop: true, discs: [], encoders: { formats: [] }, format_qualities: {} };
  }
  return detectCdDiscsInternal();
});

ipcMain.handle('cd-auto-rip-get', async (e) => {
  if (!isTrustedIpcSender(e)) return { enabled: false };
  const cfg = loadConfig();
  return { enabled: Boolean(cfg.cdAutoRipMode) };
});

ipcMain.handle('cd-auto-rip-set', async (e, enabled) => {
  if (!isTrustedIpcSender(e)) return { ok: false, enabled: false };
  const cfg = loadConfig();
  cfg.cdAutoRipMode = Boolean(enabled);
  saveConfig(cfg);
  return { ok: true, enabled: cfg.cdAutoRipMode };
});

ipcMain.handle('cd-search-metadata', async (e, query) => {
  if (!isTrustedIpcSender(e)) return { ok: false, releases: [] };
  const q = String(query || '').trim();
  if (q.length < 2) return { ok: true, releases: [] };
  try {
    const res = await fetch(
      `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(q)}&fmt=json&limit=6`,
      { headers: { 'User-Agent': 'MiaMusicaDesktop/1.0 (+https://miamusica.io)' } }
    );
    if (!res.ok) return { ok: false, releases: [] };
    const data = await res.json();
    const releases = (data.releases || []).map((r) => {
      const artist =
        (r['artist-credit'] || [])
          .map((a) => `${a.name || a.artist?.name || ''}${a.joinphrase || ''}`)
          .join('')
          .trim() || 'Unknown Artist';
      return {
        id: r.id,
        title: r.title || 'Unbekanntes Album',
        artist,
        year: (r.date || '').slice(0, 4),
        country: r.country || '',
        track_count: r['track-count'] || 0,
      };
    });
    return { ok: true, releases };
  } catch {
    return { ok: false, releases: [] };
  }
});

ipcMain.handle('cd-load-release', async (e, releaseId) => {
  if (!isTrustedIpcSender(e)) return { ok: false };
  const rid = String(releaseId || '').trim();
  if (!/^[0-9a-f-]{32,40}$/i.test(rid)) return { ok: false };
  try {
    const res = await fetch(
      `https://musicbrainz.org/ws/2/release/${encodeURIComponent(rid)}?inc=recordings+artist-credits+genres+tags&fmt=json`,
      { headers: { 'User-Agent': 'MiaMusicaDesktop/1.0 (+https://miamusica.io)' } }
    );
    if (!res.ok) return { ok: false };
    const release = await res.json();
    const artist =
      (release['artist-credit'] || [])
        .map((a) => `${a.name || a.artist?.name || ''}${a.joinphrase || ''}`)
        .join('')
        .trim() || 'Unknown Artist';
    const album = release.title || 'Audio CD';
    const year = (release.date || '').slice(0, 4);
    const genreCandidates = [
      ...(release.genres || []),
      ...(release.tags || []),
    ].sort((a, b) => (b.count || 0) - (a.count || 0));
    const rawGenre = genreCandidates[0]?.name || '';
    const genre = rawGenre
      ? rawGenre
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
      : 'Unbekannt';
    const media = (release.media || [])[0] || {};
    const tracks = {};
    for (const [idx, t] of (media.tracks || []).entries()) {
      const num = parseInt(t.position || t.number || idx + 1, 10);
      if (num) {
        const tArtist =
          (t['artist-credit'] || t.recording?.['artist-credit'] || [])
            .map((a) => `${a.name || a.artist?.name || ''}${a.joinphrase || ''}`)
            .join('')
            .trim() || artist;
        tracks[num] = {
          title: t.title || t.recording?.title || `Titel ${num}`,
          artist: tArtist,
        };
      }
    }
    let coverUrl = null;
    const candidateCover = `https://coverartarchive.org/release/${rid}/front-500`;
    try {
      const headRes = await fetch(candidateCover, { method: 'HEAD', redirect: 'follow' });
      if (headRes.ok) coverUrl = candidateCover;
    } catch {
      // ignore
    }
    return { ok: true, album, artist, year, genre, cover_url: coverUrl, tracks };
  } catch {
    return { ok: false };
  }
});

let cdVolumeWatcher = null;
let cdWatcherTimer = null;
let lastKnownCdMounts = new Set();

function startCdVolumeWatcher() {
  if (process.platform !== 'darwin' || !fs.existsSync('/Volumes')) return;
  const scanChanges = async () => {
    try {
      const res = await detectCdDiscsInternal();
      const discs = res?.discs || [];
      const currentMounts = new Set(discs.map((d) => d.mount_path));

      for (const disc of discs) {
        if (!lastKnownCdMounts.has(disc.mount_path)) {
          const cfg = loadConfig();
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.webContents.send('cd-inserted', {
              disc,
              autoRipEnabled: Boolean(cfg.cdAutoRipMode),
            });
          }
        }
      }
      for (const oldMount of lastKnownCdMounts) {
        if (!currentMounts.has(oldMount)) {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('cd-removed', { mount_path: oldMount });
          }
        }
      }
      lastKnownCdMounts = currentMounts;
    } catch {
      // ignore transient mount scan errors
    }
  };

  try {
    cdVolumeWatcher = fs.watch('/Volumes', () => {
      if (cdWatcherTimer) clearTimeout(cdWatcherTimer);
      cdWatcherTimer = setTimeout(scanChanges, 1500);
    });
  } catch {
    // ignore if /Volumes watcher unavailable
  }
}

ipcMain.handle('cd-rip-and-upload', async (e, payload) => {
  if (!isTrustedIpcSender(e)) {
    return { ok: false, error: 'Unautorisierte Anfrage.' };
  }
  const cfg = loadConfig();
  if (!cfg.serverUrl) {
    return { ok: false, error: 'Keine Server-URL konfiguriert.' };
  }
  const cookieHeader = await getSessionCookieHeader(cfg.serverUrl);
  if (!cookieHeader) {
    return { ok: false, error: 'Bitte zuerst in MiaMusica anmelden.' };
  }

  const tracks = payload.tracks || [];
  const fmt = payload.format === 'flac' ? 'flac' : 'm4a';
  const total = tracks.length;
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  const sendProgress = (data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('cd-rip-progress', data);
    }
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miamusica-cd-'));
  const ffmpegBin = getFfmpegBinary();
  try {
    for (let i = 0; i < total; i++) {
      const tr = tracks[i];
      const safeTitle = (tr.title || `Track ${tr.track_number}`).replace(/[\\/:*?"<>|]/g, '_');
      const srcExt = path.extname(tr.source_path || '').toLowerCase();
      const isDirectUpload = DIRECT_UPLOAD_AUDIO_EXTS.has(srcExt);
      const isAudioCdTrack = srcExt === '.aiff' || srcExt === '.aif';
      const outPath = path.join(tmpDir, `${String(tr.track_number).padStart(2, '0')} - ${safeTitle}.${fmt}`);

      try {
        if (!isAllowedCdSourcePath(tr.source_path)) {
          failed++;
          continue;
        }

        let uploadFilePath = tr.source_path;
        let uploadFilename = path.basename(tr.source_path);

        if (!isDirectUpload) {
          sendProgress({
            current: i + 1,
            total,
            title: tr.title,
            stage: 'ripping',
            percent: Math.round((i / total) * 100),
          });

          if (process.platform === 'darwin' && AFCONVERT_INPUT_EXTS.has(srcExt)) {
            const args =
              fmt === 'flac'
                ? ['-f', 'flac', '-d', 'flac', tr.source_path, outPath]
                : ['-f', 'm4af', '-d', 'aac', '-b', '256000', tr.source_path, outPath];
            await execFileAsync('/usr/bin/afconvert', args, { timeout: 120000 });
          } else {
            const ffArgs =
              fmt === 'flac'
                ? ['-y', '-i', tr.source_path, '-c:a', 'flac', outPath]
                : ['-y', '-i', tr.source_path, '-c:a', 'aac', '-b:a', '256k', outPath];
            await execFileAsync(ffmpegBin, ffArgs, { timeout: 120000 });
          }
          uploadFilePath = outPath;
          uploadFilename = path.basename(outPath);
        }

        sendProgress({
          current: i + 1,
          total,
          title: tr.title,
          stage: 'uploading',
          percent: Math.round(((i + (isDirectUpload ? 0.2 : 0.5)) / total) * 100),
        });

        const buf = fs.readFileSync(uploadFilePath);
        const form = new FormData();
        form.append('file', new Blob([buf]), uploadFilename);
        if (tr.title) form.append('title', String(tr.title));
        if (tr.artist || payload.artist) form.append('artist', String(tr.artist || payload.artist));
        if (payload.album) form.append('album', String(payload.album));
        if (payload.genre && payload.genre !== 'Unbekannt') form.append('genre', String(payload.genre));
        const parsedYear = parseInt(String(payload.year || '').slice(0, 4), 10);
        if (parsedYear >= 1900 && parsedYear <= 2100) form.append('release_year', String(parsedYear));
        if (payload.cover_url) form.append('cover_url', String(payload.cover_url));
        form.append('force_metadata', isAudioCdTrack ? 'true' : 'false');

        const upRes = await fetch(`${cfg.serverUrl}/api/import/file`, {
          method: 'POST',
          headers: { Cookie: cookieHeader },
          body: form,
        });

        if (upRes.ok) {
          uploaded++;
        } else if (upRes.status === 409) {
          skipped++;
        } else {
          failed++;
        }
      } catch (err) {
        console.error('[DesktopCD] Rip/upload error:', err);
        failed++;
      } finally {
        if (!isDirectUpload && fs.existsSync(outPath)) {
          try {
            fs.unlinkSync(outPath);
          } catch {
            // ignore
          }
        }
      }
    }

    if (payload.auto_eject && payload.mount_path && isAllowedEjectMountPath(payload.mount_path)) {
      try {
        if (process.platform === 'darwin') {
          await execFileAsync('diskutil', ['eject', '--', path.resolve(payload.mount_path)], { timeout: 15000 });
        }
      } catch {
        // ignore eject error
      }
    }

    sendProgress({ current: total, total, title: '', stage: 'done', percent: 100 });
    return { ok: true, uploaded, skipped, failed };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

ipcMain.handle('cd-eject', async (e, mountPath) => {
  if (!isTrustedIpcSender(e)) {
    return { ok: false, error: 'Unautorisierte Anfrage.' };
  }
  try {
    if (process.platform === 'darwin') {
      const targetMount = mountPath || '/Volumes/Audio CD';
      if (!isAllowedEjectMountPath(targetMount)) {
        return { ok: false, error: 'Ungültiger CD-Mount-Pfad.' };
      }
      await execFileAsync('diskutil', ['eject', '--', path.resolve(targetMount)], { timeout: 15000 });
    } else if (process.platform === 'linux') {
      await execFileAsync('eject', [], { timeout: 15000 });
    }
    return { ok: true, message: 'CD wurde ausgeworfen.' };
  } catch (err) {
    return { ok: false, error: err.message || 'CD konnte nicht ausgeworfen werden.' };
  }
});

ipcMain.handle('set-mac-cd-handler', (e, mode) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisierte Anfrage.' };
  return setMacDefaultCdApp(mode || 'miamusica');
});

function refreshAppMenu() {
  const appMenu = Menu.buildFromTemplate([
    {
      label: 'MiaMusica',
      submenu: [
        { label: 'Neu laden', accelerator: 'CmdOrCtrl+R', click: () => mainWindow && mainWindow.webContents.reloadIgnoringCache() },
        { label: '🎛️ Schwebender Mini-Player', accelerator: 'CmdOrCtrl+Shift+M', click: () => miniPlayer.toggleMiniPlayer(mainWindow, path.join(__dirname, 'preload.js')) },
        {
          label: '☀️ Ruhezustand verhindern (24/7-Modus)',
          type: 'checkbox',
          checked: isSleepBlockerActive(),
          click: (menuItem) => setSleepBlockerPreference(menuItem.checked),
        },
        { type: 'separator' },
        { label: 'Watch-Folder wählen...', click: () => chooseWatchFolder() },
        { label: 'Jetzt synchronisieren', click: () => syncWatchFolderNow(true) },
        ...(process.platform === 'darwin'
          ? [
              { type: 'separator' },
              { label: '💿 Als Standard-App für Audio-CDs setzen', click: () => setMacDefaultCdApp('miamusica') },
              { label: 'CD-Autostart deaktivieren', click: () => setMacDefaultCdApp('none') },
            ]
          : []),
        { type: 'separator' },
        { role: 'quit', label: 'Beenden' },
      ],
    },
    { role: 'editMenu' },
    { role: 'windowMenu' },
  ]);
  Menu.setApplicationMenu(appMenu);
}

app.whenReady().then(() => {
  const cfg = loadConfig();
  if (cfg.preventSleep || process.argv.includes('--prevent-sleep')) {
    applySleepBlocker(true);
  }
  // Standard macOS/Windows/Linux menu with Reload (Cmd/Ctrl+R) and Sync shortcuts
  refreshAppMenu();

  createWindow();
  tray = new Tray(createTrayIcon());
  tray.setToolTip('MiaMusica Desktop Hub');
  tray.on('double-click', () => mainWindow && mainWindow.show());
  refreshTrayMenu();
  registerMediaKeys();
  startWatchFolderLoop();
  startCdVolumeWatcher();
  setTimeout(() => promptMacCdHandlerOnce(), 3500);
});

app.on('before-quit', () => {
  app.isQuitting = true;
});

app.on('activate', () => {
  if (mainWindow) mainWindow.show();
});

app.on('will-quit', () => {
  applySleepBlocker(false);
  miniPlayer.closeMiniPlayer();
  globalShortcut.unregisterAll();
  if (watchInterval) clearInterval(watchInterval);
  if (cdVolumeWatcher) {
    try { cdVolumeWatcher.close(); } catch {}
  }
});

// ---------------------------------------------------------------------------
// Desktop Studio IPC Handlers (#1 Analog, #3 LAN Cast, #4 USB, #5 FX, #6 Mini)
// ---------------------------------------------------------------------------
async function uploadSingleFileToMiaMusica(filePath) {
  const cfg = loadConfig();
  if (!cfg.serverUrl) return { ok: false, error: 'Kein Server verbunden.' };
  const cookieHeader = await getSessionCookieHeader(cfg.serverUrl);
  if (!cookieHeader) return { ok: false, error: 'Bitte zuerst anmelden.' };
  const form = new FormData();
  const data = fs.readFileSync(filePath);
  const blob = new Blob([data]);
  form.append('file', blob, path.basename(filePath));
  const res = await fetch(`${cfg.serverUrl}/api/import/file`, {
    method: 'POST',
    headers: { Cookie: cookieHeader },
    body: form,
  });
  return { ok: res.ok, status: res.status };
}

ipcMain.handle('analog-list-inputs', async (e) => {
  if (!isTrustedIpcSender(e)) return [];
  return analogRecorder.listAudioInputs();
});

ipcMain.handle('analog-start', async (e, payload) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisiert' };
  return analogRecorder.startRecording(payload || {});
});

ipcMain.handle('analog-status', async (e) => {
  if (!isTrustedIpcSender(e)) return { recording: false };
  return analogRecorder.getRecordingStatus();
});

ipcMain.handle('analog-stop', async (e, payload) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisiert' };
  return analogRecorder.stopRecordingAndSplit({
    autoSplit: payload?.autoSplit !== false,
    uploadFn: uploadSingleFileToMiaMusica,
  });
});

ipcMain.handle('lan-discover', async (e) => {
  if (!isTrustedIpcSender(e)) return [];
  return lanCast.discoverLanSpeakers(2500);
});

ipcMain.handle('lan-cast', async (e, payload) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisiert' };
  return lanCast.castUrlToSpeaker(payload || {});
});

const approvedUsbExportDirs = new Set();

ipcMain.handle('usb-list-drives', async (e) => {
  if (!isTrustedIpcSender(e)) return [];
  const drives = usbExporter.listRemovableDrives();
  if (Array.isArray(drives)) {
    for (const d of drives) {
      if (d && typeof d.path === 'string' && d.path.trim()) {
        approvedUsbExportDirs.add(path.resolve(d.path));
      }
    }
  }
  return drives;
});

ipcMain.handle('usb-select-folder', async (e) => {
  if (!isTrustedIpcSender(e)) return { ok: false };
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'USB-Stick oder Zielordner für Auto-MP3 Export wählen',
  });
  if (!res.canceled && res.filePaths[0]) {
    const resolved = path.resolve(res.filePaths[0]);
    approvedUsbExportDirs.add(resolved);
    return { ok: true, path: resolved };
  }
  return { ok: false };
});

ipcMain.handle('usb-export', async (e, payload) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisiert' };
  const rawTarget = typeof payload?.targetDir === 'string' ? payload.targetDir.trim() : '';
  if (!rawTarget || !approvedUsbExportDirs.has(path.resolve(rawTarget))) {
    return { ok: false, error: 'Bitte wähle zuerst einen Zielordner über den Dialog aus.' };
  }
  const cfg = loadConfig();
  if (!cfg.serverUrl) return { ok: false, error: 'Kein Server verbunden.' };
  const cookieHeader = await getSessionCookieHeader(cfg.serverUrl);
  return usbExporter.exportTracksToUsb({
    targetDir: path.resolve(rawTarget),
    folderName: payload?.folderName || 'MiaMusica',
    tracks: payload?.tracks || [],
    serverUrl: cfg.serverUrl,
    cookieHeader,
    convertToMp3: payload?.convertToMp3 !== false,
    onProgress: (prog) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('usb-export-progress', prog);
      }
    },
  });
});

ipcMain.handle('audio-fx-pick-and-run', async (e, mode) => {
  if (!isTrustedIpcSender(e)) return { ok: false, error: 'Unautorisiert' };
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    title: mode === 'vinyl_restore' ? 'LP-Aufnahme zum Entknistern wählen' : 'Song für Karaoke-Stimmenfilter wählen',
    filters: [{ name: 'Audio', extensions: ['mp3', 'flac', 'm4a', 'wav', 'aiff', 'ogg'] }],
  });
  if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
  return localAudioFx.processLocalAudioFx({
    inputPath: res.filePaths[0],
    mode: mode || 'karaoke',
    uploadFn: uploadSingleFileToMiaMusica,
  });
});

ipcMain.handle('mini-player-toggle', async (e) => {
  if (!isTrustedIpcSender(e)) return { open: false };
  return miniPlayer.toggleMiniPlayer(mainWindow, path.join(__dirname, 'preload.js'));
});

ipcMain.handle('sleep-blocker-get', (e) => {
  if (!isTrustedIpcSender(e)) return { enabled: false };
  return { enabled: isSleepBlockerActive() };
});

ipcMain.handle('sleep-blocker-set', (e, enabled) => {
  if (!isTrustedIpcSender(e)) return { enabled: isSleepBlockerActive() };
  return { enabled: setSleepBlockerPreference(Boolean(enabled)) };
});

ipcMain.on('mini-player-cmd', (_e, action) => {
  if (action === 'close') {
    miniPlayer.closeMiniPlayer();
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (action === 'like') {
    mainWindow.webContents
      .executeJavaScript(`window.dispatchEvent(new CustomEvent('miamusica:mini-toggle-like'))`)
      .catch(() => {});
    return;
  }
  if (action === 'favorite') {
    mainWindow.webContents
      .executeJavaScript(`window.dispatchEvent(new CustomEvent('miamusica:mini-toggle-favorite'))`)
      .catch(() => {});
    return;
  }
  const selector =
    action === 'toggle'
      ? 'button[data-player-action="toggle"], button[title="Abspielen"], button[title="Pausieren"], button[title="Play"], button[title="Pause"]'
      : action === 'next'
      ? 'button[data-player-action="next"], button[title="Nächster Titel"], button[title="Next"]'
      : 'button[data-player-action="prev"], button[title="Vorheriger Titel"], button[title="Prev"]';
  mainWindow.webContents.executeJavaScript(`document.querySelector('${selector}')?.click()`).catch(() => {});
});
