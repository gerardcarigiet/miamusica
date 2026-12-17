/**
 * MiaMusica Desktop — Analog Audio Recorder & Auto-Track-Splitter
 * Digitizes Vinyl LPs, Cassettes, and MiniDiscs via USB / Line-In using FFmpeg.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

let activeRecording = null;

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

async function listAudioInputs() {
  const ffmpeg = getFfmpegBin();
  const devices = [];
  try {
    if (process.platform === 'darwin') {
      const { stderr } = await execFileAsync(
        ffmpeg,
        ['-f', 'avfoundation', '-list_devices', 'true', '-i', ''],
        { timeout: 6000 }
      ).catch((err) => ({ stderr: err.stderr || '' }));
      const lines = (stderr || '').split('\n');
      let inAudio = false;
      for (const line of lines) {
        if (line.includes('AVFoundation audio devices')) {
          inAudio = true;
          continue;
        }
        if (inAudio) {
          const m = line.match(/\[(\d+)\]\s+(.+)$/);
          if (m) {
            devices.push({ id: `:${m[1]}`, name: m[2].trim() });
          }
        }
      }
    } else if (process.platform === 'win32') {
      const { stderr } = await execFileAsync(
        ffmpeg,
        ['-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
        { timeout: 6000 }
      ).catch((err) => ({ stderr: err.stderr || '' }));
      const lines = (stderr || '').split('\n');
      for (const line of lines) {
        if (line.includes('(audio)')) {
          const m = line.match(/"([^"]+)"/);
          if (m) devices.push({ id: `audio=${m[1]}`, name: m[1] });
        }
      }
    } else {
      devices.push({ id: 'default', name: 'System Standard-Audioeingang (PulseAudio)' });
    }
  } catch {
    // ignore
  }
  if (devices.length === 0) {
    devices.push({
      id: process.platform === 'darwin' ? ':0' : 'default',
      name: 'Standard-Audioeingang (Line-In / USB)',
    });
  }
  return devices;
}

function startRecording({ deviceId, albumName, artistName, denoiseLp = false }) {
  if (activeRecording) {
    return { ok: false, error: 'Es läuft bereits eine Aufnahme.' };
  }
  const ffmpeg = getFfmpegBin();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'miamusica-analog-'));
  const rawPath = path.join(workDir, 'recording.flac');

  const inputArgs =
    process.platform === 'darwin'
      ? ['-f', 'avfoundation', '-i', deviceId || ':0']
      : process.platform === 'win32'
        ? ['-f', 'dshow', '-i', deviceId || 'audio=default']
        : ['-f', 'pulse', '-i', deviceId || 'default'];

  const filterArgs = denoiseLp ? ['-af', 'adeclick,afftdn=nf=-25'] : [];

  const proc = spawn(
    ffmpeg,
    [
      '-y',
      ...inputArgs,
      ...filterArgs,
      '-ac', '2',
      '-ar', '44100',
      '-c:a', 'flac',
      rawPath,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  );

  let stderrTail = '';
  proc.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1000);
  });

  activeRecording = {
    proc,
    workDir,
    rawPath,
    startedAt: Date.now(),
    albumName: (albumName || 'LP / Analog Aufnahme').trim(),
    artistName: (artistName || 'Unbekannter Interpret').trim(),
    denoiseLp: Boolean(denoiseLp),
    getStderr: () => stderrTail,
  };

  return { ok: true, startedAt: activeRecording.startedAt };
}

async function detectSilenceSplits(ffmpeg, audioPath, silenceDb = -38, minSilenceSec = 2.0) {
  const { stderr } = await execFileAsync(
    ffmpeg,
    ['-i', audioPath, '-af', `silencedetect=noise=${silenceDb}dB:d=${minSilenceSec}`, '-f', 'null', '-'],
    { timeout: 120000 }
  ).catch((err) => ({ stderr: err.stderr || '' }));

  const splits = [];
  const durationMatch = (stderr || '').match(/Duration:\s+(\d+):(\d+):([\d.]+)/);
  const totalSec = durationMatch
    ? parseInt(durationMatch[1], 10) * 3600 + parseInt(durationMatch[2], 10) * 60 + parseFloat(durationMatch[3])
    : 0;

  let curStart = 0;
  const endMatches = [...(stderr || '').matchAll(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/g)];
  for (const m of endMatches) {
    const endSec = parseFloat(m[1]);
    const durSec = parseFloat(m[2]);
    const splitPoint = Math.max(0, endSec - durSec / 2);
    if (splitPoint - curStart >= 15) {
      splits.push({ start: curStart, end: splitPoint });
      curStart = splitPoint;
    }
  }
  if (totalSec > 0 && totalSec - curStart >= 10) {
    splits.push({ start: curStart, end: totalSec });
  }
  if (splits.length === 0 && totalSec > 0) {
    splits.push({ start: 0, end: totalSec });
  }
  return splits;
}

async function stopRecordingAndSplit({ autoSplit = true, uploadFn }) {
  if (!activeRecording) {
    return { ok: false, error: 'Keine aktive Aufnahme gefunden.' };
  }
  const rec = activeRecording;
  activeRecording = null;

  // Gracefully stop FFmpeg so FLAC headers are flushed cleanly
  await new Promise((resolve) => {
    rec.proc.once('close', resolve);
    try {
      rec.proc.stdin.write('q\n');
    } catch {
      try {
        rec.proc.kill('SIGINT');
      } catch {
        resolve();
      }
    }
    setTimeout(() => {
      try {
        rec.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      resolve();
    }, 4000);
  });

  if (!fs.existsSync(rec.rawPath) || fs.statSync(rec.rawPath).size < 4096) {
    return { ok: false, error: 'Aufnahme war leer. Prüfe Mikrofon-/Line-In-Berechtigung in macOS.' };
  }

  const ffmpeg = getFfmpegBin();
  const outputFiles = [];

  if (autoSplit) {
    const segments = await detectSilenceSplits(ffmpeg, rec.rawPath);
    if (segments.length > 1) {
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const num = String(i + 1).padStart(2, '0');
        const safeAlb = rec.albumName.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, '').trim() || 'Aufnahme';
        const outPath = path.join(rec.workDir, `${num} - ${safeAlb}.flac`);
        await execFileAsync(
          ffmpeg,
          [
            '-y',
            '-ss', seg.start.toFixed(2),
            '-to', seg.end.toFixed(2),
            '-i', rec.rawPath,
            '-metadata', `album=${rec.albumName}`,
            '-metadata', `artist=${rec.artistName}`,
            '-metadata', `title=Track ${num}`,
            '-metadata', `track=${i + 1}`,
            '-c:a', 'flac',
            outPath,
          ],
          { timeout: 120000 }
        );
        outputFiles.push(outPath);
      }
    }
  }

  if (outputFiles.length === 0) {
    const safeAlb = rec.albumName.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, '').trim() || 'Aufnahme';
    const taggedPath = path.join(rec.workDir, `${safeAlb}.flac`);
    await execFileAsync(
      ffmpeg,
      [
        '-y',
        '-i', rec.rawPath,
        '-metadata', `album=${rec.albumName}`,
        '-metadata', `artist=${rec.artistName}`,
        '-metadata', `title=${rec.albumName}`,
        '-c:a', 'copy',
        taggedPath,
      ],
      { timeout: 60000 }
    );
    outputFiles.push(taggedPath);
  }

  let uploaded = 0;
  if (typeof uploadFn === 'function') {
    for (const filePath of outputFiles) {
      try {
        const res = await uploadFn(filePath);
        if (res && res.ok) uploaded++;
      } catch {
        // continue with remaining tracks
      }
    }
  }

  return {
    ok: true,
    tracksCreated: outputFiles.length,
    uploaded,
    workDir: rec.workDir,
  };
}

function getRecordingStatus() {
  if (!activeRecording) return { recording: false };
  return {
    recording: true,
    startedAt: activeRecording.startedAt,
    elapsedSec: Math.floor((Date.now() - activeRecording.startedAt) / 1000),
    albumName: activeRecording.albumName,
  };
}

module.exports = {
  listAudioInputs,
  startRecording,
  stopRecordingAndSplit,
  getRecordingStatus,
};
