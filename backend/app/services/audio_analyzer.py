import json
import math
import os
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

# Krumhansl-Schmuckler key profiles (C, C#, D, D#, E, F, F#, G, G#, A, A#, B)
_MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=np.float64)
_MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=np.float64)

_NOTE_NAMES_DE = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Camelot Wheel mapping for harmonic DJ mixing
_CAMELOT_MAJOR = {
    0: "8B", 1: "3B", 2: "10B", 3: "5B", 4: "12B", 5: "7B",
    6: "2B", 7: "9B", 8: "4B", 9: "11B", 10: "6B", 11: "1B",
}
_CAMELOT_MINOR = {
    0: "5A", 1: "12A", 2: "7A", 3: "2A", 4: "9A", 5: "4A",
    6: "11A", 7: "6A", 8: "1A", 9: "8A", 10: "3A", 11: "10A",
}

TARGET_SR = 22050


def _decode_to_mono_pcm(file_path: str, sr: int = TARGET_SR) -> Optional[np.ndarray]:
    """Decode any audio file to float32 mono samples [-1, 1] via ffmpeg (or macOS afconvert)."""
    path = Path(file_path)
    if not path.exists():
        return None

    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        try:
            proc = subprocess.run(
                [
                    ffmpeg_bin,
                    "-v", "error",
                    "-i", str(path),
                    "-ac", "1",
                    "-ar", str(sr),
                    "-f", "s16le",
                    "-",
                ],
                capture_output=True,
                timeout=35,
            )
            if proc.returncode == 0 and len(proc.stdout) > 4096:
                samples = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
                return samples
        except Exception as e:
            print(f"[AudioAnalyzer] ffmpeg decode failed for {path.name}: {e}")

    # macOS native fallback (afconvert -> temp wav)
    afconvert_bin = shutil.which("afconvert")
    if afconvert_bin:
        tmp_wav = None
        try:
            fd, tmp_wav = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            proc = subprocess.run(
                [afconvert_bin, "-f", "WAVE", "-d", f"LEI16@{sr}", "-c", "1", str(path), tmp_wav],
                capture_output=True,
                timeout=35,
            )
            if proc.returncode == 0 and os.path.exists(tmp_wav):
                with wave.open(tmp_wav, "rb") as wf:
                    raw = wf.readframes(wf.getnframes())
                if len(raw) > 4096:
                    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        except Exception as e:
            print(f"[AudioAnalyzer] afconvert decode failed for {path.name}: {e}")
        finally:
            if tmp_wav and os.path.exists(tmp_wav):
                try:
                    os.remove(tmp_wav)
                except Exception:
                    pass
    return None


def _compute_waveform(samples: np.ndarray, bars: int = 80) -> List[int]:
    """Compute normalized 0..100 waveform peak envelope with `bars` bins."""
    n = len(samples)
    if n < bars:
        return [20] * bars
    chunk = n // bars
    trimmed = samples[: chunk * bars].reshape(bars, chunk)
    rms = np.sqrt(np.mean(trimmed * trimmed, axis=1))
    peak = np.max(np.abs(trimmed), axis=1)
    env = 0.65 * rms + 0.35 * peak
    mx = float(np.max(env))
    if mx <= 1e-6:
        return [10] * bars
    norm = np.clip((env / mx) * 100.0, 4.0, 100.0)
    return [int(round(v)) for v in norm]


def _compute_loudness_and_energy(samples: np.ndarray, sr: int = TARGET_SR) -> Tuple[float, float, float]:
    """Return (loudness_lufs_approx, replay_gain_db, energy_0_1)."""
    hop = 2048
    n_frames = len(samples) // hop
    if n_frames < 2:
        return -16.0, 0.0, 0.5
    frames = samples[: n_frames * hop].reshape(n_frames, hop)
    frame_rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)

    # Gate out near-silence (below -50 dB) for integrated loudness
    active = frame_rms[frame_rms > 0.003]
    if len(active) == 0:
        active = frame_rms
    mean_rms = float(np.sqrt(np.mean(active * active)))
    lufs = float(20.0 * math.log10(max(mean_rms, 1e-5)) - 0.7)
    lufs = max(-36.0, min(-2.0, round(lufs, 1)))

    # Target -14 LUFS for consistent playback
    replay_gain = max(-10.0, min(8.0, round(-14.0 - lufs, 1)))

    # Energy 0..1 combining loudness and high-percentile punch
    p90 = float(np.percentile(active, 90))
    energy = float(np.clip((p90 - 0.03) / 0.32, 0.05, 0.99))
    return lufs, replay_gain, round(energy, 3)


