export interface LivingWorldAudioBands {
  bass: number;   // 0..1
  mid: number;    // 0..1
  treble: number; // 0..1
  energy: number; // 0..1
  live: boolean;
}

let cachedFreqData: Uint8Array<ArrayBuffer> | null = null;
let cachedAudioEl: HTMLAudioElement | null = null;

/**
 * Safely reads live audio frequency bands if an AnalyserNode is already attached
 * to the main <audio> element (same-origin / EQ / visualizer active).
 * Never calls createMediaElementSource() so CORS-less external radio streams
 * are never muted. Falls back to a smooth synthetic musical envelope when playing.
 */
export function sampleLivingWorldAudio(t: number, isPlaying: boolean): LivingWorldAudioBands {
  if (!isPlaying) {
    return {
      bass: 0.06,
      mid: 0.05,
      treble: 0.04,
      energy: 0.05,
      live: false,
    };
  }

  if (typeof document !== 'undefined') {
    if (!cachedAudioEl || !cachedAudioEl.isConnected) {
      cachedAudioEl = document.querySelector('audio');
    }
    const analyser = cachedAudioEl?.__analyserNode;
    if (analyser && analyser.frequencyBinCount > 0) {
      if (!cachedFreqData || cachedFreqData.length !== analyser.frequencyBinCount) {
        cachedFreqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      }
      analyser.getByteFrequencyData(cachedFreqData);

      const len = cachedFreqData.length;
      const bassEnd = Math.max(1, Math.floor(len * 0.12));
      const midEnd = Math.max(bassEnd + 1, Math.floor(len * 0.45));

      let bassSum = 0;
      for (let i = 0; i < bassEnd; i++) bassSum += cachedFreqData[i];
      let midSum = 0;
      for (let i = bassEnd; i < midEnd; i++) midSum += cachedFreqData[i];
      let trebleSum = 0;
      for (let i = midEnd; i < len; i++) trebleSum += cachedFreqData[i];

      const bass = bassSum / (bassEnd * 255);
      const mid = midSum / ((midEnd - bassEnd) * 255);
      const treble = trebleSum / (Math.max(1, len - midEnd) * 255);
      const energy = bass * 0.45 + mid * 0.35 + treble * 0.2;

      if (energy > 0.008) {
        return { bass, mid, treble, energy, live: true };
      }
    }
  }

  // Smooth organic synthetic musical pulse fallback (for external streams / no EQ)
  const beat = Math.pow(0.5 + 0.5 * Math.sin(t * 4.2), 2.2);
  const swell = 0.5 + 0.5 * Math.sin(t * 1.15);
  const shimmer = 0.5 + 0.5 * Math.sin(t * 6.7 + 1.1);

  const bass = 0.22 + beat * 0.48;
  const mid = 0.24 + swell * 0.34 + beat * 0.14;
  const treble = 0.18 + shimmer * 0.32;
  const energy = bass * 0.45 + mid * 0.35 + treble * 0.2;

  return { bass, mid, treble, energy, live: false };
}
