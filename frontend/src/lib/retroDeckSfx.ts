'use client';

/**
 * Lightweight standalone Web Audio synthesizer for Retro Deck tactile SFX
 * (Cassette fast-forward/rewind motor + tape whine, mechanical key clunk,
 * and CD optical pickup seek).
 *
 * IMPORTANT: Never attaches to any <audio> element (no createMediaElementSource),
 * so iOS background music playback is 100% unaffected.
 */

let sfxCtx: AudioContext | null = null;

function getSfxContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sfxCtx || sfxCtx.state === 'closed') {
      sfxCtx = new AudioCtx();
    }
    if (sfxCtx.state === 'suspended') {
      sfxCtx.resume().catch(() => {});
    }
    return sfxCtx;
  } catch {
    return null;
  }
}

/**
 * Crisp mechanical plastic key clunk (like pressing PLAY / STOP / FF on an 80s tape deck).
 */
export function playMechanicalClick(heavy = false): void {
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    // Short filtered noise burst for plastic snap
    const bufLen = Math.floor(ctx.sampleRate * (heavy ? 0.045 : 0.025));
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      const env = Math.exp(-i / (bufLen * 0.25));
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 750 : 1200, now);
    filter.Q.setValueAtTime(2.2, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.22 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.045 : 0.025));

    // Subtle low thud
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(heavy ? 165 : 220, now);
    thud.frequency.exponentialRampToValueAtTime(55, now + 0.035);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(heavy ? 0.18 : 0.1, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    thud.connect(thudGain);
    thudGain.connect(ctx.destination);

    noise.start(now);
    thud.start(now);
    thud.stop(now + 0.04);
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Authentic cassette fast-forward / rewind sound:
 * mechanical start clunk -> high-speed motor whir + fluttering tape squeak + magnetic hiss -> stop clunk.
 */
export function playCassetteSeekSound(direction: 'ff' | 'rew', durationMs = 440): void {
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    playMechanicalClick(true);

    const now = ctx.currentTime + 0.02;
    const dur = Math.max(0.22, Math.min(1.0, durationMs / 1000));

    // 1. High-speed motor & tape-head whine (chirpy swept oscillator with flutter LFO)
    const motorOsc = ctx.createOscillator();
    motorOsc.type = 'sawtooth';
    const startFreq = direction === 'ff' ? 880 : 1950;
    const peakFreq = direction === 'ff' ? 2350 : 1120;
    const endFreq = direction === 'ff' ? 1650 : 780;
    motorOsc.frequency.setValueAtTime(startFreq, now);
    motorOsc.frequency.exponentialRampToValueAtTime(peakFreq, now + dur * 0.45);
    motorOsc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);

    // Rapid flutter LFO (~32 Hz) for authentic spinning reel wobble
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(direction === 'ff' ? 34 : 28, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(140, now);
    lfo.connect(lfoGain);
    lfoGain.connect(motorOsc.frequency);

    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'bandpass';
    motorFilter.frequency.setValueAtTime(direction === 'ff' ? 2100 : 1650, now);
    motorFilter.Q.setValueAtTime(3.2, now);

    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(0.001, now);
    motorGain.gain.linearRampToValueAtTime(0.085, now + 0.05);
    motorGain.gain.setValueAtTime(0.075, now + dur - 0.06);
    motorGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    motorOsc.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(ctx.destination);

    // 2. Magnetic tape friction hiss (bandpass-filtered noise)
    const hissLen = Math.floor(ctx.sampleRate * dur);
    const hissBuf = ctx.createBuffer(1, hissLen, ctx.sampleRate);
    const hissData = hissBuf.getChannelData(0);
    for (let i = 0; i < hissLen; i++) {
      hissData[i] = Math.random() * 2 - 1;
    }
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = hissBuf;

    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.setValueAtTime(3600, now);
    hissFilter.Q.setValueAtTime(1.4, now);

    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now);
    hissGain.gain.linearRampToValueAtTime(0.09, now + 0.04);
    hissGain.gain.setValueAtTime(0.08, now + dur - 0.05);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    hissSrc.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(ctx.destination);

    // 3. Subtle reel-clicking pulse
    const reelOsc = ctx.createOscillator();
    reelOsc.type = 'square';
    reelOsc.frequency.setValueAtTime(direction === 'ff' ? 140 : 115, now);
    reelOsc.frequency.linearRampToValueAtTime(direction === 'ff' ? 210 : 165, now + dur);
    const reelFilter = ctx.createBiquadFilter();
    reelFilter.type = 'lowpass';
    reelFilter.frequency.setValueAtTime(420, now);
    const reelGain = ctx.createGain();
    reelGain.gain.setValueAtTime(0.035, now);
    reelGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    reelOsc.connect(reelFilter);
    reelFilter.connect(reelGain);
    reelGain.connect(ctx.destination);

    motorOsc.start(now);
    lfo.start(now);
    hissSrc.start(now);
    reelOsc.start(now);

    motorOsc.stop(now + dur + 0.01);
    lfo.stop(now + dur + 0.01);
    reelOsc.stop(now + dur + 0.01);

    // Stop clunk at the end of wind
    window.setTimeout(() => {
      playMechanicalClick(false);
    }, Math.round(dur * 1000) + 15);
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Subtle CD-Player optical laser seek & disc spin-up sound.
 */
export function playCdSeekSound(): void {
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.24);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Warm vinyl turntable needle-drop thump + gentle nostalgic surface crackle (~380ms).
 */
export function playVinylDropSound(): void {
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // 1. Soft low-frequency cartridge touchdown thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(115, now);
    thump.frequency.exponentialRampToValueAtTime(38, now + 0.085);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.18, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.1);

    // 2. Subtle warm vinyl surface hiss + 3-4 tiny dust pops
    const dur = 0.38;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((Math.PI * i) / len);
      let sample = (Math.random() * 2 - 1) * 0.035 * env;
      // Occasional tiny nostalgic vinyl crackle impulse
      if (Math.random() < 0.0012) {
        sample += (Math.random() > 0.5 ? 1 : -1) * 0.45 * env;
      }
      data[i] = sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(0.9, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now + 0.02);
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Iconic crisp iPod Classic Click-Wheel piezo tick (~12ms).
 */
export function playIpodClickSound(): void {
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2600, now);
    osc.frequency.exponentialRampToValueAtTime(1100, now + 0.012);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.014);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.015);
  } catch {
    // ignore Web Audio errors
  }
}

/**
 * Heavy Wurlitzer / Rock-Ola mechanical jukebox selector relay clunk.
 */
export function playJukeboxClunkSound(): void {
  playMechanicalClick(true);
  const ctx = getSfxContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + 0.055;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.06);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // ignore Web Audio errors
  }
}