def _compute_bpm_and_danceability(samples: np.ndarray, sr: int = TARGET_SR) -> Tuple[float, float]:
    """Estimate BPM (65..185) and rhythmic danceability (0..1) via onset autocorrelation."""
    # Analyze up to 75 seconds from the middle of the track for speed & accuracy
    max_len = sr * 75
    if len(samples) > max_len:
        start = (len(samples) - max_len) // 2
        seg = samples[start : start + max_len]
    else:
        seg = samples

    frame_size = 1024
    hop = 512
    n_frames = (len(seg) - frame_size) // hop
    if n_frames < 120:
        return 110.0, 0.5

    # Strided frames for fast FFT onset flux
    idx = np.arange(frame_size)[None, :] + (np.arange(n_frames) * hop)[:, None]
    frames = seg[idx] * np.hanning(frame_size)[None, :]
    mag = np.abs(np.fft.rfft(frames, axis=1))

    # Positive spectral flux (onset strength)
    diff = np.maximum(0.0, mag[1:] - mag[:-1])
    onset = np.mean(diff, axis=1)
    onset = onset - np.mean(onset)
    std = float(np.std(onset))
    if std < 1e-6:
        return 110.0, 0.4
    onset = onset / std

    # Autocorrelation via FFT
    n_fft = 1 << (len(onset) * 2 - 1).bit_length()
    spec = np.fft.rfft(onset, n=n_fft)
    ac = np.fft.irfft(spec * np.conj(spec), n=n_fft)[: len(onset)]
    if ac[0] <= 1e-6:
        return 110.0, 0.4
    ac = ac / ac[0]

    fps = sr / hop
    min_lag = max(1, int(round(fps * 60.0 / 185.0)))
    max_lag = min(len(ac) - 1, int(round(fps * 60.0 / 65.0)))
    if max_lag <= min_lag:
        return 110.0, 0.5

    lags = np.arange(min_lag, max_lag + 1)
    bpms = 60.0 * fps / lags
    # Mild Gaussian prior centered at 116 BPM to avoid half/double-time errors
    prior = np.exp(-0.5 * ((np.log2(bpms / 116.0)) / 0.55) ** 2)
    scores = ac[lags] * prior

    best_idx = int(np.argmax(scores))
    best_lag = int(lags[best_idx])
    bpm = round(float(60.0 * fps / best_lag), 1)

    # Beat clarity from raw autocorrelation peak -> danceability
    raw_peak = float(np.clip(ac[best_lag], 0.0, 1.0))
    tempo_factor = 1.0 - min(abs(bpm - 118.0) / 80.0, 0.5)
    danceability = round(float(np.clip(0.25 + 0.65 * raw_peak * tempo_factor, 0.1, 0.98)), 3)
    return bpm, danceability


