'use client';

import { useEffect, useRef, useCallback } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';

export interface AudioBands {
  bass: number;     // 0.0 - 1.0
  mid: number;      // 0.0 - 1.0
  treble: number;   // 0.0 - 1.0
  overall: number;  // 0.0 - 1.0
  frequencyData: Uint8Array;
}

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];

declare global {
  interface HTMLAudioElement {
    __audioSourceNode?: MediaElementAudioSourceNode;
    __audioContext?: AudioContext;
    __analyserNode?: AnalyserNode;
    __eqFilters?: BiquadFilterNode[];
    __compressorNode?: DynamicsCompressorNode;
    __makeupGainNode?: GainNode;
  }
}

export function applyAudioProcessing(
  audio: HTMLAudioElement | null,
  eqEnabled: boolean,
  eqBands: number[],
  normalizeVolume: boolean
) {
  if (!audio || !audio.__audioContext) return;
  const now = audio.__audioContext.currentTime;

  if (audio.__eqFilters && audio.__eqFilters.length === EQ_FREQUENCIES.length) {
    audio.__eqFilters.forEach((filter, idx) => {
      const targetGain = eqEnabled ? (eqBands[idx] ?? 0) : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.03);
    });
  }

  if (audio.__compressorNode && audio.__makeupGainNode) {
    // Prevent digital clipping when user boosts EQ bands (gentle automatic headroom attenuation)
    const maxEqBoostDb = eqEnabled ? Math.max(0, ...eqBands) : 0;
    const eqHeadroomGain = maxEqBoostDb > 0 ? Math.pow(10, (-maxEqBoostDb * 0.45) / 20) : 1.0;

    // True ReplayGain via per-track replay_gain_db (preserves audiophile dynamic range!)
    // Followed by a transparent -1 dBFS brickwall safety limiter to prevent digital clipping.
    const rawRgDb = usePlayerStore.getState().currentTrack?.replay_gain_db;
    const hasTrackRg = typeof rawRgDb === 'number' && isFinite(rawRgDb);
    const clampedRgDb = hasTrackRg ? Math.max(-12, Math.min(6, rawRgDb)) : 0;
    const replayGainLinear = normalizeVolume ? Math.pow(10, clampedRgDb / 20) : 1.0;

    audio.__makeupGainNode.gain.setTargetAtTime(replayGainLinear * eqHeadroomGain, now, 0.04);

    if (normalizeVolume || maxEqBoostDb > 0) {
      // Transparent brickwall safety limiter at -1 dBFS (does NOT squash quiet/dynamic passages)
      audio.__compressorNode.threshold.setTargetAtTime(-1, now, 0.03);
      audio.__compressorNode.knee.setTargetAtTime(0, now, 0.03);
      audio.__compressorNode.ratio.setTargetAtTime(20, now, 0.03);
      audio.__compressorNode.attack.setTargetAtTime(0.001, now, 0.03);
      audio.__compressorNode.release.setTargetAtTime(0.12, now, 0.03);
    } else {
      audio.__compressorNode.threshold.setTargetAtTime(0, now, 0.05);
      audio.__compressorNode.ratio.setTargetAtTime(1, now, 0.05);
    }
  }
}

function isIOSWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function ensureAudioGraph(
  audio: HTMLAudioElement,
  eqEnabled: boolean,
  eqBands: number[],
  normalizeVolume: boolean
) {
  // On iOS Safari / PWA, createMediaElementSource() reroutes <audio> through Web Audio's
  // AudioContext, which iOS immediately suspends when switching apps or locking the screen.
  // Keep native HTML5 <audio> playback unattached on iOS so background playback continues.
  if (isIOSWebKit()) return;

  if (!audio.__audioContext) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const source = ctx.createMediaElementSource(audio);

    // 5-band Equalizer
    const filters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.0;
      f.gain.value = eqEnabled ? (eqBands[idx] ?? 0) : 0;
      return f;
    });

    // ReplayGain / Loudness Leveling Compressor + Makeup Gain
    const compressor = ctx.createDynamicsCompressor();
    const makeupGain = ctx.createGain();

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;

    // Chain: source -> EQ filters -> ReplayGain/headroom gain -> brickwall limiter -> analyser -> destination
    let prev: AudioNode = source;
    for (const f of filters) {
      prev.connect(f);
      prev = f;
    }
    prev.connect(makeupGain);
    makeupGain.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(ctx.destination);

    audio.__audioContext = ctx;
    audio.__audioSourceNode = source;
    audio.__eqFilters = filters;
    audio.__compressorNode = compressor;
    audio.__makeupGainNode = makeupGain;
    audio.__analyserNode = analyser;
  }

  applyAudioProcessing(audio, eqEnabled, eqBands, normalizeVolume);
}

