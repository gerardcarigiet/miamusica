/**
 * MiaMusica Desktop — 1-Click USB-Stick / SD-Card Exporter
 * Exports playlists or tracks as universal 320k MP3s for car stereos & kids' MP3 players.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function getFfmpegBin() {
  const candidates =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']
      : ['ffmpeg'];
  for (const bin of candidates) {
    if (bin === 'ffmpeg' || fs.existsSync(bin)) return bin;
  }
  return 'ffmpeg';
}

function listRemovableDrives() {
  const drives = [];
  try {
    if (process.platform === 'darwin' && fs.existsSync('/Volumes')) {
      for (const name of fs.readdirSync('/Volumes')) {
        if (name.startsWith('.') || name === 'Macintosh HD' || name === 'Recovery' || name === 'Preboot') continue;
        const fullPath = path.join('/Volumes', name);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isDirectory()) {
            // Skip Audio CDs (read-only .aiff discs)
            const entries = fs.readdirSync(fullPath);
            if (entries.some((f) => f.toLowerCase().endsWith('.aiff') && f.includes('Audio Track'))) continue;
            drives.push({ name, path: fullPath });
          }
        } catch {
          // ignore unreadable mounts
        }
      }
    } else if (process.platform === 'linux') {
      const user = os.userInfo().username;
      for (const base of [`/media/${user}`, `/run/media/${user}`, '/mnt']) {
        if (!fs.existsSync(base)) continue;
        for (const name of fs.readdirSync(base)) {
          drives.push({ name, path: path.join(base, name) });
        }
      }
    }
  } catch {
    // ignore
  }
  return drives;
}

function sanitizeFilename(raw) {
  return (raw || 'Track')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

async function exportTracksToUsb({
  targetDir,
  folderName,
  tracks,
  serverUrl,
  cookieHeader,
  convertToMp3 = true,
  onProgress,
}) {
  if (!targetDir || !fs.existsSync(targetDir)) {
    return { ok: false, error: 'Zielordner / USB-Stick nicht gefunden.' };
  }
  const destDir = path.join(targetDir, sanitizeFilename(folderName || 'MiaMusica'));
  fs.mkdirSync(destDir, { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miamusica-usb-'));
  const ffmpeg = getFfmpegBin();
  let exported = 0;
  let failed = 0;

  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    const num = String(i + 1).padStart(2, '0');
    const baseName = sanitizeFilename(`${num} - ${tr.artist || 'Unknown'} - ${tr.title || 'Track'}`);
    if (typeof onProgress === 'function') {
      onProgress({ current: i + 1, total: tracks.length, title: tr.title });
    }
    try {
      const streamUrl = `${serverUrl.replace(/\/$/, '')}/api/stream/${tr.id}`;
      const res = await fetch(streamUrl, {
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const rawExt = String(tr.file_format || 'm4a').toLowerCase().replace(/^\./, '');
      const srcExt = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : 'm4a';
      const tmpSrc = path.join(tmpDir, `src_${i}.${srcExt}`);
      fs.writeFileSync(tmpSrc, buf);

      if (convertToMp3 && srcExt !== 'mp3') {
        const outMp3 = path.join(destDir, `${baseName}.mp3`);
        await execFileAsync(
          ffmpeg,
          [
            '-y',
            '-i', tmpSrc,
            '-vn',
            '-c:a', 'libmp3lame',
            '-b:a', '320k',
            '-metadata', `title=${tr.title || ''}`,
            '-metadata', `artist=${tr.artist || ''}`,
            '-metadata', `album=${tr.album || ''}`,
            outMp3,
          ],
          { timeout: 90000 }
        );
      } else {
        fs.copyFileSync(tmpSrc, path.join(destDir, `${baseName}.${srcExt}`));
      }
      try { fs.unlinkSync(tmpSrc); } catch { /* ignore */ }
      exported++;
    } catch {
      failed++;
    }
  }

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }

  return {
    ok: true,
    exported,
    failed,
    destDir,
  };
}

module.exports = {
  listRemovableDrives,
  exportTracksToUsb,
};
