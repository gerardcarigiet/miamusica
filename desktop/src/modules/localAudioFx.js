/**
 * MiaMusica Desktop — Local CPU Audio FX (Karaoke Vocal Remover & Vinyl LP De-Click/Denoise)
 * Runs entirely on the local Mac/PC CPU via FFmpeg without loading the server.
 */

const fs = require('fs');
const path = require('path');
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

async function processLocalAudioFx({ inputPath, mode = 'karaoke', uploadFn }) {
  if (!inputPath || !fs.existsSync(inputPath)) {
    return { ok: false, error: 'Quelldatei nicht gefunden.' };
  }
  const ffmpeg = getFfmpegBin();
  const dir = path.dirname(inputPath);
  const ext = path.extname(inputPath);
  const base = path.basename(inputPath, ext);

  let filterChain;
  let suffix;
  let outExt;
  let codecArgs;

  if (mode === 'vinyl_restore') {
    // Remove vinyl clicks/pops + broadband tape/needle hiss while preserving warmth
    filterChain = 'adeclick=w=55:o=75:t=2,afftdn=nf=-25,highpass=f=24';
    suffix = ' (LP Restored)';
    outExt = '.flac';
    codecArgs = ['-c:a', 'flac'];
  } else {
    // Karaoke mode: phase-cancel center-panned lead vocals while preserving stereo instruments & bass
    filterChain = 'stereotools=mlev=0.04:sbal=0:mode=lr>lr,equalizer=f=100:t=h:w=120:g=3';
    suffix = ' (Karaoke)';
    outExt = '.m4a';
    codecArgs = ['-c:a', 'aac', '-b:a', '256k'];
  }

  const outPath = path.join(dir, `${base}${suffix}${outExt}`);

  try {
    await execFileAsync(
      ffmpeg,
      ['-y', '-i', inputPath, '-vn', '-af', filterChain, ...codecArgs, outPath],
      { timeout: 180000 }
    );
  } catch (err) {
    return { ok: false, error: `FFmpeg-Verarbeitung fehlgeschlagen: ${err.message}` };
  }

  let uploaded = false;
  if (typeof uploadFn === 'function') {
    try {
      const res = await uploadFn(outPath);
      uploaded = Boolean(res && res.ok);
    } catch {
      uploaded = false;
    }
  }

  return { ok: true, outPath, uploaded, mode };
}

module.exports = {
  processLocalAudioFx,
};