export function useAudioAnalyzer(audioRef: React.RefObject<HTMLAudioElement | null>, isPlaying: boolean) {
  const analyserRef = useRef<AnalyserNode | null>(null);
  const dataArrayRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqBands = usePlayerStore((s) => s.eqBands);
  const normalizeVolume = usePlayerStore((s) => s.normalizeVolume);
  const currentTrackRgDb = usePlayerStore((s) => s.currentTrack?.replay_gain_db);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const initAudioContext = () => {
      try {
        ensureAudioGraph(audio, eqEnabled, eqBands, normalizeVolume);

        if (audio.__audioContext && audio.__audioContext.state === 'suspended' && isPlaying) {
          audio.__audioContext.resume().catch(() => {});
        }

        analyserRef.current = audio.__analyserNode || null;
        if (analyserRef.current) {
          dataArrayRef.current = new Uint8Array(analyserRef.current.frequencyBinCount) as Uint8Array<ArrayBuffer>;
        }
      } catch (err) {
        console.warn('Web Audio API source initialization warning (falling back to synth):', err);
      }
    };

    if (isPlaying) {
      initAudioContext();
    } else if (audio.__audioContext) {
      applyAudioProcessing(audio, eqEnabled, eqBands, normalizeVolume);
    }
  }, [audioRef, isPlaying, eqEnabled, eqBands, normalizeVolume, currentTrackRgDb]);

  const getAudioData = useCallback((): AudioBands => {
    const bufferLength = 128;
    const fallbackArray = new Uint8Array(bufferLength) as Uint8Array<ArrayBuffer>;

    if (!isPlaying) {
      return { bass: 0, mid: 0, treble: 0, overall: 0, frequencyData: fallbackArray };
    }

    // Re-bind analyser seamlessly if dual-deck crossfade switched audioRef.current to the other deck
    const activeAudio = audioRef.current;
    if (activeAudio && activeAudio.__analyserNode && analyserRef.current !== activeAudio.__analyserNode) {
      analyserRef.current = activeAudio.__analyserNode;
      dataArrayRef.current = new Uint8Array(activeAudio.__analyserNode.frequencyBinCount) as Uint8Array<ArrayBuffer>;
    }

    if (analyserRef.current && dataArrayRef.current) {
      analyserRef.current.getByteFrequencyData(dataArrayRef.current);
      const data = dataArrayRef.current;
      const len = data.length;

      let sumAll = 0;
      for (let i = 0; i < len; i++) sumAll += data[i];

      if (sumAll > 0) {
        let bassSum = 0;
        const bassBins = Math.min(10, len);
        for (let i = 0; i < bassBins; i++) bassSum += data[i];

        let midSum = 0;
        const midBins = Math.min(45, len);
        for (let i = bassBins; i < midBins; i++) midSum += data[i];

        let trebleSum = 0;
        for (let i = midBins; i < len; i++) trebleSum += data[i];

        const bass = Math.min(1.0, (bassSum / bassBins) / 255);
        const mid = Math.min(1.0, (midSum / (midBins - bassBins)) / 255);
        const treble = Math.min(1.0, (trebleSum / (len - midBins)) / 255);
        const overall = Math.min(1.0, (sumAll / len) / 255);

        return { bass, mid, treble, overall, frequencyData: data };
      }
    }

    const now = Date.now() / 200;
    const bass = 0.35 + Math.sin(now * 1.5) * 0.3 + (Math.sin(now * 3.7) > 0.6 ? 0.35 : 0);
    const mid = 0.3 + Math.cos(now * 2.1) * 0.25;
    const treble = 0.25 + Math.sin(now * 4.3) * 0.2;
    const overall = (bass + mid + treble) / 3;

    for (let i = 0; i < bufferLength; i++) {
      fallbackArray[i] = Math.max(10, Math.floor(Math.sin(now + i * 0.2) * 100 + 120));
    }

    return { bass, mid, treble, overall, frequencyData: fallbackArray };
  }, [isPlaying]);

  return { getAudioData };
}
