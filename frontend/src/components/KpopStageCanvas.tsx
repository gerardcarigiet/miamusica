'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import {
  createBeatDetector,
  ensureLivingWorldAnalyser,
  sampleLivingWorldAudio,
} from '@/lib/livingWorldAudio';
import {
  computeCoverLayout,
  getLivingWorldDpr,
  getTargetFrameIntervalMs,
} from '@/lib/webglHelpers';

type RGB = [number, number, number];

interface ShowPalette {
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  photoHue: number; // degrees for backdrop hue-rotate
}

const SHOW_PALETTES: ShowPalette[] = [
  // 0: Blackpink Cyber (Hot Pink / Electric Cyan / Magenta)
  { primary: [236, 72, 153], secondary: [34, 211, 238], accent: [217, 70, 239], photoHue: 0 },
  // 1: Electric Violet & Stage Gold
  { primary: [168, 85, 247], secondary: [250, 204, 21], accent: [232, 121, 249], photoHue: 42 },
  // 2: Laser Ice Blue & Crimson Rose
  { primary: [56, 189, 248], secondary: [244, 63, 94], accent: [224, 242, 254], photoHue: -54 },
  // 3: Cyber Mint & Hyper Magenta
  { primary: [45, 212, 191], secondary: [244, 114, 182], accent: [129, 140, 248], photoHue: -112 },
  // 4: Sunset Coral & Electric Aqua
  { primary: [251, 113, 133], secondary: [251, 146, 60], accent: [34, 211, 238], photoHue: 108 },
  // 5: Encore White-Out & Neon Sky
  { primary: [248, 250, 252], secondary: [125, 211, 252], accent: [249, 168, 212], photoHue: -18 },
];

type ShowMode = 'fan-sweep' | 'cross-x' | 'chase' | 'center-focus' | 'wave-strobe';
const SHOW_MODES: ShowMode[] = ['fan-sweep', 'cross-x', 'chase', 'center-focus', 'wave-strobe'];

// Aligned to the overhead lighting truss in kpop-stage-photo.jpg
const TRUSS_FIXTURES = [
  { nx: 0.21, ny: 0.12, baseAngle: 0.82, side: -1, role: 0 },
  { nx: 0.29, ny: 0.18, baseAngle: 0.90, side: -1, role: 1 },
  { nx: 0.36, ny: 0.23, baseAngle: 0.98, side: -1, role: 2 },
  { nx: 0.44, ny: 0.30, baseAngle: 1.08, side: -1, role: 0 },
  { nx: 0.56, ny: 0.33, baseAngle: 1.62, side: 1, role: 1 },
  { nx: 0.65, ny: 0.29, baseAngle: 2.02, side: 1, role: 2 },
  { nx: 0.79, ny: 0.20, baseAngle: 2.18, side: 1, role: 0 },
  { nx: 0.90, ny: 0.13, baseAngle: 2.32, side: 1, role: 1 },
];

// Rear stage LED rig fixtures in kpop-stage-photo.jpg
const BACK_FIXTURES = [
  { nx: 0.71, ny: 0.44, baseAngle: 1.56 },
  { nx: 0.76, ny: 0.43, baseAngle: 1.58 },
  { nx: 0.81, ny: 0.42, baseAngle: 1.60 },
  { nx: 0.86, ny: 0.40, baseAngle: 1.64 },
  { nx: 0.90, ny: 0.39, baseAngle: 1.68 },
];

interface CrowdLightstick {
  nx: number;
  ny: number;
  phase: number;
  speed: number;
  role: 0 | 1 | 2;
  size: number;
}

interface KpopStageCanvasProps {
  backdropRef?: React.RefObject<HTMLDivElement | null>;
}

function lerpRgb(cur: RGB, target: RGB, alpha: number) {
  cur[0] += (target[0] - cur[0]) * alpha;
  cur[1] += (target[1] - cur[1]) * alpha;
  cur[2] += (target[2] - cur[2]) * alpha;
}

function rgbStr(c: RGB): string {
  return `${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}`;
}