def _compute_key_and_brightness(samples: np.ndarray, sr: int = TARGET_SR) -> Tuple[str, str, str, float]:
    """Estimate musical key, Camelot wheel code, mode ('major'|'minor'), and brightness (0..1)."""
    max_len = sr * 45
    if len(samples) > max_len:
        start = (len(samples) - max_len) // 2
        seg = samples[start : start + max_len]
    else:
        seg = samples

    frame_size = 4096
    hop = 2048
    n_frames = (len(seg) - frame_size) // hop
    if n_frames < 4:
        return "C-Dur", "8B", "major", 0.5

    # Subsample up to 160 frames for fast chroma
    step = max(1, n_frames // 160)
    frame_starts = np.arange(0, n_frames, step) * hop
    idx = np.arange(frame_size)[None, :] + frame_starts[:, None]
    frames = seg[idx] * np.hanning(frame_size)[None, :]
    power = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    avg_power = np.mean(power, axis=0)
    freqs = np.fft.rfftfreq(frame_size, d=1.0 / sr)

    # Spectral centroid (brightness)
    total_p = float(np.sum(avg_power)) + 1e-12
    centroid = float(np.sum(freqs * avg_power) / total_p)
    brightness = round(float(np.clip((centroid - 500.0) / 3200.0, 0.05, 0.98)), 3)

    # Map musical frequencies (65 Hz .. 2500 Hz) into 12 pitch classes
    valid = (freqs >= 65.0) & (freqs <= 2500.0)
    f_valid = freqs[valid]
    p_valid = avg_power[valid]
    midi = np.round(69.0 + 12.0 * np.log2(f_valid / 440.0)).astype(int)
    pitch_class = midi % 12

    chroma = np.zeros(12, dtype=np.float64)
    for pc in range(12):
        chroma[pc] = float(np.sum(p_valid[pitch_class == pc]))

    if np.sum(chroma) <= 1e-9:
        return "C-Dur", "8B", "major", brightness

    chroma = (chroma - np.mean(chroma)) / (np.std(chroma) + 1e-9)
    maj_norm = (_MAJOR_PROFILE - np.mean(_MAJOR_PROFILE)) / np.std(_MAJOR_PROFILE)
    min_norm = (_MINOR_PROFILE - np.mean(_MINOR_PROFILE)) / np.std(_MINOR_PROFILE)

    best_score = -999.0
    best_key = "C-Dur"
    best_camelot = "8B"
    best_mode = "major"

    for root in range(12):
        shifted = np.roll(chroma, -root)
        maj_corr = float(np.dot(shifted, maj_norm))
        if maj_corr > best_score:
            best_score = maj_corr
            best_key = f"{_NOTE_NAMES_DE[root]}-Dur"
            best_camelot = _CAMELOT_MAJOR[root]
            best_mode = "major"

        min_corr = float(np.dot(shifted, min_norm))
        if min_corr > best_score:
            best_score = min_corr
            best_key = f"{_NOTE_NAMES_DE[root]}-Moll"
            best_camelot = _CAMELOT_MINOR[root]
            best_mode = "minor"

    return best_key, best_camelot, best_mode, brightness


def _classify_mood(bpm: float, energy: float, danceability: float, mode: str, brightness: float) -> Tuple[float, str]:
    """Compute valence (0..1) and human-friendly German mood label."""
    mode_boost = 0.16 if mode == "major" else -0.12
    tempo_norm = float(np.clip((bpm - 70.0) / 70.0, 0.0, 1.0))
    valence = float(np.clip(0.35 + 0.28 * brightness + 0.22 * tempo_norm + mode_boost, 0.05, 0.98))
    valence = round(valence, 3)

    if energy >= 0.72 and bpm >= 115:
        mood = "Party & Power" if danceability >= 0.55 else "Energiegeladen"
    elif energy >= 0.52 and valence >= 0.55:
        mood = "Gute Laune"
    elif energy < 0.42 and valence < 0.48:
        mood = "Melancholisch"
    elif energy < 0.48:
        mood = "Entspannt"
    else:
        mood = "Groovig"
    return valence, mood


def _compute_body_rms(samples: np.ndarray, sr: int = TARGET_SR) -> float:
    """Compute representative active-body RMS (70th percentile of non-silent 250ms windows)."""
    hop = max(1, int(sr * 0.25))
    n_win = len(samples) // hop
    if n_win < 4:
        return float(np.sqrt(np.mean(samples * samples) + 1e-12))
    frames = samples[: n_win * hop].reshape(n_win, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    active = rms[rms > 0.002]
    if len(active) == 0:
        return float(np.max(rms))
    return float(np.percentile(active, 70))


def _compute_intro_start(samples: np.ndarray, sr: int = TARGET_SR, body_rms: Optional[float] = None) -> float:
    """Detect leading silence/near-silence end (radio cue-in point) in seconds."""
    total_sec = len(samples) / float(sr)
    if total_sec < 10.0:
        return 0.0
    if body_rms is None:
        body_rms = _compute_body_rms(samples, sr)
    if body_rms < 0.005:
        return 0.0

    hop = max(1, int(sr * 0.1))  # 100ms resolution for crisp note-attack preservation
    max_scan_sec = min(15.0, total_sec * 0.15)
    head_samples = samples[: int(max_scan_sec * sr)]
    n_win = len(head_samples) // hop
    if n_win < 3:
        return 0.0

    frames = head_samples[: n_win * hop].reshape(n_win, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    threshold = max(0.005, body_rms * 0.10)  # ~ -20 dB below main body

    first_active = 0
    while first_active < n_win and rms[first_active] < threshold:
        first_active += 1

    if first_active >= n_win:
        return 0.0

    # Back off 150ms so the initial transient / breath / guitar pick is never clipped
    cue_in = max(0.0, first_active * 0.1 - 0.15)
    if cue_in < 0.25:
        return 0.0
    return round(float(cue_in), 2)


def _compute_outro_start(samples: np.ndarray, sr: int = TARGET_SR, body_rms: Optional[float] = None) -> Optional[float]:
    """Detect radio mix-out / Sweet Fade point where trailing silence or fade drops below body threshold."""
    total_sec = len(samples) / float(sr)
    if total_sec < 15.0:
        return None
    if body_rms is None:
        body_rms = _compute_body_rms(samples, sr)
    if body_rms < 0.005:
        return None

    hop = max(1, int(sr * 0.25))  # 250ms windows
    tail_sec = min(30.0, total_sec * 0.28)
    tail_start_idx = max(0, int((total_sec - tail_sec) * sr))
    tail_samples = samples[tail_start_idx:]
    n_win = len(tail_samples) // hop
    if n_win < 8:
        return None

    frames = tail_samples[: n_win * hop].reshape(n_win, hop)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    # Compare against whole-track body RMS so long quiet fade-outs / dead tails are reliably detected
    threshold = max(0.006, body_rms * 0.15)  # ~ -16.5 dB below main body

    # Walk backwards from end to find last energetic window
    last_active = n_win - 1
    while last_active > 0 and rms[last_active] < threshold:
        last_active -= 1

    fade_start = (total_sec - tail_sec) + (last_active + 1) * 0.25
    min_outro = max(total_sec * 0.72, total_sec - 28.0)
    if total_sec - fade_start >= 1.2:
        return round(float(max(min_outro, min(total_sec - 0.8, fade_start))), 2)
    return round(float(max(0.0, total_sec - 2.0)), 2)


def analyze_cue_points(file_path: str) -> Optional[Dict[str, Optional[float]]]:
    """Fast cue-in / cue-out silence analysis (11025 Hz mono) for gapless radio transitions."""
    cue_sr = 11025
    samples = _decode_to_mono_pcm(file_path, sr=cue_sr)
    if samples is None or len(samples) < cue_sr:
        return None
    body_rms = _compute_body_rms(samples, sr=cue_sr)
    intro_start = _compute_intro_start(samples, sr=cue_sr, body_rms=body_rms)
    outro_start = _compute_outro_start(samples, sr=cue_sr, body_rms=body_rms)
    return {
        "intro_start_sec": intro_start,
        "outro_start_sec": outro_start,
    }


def analyze_audio_file(file_path: str) -> Optional[Dict[str, Any]]:
    """Run full local audio analysis and return musical features dict."""
    samples = _decode_to_mono_pcm(file_path)
    if samples is None or len(samples) < TARGET_SR:
        return None

    waveform = _compute_waveform(samples, bars=80)
    lufs, replay_gain, energy = _compute_loudness_and_energy(samples)
    bpm, danceability = _compute_bpm_and_danceability(samples)
    key_name, camelot, mode, brightness = _compute_key_and_brightness(samples)
    valence, mood = _classify_mood(bpm, energy, danceability, mode, brightness)
    body_rms = _compute_body_rms(samples)
    intro_start = _compute_intro_start(samples, body_rms=body_rms)
    outro_start = _compute_outro_start(samples, body_rms=body_rms)

    return {
        "bpm": bpm,
        "musical_key": key_name,
        "camelot_key": camelot,
        "energy": energy,
        "danceability": danceability,
        "valence": valence,
        "mood_label": mood,
        "loudness_lufs": lufs,
        "replay_gain_db": replay_gain,
        "waveform_json": json.dumps(waveform),
        "intro_start_sec": intro_start,
        "outro_start_sec": outro_start,
    }


def camelot_distance(cam_a: Optional[str], cam_b: Optional[str]) -> int:
    """Return harmonic compatibility distance on the Camelot Wheel (0=exact, 1=harmonic mix)."""
    if not cam_a or not cam_b:
        return 4
    try:
        num_a, let_a = int(cam_a[:-1]), cam_a[-1].upper()
        num_b, let_b = int(cam_b[:-1]), cam_b[-1].upper()
    except Exception:
        return 4
    if num_a == num_b and let_a == let_b:
        return 0
    if num_a == num_b and let_a != let_b:
        return 1
    ring_dist = min((num_a - num_b) % 12, (num_b - num_a) % 12)
    if let_a == let_b and ring_dist == 1:
        return 1
    return ring_dist + (0 if let_a == let_b else 1)
