import { ensureAudioGraph } from '@/hooks/useAudioAnalyzer';

export interface LivingWorldAudioBands {
  subBass: number; // 0..1 (kick drum range)
  bass: number;    // 0..1
  mid: number;     // 0..1
  treble: number;  // 0..1
  energy: number;  // 0..1
  live: boolean;
}

export interface BeatAnalysisState {
  isBeat: boolean;
  isDrop: boolean;
  beatPulse: number;    // 0..1 fast decay after each beat
  dropPulse: number;    // 0..1 slower decay after a big drop
  beatCount: number;
  barBeat: number;      // 0..3 within a 4-beat bar
  phraseIndex: number;  // increments every 4 beats
  energyLevel: number;  // 0..1 smoothed overall intensity
}

let cachedFreqData: Uint8Array<ArrayBuffer> | null = null;

function isSameOriginAudioSrc(el: HTMLAudioElement): boolean {
  const src = el.currentSrc || el.getAttribute('src') || '';
  if (!src) return false;
  if (src.startsWith('/') || src.startsWith('blob:') || src.startsWith('data:')) {
    return true;
  }
  try {
    const parsed = new URL(src, window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Finds the currently active <audio> element across dual-deck players.
 * Prefers a playing deck with an attached AnalyserNode, then any playing deck,
 * then any deck that already has an AnalyserNode.
 */
function findActiveAudioElement(): HTMLAudioElement | null {
  if (typeof document === 'undefined') return null;
  const elements = Array.from(document.querySelectorAll('audio'));
  if (elements.length === 0) return null;

  const playingWithAnalyser = elements.find(
    (el) => !el.paused && !el.ended && el.readyState >= 2 && Boolean(el.__analyserNode)
  );
  if (playingWithAnalyser) return playingWithAnalyser;

  const playingAny = elements.find(
    (el) => !el.paused && !el.ended && el.readyState >= 2
  );
  if (playingAny) return playingAny;

  const anyWithAnalyser = elements.find((el) => Boolean(el.__analyserNode));
  return anyWithAnalyser || elements[0];
}

/**
 * Safely attaches the Web Audio AnalyserNode to the active <audio> element
 * ONLY when it is playing a same-origin stream (e.g. /api/stream/... or blob:).
 * Never attaches to cross-origin external radio streams so they are never muted.
 */
export function ensureLivingWorldAnalyser(
  eqEnabled: boolean,
  eqBands: number[],
  normalizeVolume: boolean
): boolean {
  const el = findActiveAudioElement();
  if (!el || !isSameOriginAudioSrc(el)) return false;

  try {
    if (!el.__analyserNode) {
      ensureAudioGraph(el, eqEnabled, eqBands, normalizeVolume);
    }
    if (el.__audioContext && el.__audioContext.state === 'suspended' && !el.paused) {
      el.__audioContext.resume().catch(() => {});
    }
    return Boolean(el.__analyserNode);
  } catch {
    return false;
  }
}

/**
 * Safely reads live audio frequency bands if an AnalyserNode is attached
 * to the active <audio> element (supports dual-deck crossfade).
 * Never calls createMediaElementSource() directly so CORS-less external radio
 * streams are never muted. Falls back to a smooth synthetic musical envelope.
 */
export function sampleLivingWorldAudio(t: number, isPlaying: boolean): LivingWorldAudioBands {
  if (!isPlaying) {
    return {
      subBass: 0.05,
      bass: 0.06,
      mid: 0.05,
      treble: 0.04,
      energy: 0.05,
      live: false,
    };
  }

  const activeAudio = findActiveAudioElement();
  const analyser = activeAudio?.__analyserNode;
  if (analyser && analyser.frequencyBinCount > 0) {
    if (!cachedFreqData || cachedFreqData.length !== analyser.frequencyBinCount) {
      cachedFreqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    analyser.getByteFrequencyData(cachedFreqData);

    const len = cachedFreqData.length;
    const subEnd = Math.max(2, Math.floor(len * 0.045));
    const bassEnd = Math.max(subEnd + 1, Math.floor(len * 0.12));
    const midEnd = Math.max(bassEnd + 1, Math.floor(len * 0.45));

    let subSum = 0;
    for (let i = 0; i < subEnd; i++) subSum += cachedFreqData[i];
    let bassSum = 0;
    for (let i = 0; i < bassEnd; i++) bassSum += cachedFreqData[i];
    let midSum = 0;
    for (let i = bassEnd; i < midEnd; i++) midSum += cachedFreqData[i];
    let trebleSum = 0;
    for (let i = midEnd; i < len; i++) trebleSum += cachedFreqData[i];

    const subBass = subSum / (subEnd * 255);
    const bass = bassSum / (bassEnd * 255);
    const mid = midSum / ((midEnd - bassEnd) * 255);
    const treble = trebleSum / (Math.max(1, len - midEnd) * 255);
    const energy = bass * 0.45 + mid * 0.35 + treble * 0.2;

    if (energy > 0.008) {
      return { subBass, bass, mid, treble, energy, live: true };
    }
  }

  // Smooth organic synthetic musical pulse fallback (~124 BPM for external streams / no CORS)
  const beatPhase = (t * (124 / 60)) % 1;
  const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.2), 2.0);
  const swell = 0.5 + 0.5 * Math.sin(t * 1.15);
  const shimmer = 0.5 + 0.5 * Math.sin(t * 6.7 + 1.1);

  const subBass = 0.16 + kick * 0.72;
  const bass = 0.20 + kick * 0.58;
  const mid = 0.24 + swell * 0.34 + kick * 0.14;
  const treble = 0.18 + shimmer * 0.32;
  const energy = bass * 0.45 + mid * 0.35 + treble * 0.2;

  return { subBass, bass, mid, treble, energy, live: false };
}

/**
 * Lightweight real-time beat & drop detector driven by Web Audio FFT bands.
 * Adapts dynamically to quiet verses vs. loud K-Pop choruses using a rolling average.
 */
export function createBeatDetector() {
  const historySize = 42;
  const kickHistory = new Float32Array(historySize);
  let historyIdx = 0;
  let historyFilled = 0;

  let prevKick = 0;
  let lastBeatMs = 0;
  let lastDropMs = 0;
  let beatCount = 0;
  let beatPulse = 0;
  let dropPulse = 0;
  let energyLevel = 0.08;
  let lastSynthBeatIdx = -1;

  return {
    update(bands: LivingWorldAudioBands, nowMs: number, tSec: number, isPlaying: boolean): BeatAnalysisState {
      // Smooth exponential decay of pulses
      beatPulse *= 0.84;
      dropPulse *= 0.91;

      if (!isPlaying) {
        energyLevel += (0.06 - energyLevel) * 0.08;
        return {
          isBeat: false,
          isDrop: false,
          beatPulse,
          dropPulse,
          beatCount,
          barBeat: beatCount % 4,
          phraseIndex: Math.floor(beatCount / 4),
          energyLevel,
        };
      }

      energyLevel += (bands.energy - energyLevel) * 0.12;
      let isBeat = false;
      let isDrop = false;

      if (bands.live) {
        const kick = bands.subBass * 0.65 + bands.bass * 0.35;
        let sum = 0;
        const count = Math.max(1, historyFilled);
        for (let i = 0; i < count; i++) sum += kickHistory[i];
        const avgKick = sum / count;

        // Rising edge onset check with adaptive threshold
        const delta = kick - prevKick;
        const threshold = Math.max(0.22, avgKick * 1.24 + 0.045);
        const cooldownOk = nowMs - lastBeatMs > 230;

        if (cooldownOk && kick > threshold && delta > 0.015) {
          isBeat = true;
          lastBeatMs = nowMs;
          beatCount += 1;
          beatPulse = Math.min(1, 0.72 + (kick - avgKick) * 1.4);

          const isStrongPeak =
            nowMs - lastDropMs > 1800 &&
            kick > Math.max(0.54, avgKick * 1.42) &&
            bands.energy > 0.34;
          if (isStrongPeak) {
            isDrop = true;
            lastDropMs = nowMs;
            dropPulse = 1.0;
          }
        }

        kickHistory[historyIdx] = kick;
        historyIdx = (historyIdx + 1) % historySize;
        if (historyFilled < historySize) historyFilled += 1;
        prevKick = kick;
      } else {
        // Synthetic fallback beat clock at 124 BPM (for CORS-less external radio)
        const synthIdx = Math.floor(tSec * (124 / 60));
        if (synthIdx !== lastSynthBeatIdx) {
          lastSynthBeatIdx = synthIdx;
          isBeat = true;
          beatCount += 1;
          beatPulse = 0.85;
          if (beatCount % 16 === 0) {
            isDrop = true;
            dropPulse = 0.85;
          }
        }
      }

      return {
        isBeat,
        isDrop,
        beatPulse,
        dropPulse,
        beatCount,
        barBeat: beatCount % 4,
        phraseIndex: Math.floor(beatCount / 4),
        energyLevel,
      };
    },
  };
}