export default function KpopStageCanvas({ backdropRef }: KpopStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id ?? null);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqBands = usePlayerStore((s) => s.eqBands);
  const normalizeVolume = usePlayerStore((s) => s.normalizeVolume);
  const zenMode = useNavStore((s) => s.zenMode);

  const playingRef = useRef(isPlaying);
  const zenRef = useRef(zenMode);
  const backdropElRef = useRef(backdropRef);
  playingRef.current = isPlaying;
  zenRef.current = zenMode;
  backdropElRef.current = backdropRef;

  // Automatically attach live Web Audio AnalyserNode for same-origin library tracks
  // so the light show dances to the actual music even when EQ/ReplayGain are off.
  useEffect(() => {
    if (!isPlaying) return;
    const tryAttach = () => ensureLivingWorldAnalyser(eqEnabled, eqBands, normalizeVolume);
    tryAttach();
    const t1 = window.setTimeout(tryAttach, 250);
    const t2 = window.setTimeout(tryAttach, 900);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isPlaying, currentTrackId, eqEnabled, eqBands, normalizeVolume]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = getLivingWorldDpr(zenRef.current);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = getLivingWorldDpr(zenRef.current);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    // Arena stands + front stage barrier Bluetooth-synced lightsticks
    const sticks: CrowdLightstick[] = [
      ...Array.from({ length: 72 }).map((_, i) => ({
        nx: 0.015 + Math.random() * 0.43,
        ny: 0.30 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
        speed: 2.2 + Math.random() * 2.6,
        role: (i % 3) as 0 | 1 | 2,
        size: 1.25 + Math.random() * 1.45,
      })),
      ...Array.from({ length: 22 }).map((_, i) => ({
        nx: 0.03 + (i / 22) * 0.65 + (Math.random() - 0.5) * 0.02,
        ny: 0.665 + Math.random() * 0.025,
        phase: Math.random() * Math.PI * 2,
        speed: 2.8 + Math.random() * 2.0,
        role: (i % 3) as 0 | 1 | 2,
        size: 1.4 + Math.random() * 1.2,
      })),
    ];

    const beatDetector = createBeatDetector();

    // Dynamic DMX show state
    let paletteIdx = 0;
    let modeIdx = 0;
    let lastAppliedHue: number | null = null;
    let lastAppliedPlaying: boolean | null = null;
    const curPrimary: RGB = [...SHOW_PALETTES[0].primary];
    const curSecondary: RGB = [...SHOW_PALETTES[0].secondary];
    const curAccent: RGB = [...SHOW_PALETTES[0].accent];

    // Smooth per-fixture target angles & brightness for crisp moving-head motion
    const fixtureAngles = TRUSS_FIXTURES.map((f) => f.baseAngle);
    const fixtureTargetAngles = TRUSS_FIXTURES.map((f) => f.baseAngle);
    const fixtureGains = TRUSS_FIXTURES.map(() => 1.0);

    const applyBackdropFilter = (hue: number, playing: boolean) => {
      const el = backdropElRef.current?.current;
      if (!el || reducedMotion) return;
      if (lastAppliedHue === hue && lastAppliedPlaying === playing) return;
      lastAppliedHue = hue;
      lastAppliedPlaying = playing;
      const sat = playing ? 1.08 : 0.88;
      const bright = playing ? 1.02 : 0.94;
      el.style.filter = `hue-rotate(${hue}deg) saturate(${sat}) brightness(${bright})`;
    };

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothBass = 0.08;
    let smoothMid = 0.08;
    let smoothTreble = 0.06;
    let smoothEnergy = 0.08;

    const drawFrame = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const interval = getTargetFrameIntervalMs(zenRef.current);
      if (interval > 0 && now - lastDraw < interval) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      lastDraw = now;

      const t = (now - start) / 1000;
      const playing = playingRef.current;
      const zen = zenRef.current;

      const bands = sampleLivingWorldAudio(t, playing);
      const beat = beatDetector.update(bands, now, t, playing);

      smoothBass += (bands.bass - smoothBass) * 0.24;
      smoothMid += (bands.mid - smoothMid) * 0.18;
      smoothTreble += (bands.treble - smoothTreble) * 0.22;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.18;

      // Advance DMX show scenes & choreography on musical beats / drops
      if (playing && !reducedMotion) {
        if (beat.isDrop) {
          paletteIdx = (paletteIdx + 1 + Math.floor(Math.random() * 2)) % SHOW_PALETTES.length;
          modeIdx = (modeIdx + 1) % SHOW_MODES.length;
        } else if (beat.isBeat) {
          if (beat.beatCount % 8 === 0) {
            paletteIdx = (paletteIdx + 1) % SHOW_PALETTES.length;
          }
          if (beat.beatCount % 16 === 0) {
            modeIdx = (modeIdx + 1) % SHOW_MODES.length;
          }
        }
      }

      const targetPalette = SHOW_PALETTES[paletteIdx];
      const colorLerp = beat.isDrop ? 0.55 : playing ? 0.16 : 0.06;
      lerpRgb(curPrimary, targetPalette.primary, colorLerp);
      lerpRgb(curSecondary, targetPalette.secondary, colorLerp);
      lerpRgb(curAccent, targetPalette.accent, colorLerp);

      applyBackdropFilter(playing ? targetPalette.photoHue : 0, playing);

      const paletteStrings: [string, string, string] = [
        rgbStr(curPrimary),
        rgbStr(curSecondary),
        rgbStr(curAccent),
      ];
      const activeMode = SHOW_MODES[modeIdx];

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // Intensity scaling: tasteful behind UI cards, full stadium power in Zen mode
      const showScale = zen ? 1.0 : 0.68;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 1. Beat-Synced Blinder / Arena Haze Wash on Drops & Heavy Kicks
      if (playing && !reducedMotion && (beat.beatPulse > 0.05 || beat.dropPulse > 0.05)) {
        const flashAlpha =
          (beat.beatPulse * 0.09 + beat.dropPulse * 0.16) * showScale;
        const hx = layout.offsetX + layout.drawW * 0.54;
        const hy = layout.offsetY + layout.drawH * 0.34;
        const hr = layout.drawW * 0.58;
        const hazeGrad = ctx.createRadialGradient(hx, hy, 12, hx, hy, hr);
        hazeGrad.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha * 0.72})`);
        hazeGrad.addColorStop(0.32, `rgba(${paletteStrings[0]}, ${flashAlpha})`);
        hazeGrad.addColorStop(0.68, `rgba(${paletteStrings[1]}, ${flashAlpha * 0.45})`);
        hazeGrad.addColorStop(1, `rgba(${paletteStrings[1]}, 0)`);
        ctx.fillStyle = hazeGrad;
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Choreographed Overhead Moving-Head Concert Beams
      const baseBeamAlpha =
        (zen ? 0.11 : 0.075) +
        (playing ? smoothEnergy * 0.16 + beat.beatPulse * 0.13 + beat.dropPulse * 0.09 : 0.015);

      TRUSS_FIXTURES.forEach((tr, idx) => {
        const ox = layout.offsetX + tr.nx * layout.drawW;
        const oy = layout.offsetY + tr.ny * layout.drawH;

        // Compute target angle & dimmer gain according to active DMX choreography
        let targetAngle = tr.baseAngle;
        let targetGain = 1.0;

        if (!reducedMotion) {
          if (!playing) {
            targetAngle = tr.baseAngle + Math.sin(t * 0.42 + idx * 0.9) * 0.09;
            targetGain = 0.65;
          } else {
            const beatSign = beat.barBeat % 2 === 0 ? 1 : -1;
            switch (activeMode) {
              case 'fan-sweep': {
                const fan = Math.sin(t * 1.9 + idx * 0.55) * 0.28 + tr.side * beat.beatPulse * 0.14;
                targetAngle = tr.baseAngle + fan;
                targetGain = 0.82 + beat.beatPulse * 0.45;
                break;
              }
              case 'cross-x': {
                const crossOffset = tr.side * (beatSign > 0 ? -0.34 : 0.22);
                targetAngle = tr.baseAngle + crossOffset + Math.sin(t * 2.4 + idx) * 0.08;
                targetGain = idx % 2 === beat.barBeat % 2 ? 1.25 : 0.52;
                break;
              }
              case 'chase': {
                const isLit = (idx + beat.beatCount) % 2 === 0;
                targetAngle = tr.baseAngle + Math.sin(t * 2.1 + idx * 0.8) * 0.22;
                targetGain = isLit ? 1.35 : 0.26;
                break;
              }
              case 'center-focus': {
                // Converge toward center stage on beats 0/2, burst wide on beats 1/3
                const centerAngle = Math.atan2(
                  layout.offsetY + layout.drawH * 0.78 - oy,
                  layout.offsetX + layout.drawW * 0.56 - ox
                );
                const focusMix = beatSign > 0 ? 0.85 : 0.15;
                const wideAngle = tr.baseAngle + tr.side * 0.30;
                targetAngle = wideAngle + (centerAngle - wideAngle) * focusMix;
                targetGain = 0.85 + beat.beatPulse * 0.5;
                break;
              }
              case 'wave-strobe': {
                const activeIdx = beat.beatCount % TRUSS_FIXTURES.length;
                const dist = Math.min(
                  Math.abs(idx - activeIdx),
                  TRUSS_FIXTURES.length - Math.abs(idx - activeIdx)
                );
                targetAngle = tr.baseAngle + Math.sin(t * 3.1 + idx * 0.7) * 0.30;
                targetGain = dist === 0 ? 1.55 : dist === 1 ? 0.95 : 0.34;
                break;
              }
            }
          }
        }

        fixtureTargetAngles[idx] = targetAngle;
        const motorSpeed = playing ? 0.22 : 0.08;
        fixtureAngles[idx] += (fixtureTargetAngles[idx] - fixtureAngles[idx]) * motorSpeed;
        fixtureGains[idx] += (targetGain - fixtureGains[idx]) * 0.28;

        const angle = fixtureAngles[idx];
        const gain = fixtureGains[idx];
        // Rotate color assignment across fixtures on every 4-beat bar for dynamic color shifts
        const colorIdx = (tr.role + beat.phraseIndex) % 3;
        const beamColor = paletteStrings[colorIdx];

        const beamLen = layout.drawH * (0.84 + smoothBass * 0.10);
        const spread = 0.068 + smoothBass * 0.042 + beat.beatPulse * 0.018;
        const beamAlpha = Math.min(0.55, baseBeamAlpha * gain * showScale);

        const x1 = ox + Math.cos(angle - spread) * beamLen;
        const y1 = oy + Math.sin(angle - spread) * beamLen;
        const x2 = ox + Math.cos(angle + spread) * beamLen;
        const y2 = oy + Math.sin(angle + spread) * beamLen;

        const grad = ctx.createLinearGradient(
          ox,
          oy,
          ox + Math.cos(angle) * beamLen,
          oy + Math.sin(angle) * beamLen
        );
        grad.addColorStop(0, `rgba(255, 255, 255, ${beamAlpha * 0.85})`);
        grad.addColorStop(0.14, `rgba(${beamColor}, ${beamAlpha * 1.25})`);
        grad.addColorStop(0.58, `rgba(${beamColor}, ${beamAlpha * 0.42})`);
        grad.addColorStop(1, `rgba(${beamColor}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();

        // Crisp inner core beam for authentic stadium moving-head look
        const coreSpread = spread * 0.30;
        const cx1 = ox + Math.cos(angle - coreSpread) * beamLen * 0.82;
        const cy1 = oy + Math.sin(angle - coreSpread) * beamLen * 0.82;
        const cx2 = ox + Math.cos(angle + coreSpread) * beamLen * 0.82;
        const cy2 = oy + Math.sin(angle + coreSpread) * beamLen * 0.82;
        const coreGrad = ctx.createLinearGradient(
          ox,
          oy,
          ox + Math.cos(angle) * beamLen * 0.82,
          oy + Math.sin(angle) * beamLen * 0.82
        );
        coreGrad.addColorStop(0, `rgba(255, 255, 255, ${beamAlpha * 0.7})`);
        coreGrad.addColorStop(0.45, `rgba(${beamColor}, ${beamAlpha * 0.25})`);
        coreGrad.addColorStop(1, `rgba(${beamColor}, 0)`);
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(cx1, cy1);
        ctx.lineTo(cx2, cy2);
        ctx.closePath();
        ctx.fill();

        // Bright truss fixture lens flare
        const flareR = (13 + smoothBass * 15 + beat.beatPulse * 12) * Math.min(1.3, 0.55 + gain * 0.5);
        const flareAlpha = Math.min(0.95, (0.45 + smoothEnergy * 0.38 + beat.beatPulse * 0.28) * Math.min(1.2, gain));
        const flare = ctx.createRadialGradient(ox, oy, 1, ox, oy, flareR);
        flare.addColorStop(0, `rgba(255, 255, 255, ${flareAlpha})`);
        flare.addColorStop(0.42, `rgba(${beamColor}, ${flareAlpha * 0.55})`);
        flare.addColorStop(1, `rgba(${beamColor}, 0)`);
        ctx.fillStyle = flare;
        ctx.beginPath();
        ctx.arc(ox, oy, flareR, 0, Math.PI * 2);
        ctx.fill();
      });

      // 3. Backstage LED Rig Accent Beams & Concert Laser Fan (kicks in on vocals/synths & drops)
      const backEnergy = playing ? smoothMid * 0.7 + smoothTreble * 0.5 + beat.beatPulse * 0.45 : 0.1;
      BACK_FIXTURES.forEach((bf, idx) => {
        const bx = layout.offsetX + bf.nx * layout.drawW;
        const by = layout.offsetY + bf.ny * layout.drawH;
        const bColor = paletteStrings[(idx + beat.phraseIndex + 1) % 3];
        const bAngle =
          bf.baseAngle +
          (reducedMotion ? 0 : Math.sin(t * (playing ? 2.6 : 0.5) + idx * 1.3) * (playing ? 0.24 : 0.06));
        const bLen = layout.drawH * 0.34;
        const bSpread = 0.085 + smoothMid * 0.04;
        const bAlpha = Math.min(0.36, (0.05 + backEnergy * 0.16) * showScale);

        const grad = ctx.createLinearGradient(
          bx,
          by,
          bx + Math.cos(bAngle) * bLen,
          by + Math.sin(bAngle) * bLen
        );
        grad.addColorStop(0, `rgba(255, 255, 255, ${bAlpha * 0.9})`);
        grad.addColorStop(0.25, `rgba(${bColor}, ${bAlpha})`);
        grad.addColorStop(1, `rgba(${bColor}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(bAngle - bSpread) * bLen, by + Math.sin(bAngle - bSpread) * bLen);
        ctx.lineTo(bx + Math.cos(bAngle + bSpread) * bLen, by + Math.sin(bAngle + bSpread) * bLen);
        ctx.closePath();
        ctx.fill();
      });

      // Sharp Laser Fan on high-energy sections & beat drops
      const laserStrength =
        playing && !reducedMotion
          ? Math.max(0, (smoothEnergy - 0.24) * 1.4 + beat.dropPulse * 0.85) * showScale
          : 0;
      if (laserStrength > 0.06) {
        const laserOriginX = layout.offsetX + layout.drawW * 0.76;
        const laserOriginY = layout.offsetY + layout.drawH * 0.43;
        const laserColor = paletteStrings[(beat.phraseIndex + 2) % 3];
        const rayCount = 7;
        ctx.lineWidth = zen ? 1.8 : 1.3;

        for (let r = 0; r < rayCount; r++) {
          const norm = r / (rayCount - 1) - 0.5;
          const sweep = Math.sin(t * 2.8 + beat.phraseIndex * 0.9) * 0.22;
          const rayAngle = Math.PI * 0.92 + norm * 0.72 + sweep;
          const rayLen = layout.drawW * 0.72;
          const rx = laserOriginX + Math.cos(rayAngle) * rayLen;
          const ry = laserOriginY + Math.sin(rayAngle) * rayLen;

          const lGrad = ctx.createLinearGradient(laserOriginX, laserOriginY, rx, ry);
          const alpha = Math.min(0.45, laserStrength * 0.32);
          lGrad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
          lGrad.addColorStop(0.2, `rgba(${laserColor}, ${alpha * 0.9})`);
          lGrad.addColorStop(1, `rgba(${laserColor}, 0)`);

          ctx.strokeStyle = lGrad;
          ctx.beginPath();
          ctx.moveTo(laserOriginX, laserOriginY);
          ctx.lineTo(rx, ry);
          ctx.stroke();
        }
      }

      // 4. Glossy Obsidian Stage Floor Color Wash & Beat-Synced Specular Reflections
      const floorPulse =
        ((zen ? 0.16 : 0.11) + smoothBass * 0.18 + beat.beatPulse * 0.14 + beat.dropPulse * 0.10) *
        showScale;
      const fx = layout.offsetX + layout.drawW * 0.54;
      const fy = layout.offsetY + layout.drawH * 0.84;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, 0.27);
      const floorR = layout.drawW * 0.46;
      const floorGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, floorR);
      floorGrad.addColorStop(0, `rgba(${paletteStrings[0]}, ${floorPulse * 1.15})`);
      floorGrad.addColorStop(0.45, `rgba(${paletteStrings[1]}, ${floorPulse * 0.65})`);
      floorGrad.addColorStop(0.8, `rgba(${paletteStrings[2]}, ${floorPulse * 0.22})`);
      floorGrad.addColorStop(1, `rgba(${paletteStrings[1]}, 0)`);
      ctx.fillStyle = floorGrad;
      ctx.beginPath();
      ctx.arc(0, 0, floorR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Floor pools mirroring where the moving-head beams strike the glossy stage
      if (playing && !reducedMotion) {
        const poolY = layout.offsetY + layout.drawH * 0.82;
        for (let i = 0; i < 4; i++) {
          const tr = TRUSS_FIXTURES[i * 2];
          const angle = fixtureAngles[i * 2];
          const ox = layout.offsetX + tr.nx * layout.drawW;
          const oy = layout.offsetY + tr.ny * layout.drawH;
          const sinA = Math.sin(angle);
          if (sinA > 0.25) {
            const hitX = ox + ((poolY - oy) / sinA) * Math.cos(angle);
            const poolColor = paletteStrings[(tr.role + beat.phraseIndex) % 3];
            const poolAlpha = Math.min(0.28, (0.06 + beat.beatPulse * 0.14 + smoothBass * 0.10) * showScale);
            ctx.save();
            ctx.translate(hitX, poolY);
            ctx.scale(1, 0.22);
            const pGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, layout.drawW * 0.11);
            pGrad.addColorStop(0, `rgba(${poolColor}, ${poolAlpha})`);
            pGrad.addColorStop(1, `rgba(${poolColor}, 0)`);
            ctx.fillStyle = pGrad;
            ctx.beginPath();
            ctx.arc(0, 0, layout.drawW * 0.11, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      ctx.restore(); // end 'screen' composite

      // 5. Bluetooth-Synced Arena Crowd Lightstick Ocean (waves match active show palette!)
      const waveOffset = playing && !reducedMotion ? t * 4.5 : t * 1.4;
      for (const s of sticks) {
        const stadiumWave = Math.pow(
          0.5 + 0.5 * Math.sin(waveOffset - s.nx * 11.0 + s.phase * 0.35),
          2.0
        );
        const beatLift = playing ? beat.beatPulse * 0.38 + smoothMid * 0.22 : 0;
        const a = Math.min(
          0.95,
          (0.18 + stadiumWave * (playing ? 0.62 : 0.38) + beatLift) * (zen ? 1.0 : 0.78)
        );
        const sx = layout.offsetX + s.nx * layout.drawW;
        const sy = layout.offsetY + s.ny * layout.drawH;
        const r = s.size * (1.55 + smoothMid * 0.9 + (playing ? beat.beatPulse * 0.75 : 0));

        // Sync crowd lightstick color wave to the stage DMX palette
        const stickColor =
          s.role === 2 && beat.beatPulse > 0.45
            ? '255, 248, 255'
            : paletteStrings[(s.role + beat.phraseIndex) % 3];

        const g = ctx.createRadialGradient(sx, sy, 0.4, sx, sy, r * 2.4);
        g.addColorStop(0, `rgba(255, 255, 255, ${a * 0.9})`);
        g.addColorStop(0.35, `rgba(${stickColor}, ${a * 0.85})`);
        g.addColorStop(1, `rgba(${stickColor}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      const el = backdropElRef.current?.current;
      if (el) {
        el.style.filter = 'saturate(0.92) contrast(0.98)';
      }
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
