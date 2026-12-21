'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { createBeatDetector, sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import {
  computeCoverLayout,
  getLivingWorldDpr,
  getTargetFrameIntervalMs,
} from '@/lib/webglHelpers';

// Pixel-aligned coordinates in teen-dj-photo.jpg (16:9, bg-bottom)
const LEFT_JOG = { nx: 0.448, ny: 0.700 };
const RIGHT_JOG = { nx: 0.672, ny: 0.638 };
const LEFT_SCREEN = { nx: 0.402, ny: 0.664 };
const RIGHT_SCREEN = { nx: 0.618, ny: 0.618 };
const MIXER_CENTER = { nx: 0.552, ny: 0.662 };

// Left floorstanding tower speaker (foreground) & right studio monitor (by brick pillar)
const LEFT_TOWER_WOOFERS = [
  { nx: 0.034, ny: 0.705, rScale: 0.068 },
  { nx: 0.036, ny: 0.855, rScale: 0.082 },
];
const RIGHT_MONITOR = { nx: 0.638, ny: 0.562, rScale: 0.042 };

// Left & right CDJ cue/play/hot-cue RGB LED pads
const LEFT_PADS = [
  { nx: 0.376, ny: 0.715, baseColor: [34, 211, 238] },
  { nx: 0.391, ny: 0.724, baseColor: [249, 115, 22] },
  { nx: 0.406, ny: 0.733, baseColor: [52, 211, 153] },
  { nx: 0.421, ny: 0.742, baseColor: [236, 72, 153] },
];
const RIGHT_PADS = [
  { nx: 0.648, ny: 0.654, baseColor: [168, 85, 247] },
  { nx: 0.664, ny: 0.661, baseColor: [56, 189, 248] },
  { nx: 0.680, ny: 0.668, baseColor: [250, 204, 21] },
  { nx: 0.696, ny: 0.674, baseColor: [236, 72, 153] },
];

// Gentle loft room ambient light palette (Philips-Hue style slow transitions)
const ROOM_PALETTE: ReadonlyArray<[number, number, number]> = [
  [255, 178, 88],  // Warm Studio Amber
  [56, 189, 248],  // Electric Cyan
  [236, 72, 153],  // Loft Neon Magenta
  [139, 92, 246],  // Deep Midnight Violet
  [251, 113, 133], // Sunset Coral
];

function lerpColor(a: [number, number, number], b: [number, number, number], f: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

function sampleRoomColor(t: number, phaseOffset = 0): [number, number, number] {
  const cycleSpeed = 0.085; // ~12s per color mood, smooth & non-jarring
  const pos = ((t * cycleSpeed + phaseOffset) % ROOM_PALETTE.length + ROOM_PALETTE.length) % ROOM_PALETTE.length;
  const idx = Math.floor(pos);
  const nextIdx = (idx + 1) % ROOM_PALETTE.length;
  const frac = pos - idx;
  const smooth = frac * frac * (3 - 2 * frac);
  return lerpColor(ROOM_PALETTE[idx], ROOM_PALETTE[nextIdx], smooth);
}

interface LoftRain {
  nx: number;
  ny: number;
  speed: number;
  len: number;
  alpha: number;
}

interface BassWave {
  nx: number;
  ny: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: [number, number, number];
}

export default function TeenDjCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const zenMode = useNavStore((s) => s.zenMode);
  const playingRef = useRef(isPlaying);
  const zenRef = useRef(zenMode);
  playingRef.current = isPlaying;
  zenRef.current = zenMode;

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

    const rain: LoftRain[] = Array.from({ length: 40 }).map(() => ({
      nx: 0.01 + Math.random() * 0.54,
      ny: Math.random() * 0.64,
      speed: 0.0025 + Math.random() * 0.0045,
      len: 0.012 + Math.random() * 0.018,
      alpha: 0.08 + Math.random() * 0.13,
    }));

    const bassWaves: BassWave[] = [];
    const beatDetector = createBeatDetector();

    let rafId = 0;
    let stopped = false;
    const start = performance.now();
    let lastDraw = 0;
    let lastWaveMs = 0;
    let smoothSub = 0.08;
    let smoothBass = 0.08;
    let smoothMid = 0.08;
    let smoothTreble = 0.08;

    const drawFrame = (now: number) => {
      if (stopped) return;
      if (document.hidden) {
        rafId = 0;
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

      smoothSub += (bands.subBass - smoothSub) * 0.24;
      smoothBass += (bands.bass - smoothBass) * 0.20;
      smoothMid += (bands.mid - smoothMid) * 0.18;
      smoothTreble += (bands.treble - smoothTreble) * 0.18;

      const primaryRgb = sampleRoomColor(t, 0);
      const accentRgb = sampleRoomColor(t, 2.2);
      const primaryCss = `${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}`;
      const accentCss = `${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}`;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);
      const toX = (nx: number) => layout.offsetX + nx * layout.drawW;
      const toY = (ny: number) => layout.offsetY + ny * layout.drawH;

      // 1. Midnight Rain Trickling Down the Loft Window
      for (const r of rain) {
        if (!reducedMotion) {
          r.ny += r.speed;
          if (r.ny > 0.65) {
            r.ny = 0.0;
            r.nx = 0.01 + Math.random() * 0.54;
          }
        }
        const rx = toX(r.nx);
        const ry = toY(r.ny);
        ctx.strokeStyle = `rgba(185, 215, 250, ${r.alpha})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 1.2, ry + r.len * layout.drawH);
        ctx.stroke();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 2. Gentle Color-Shifting Loft Room Ambient Lighting (Walnut Panel LED Strip + Brick Wash + Desk Reflection)
      const roomBoost = (zen ? 1.28 : 0.95) * (0.78 + (playing ? smoothBass * 0.45 + beat.beatPulse * 0.28 : 0.08 * Math.sin(t * 0.9)));

      // 2a. Walnut acoustic slat panel top & bottom Philips-Hue LED strip glow
      const stripTopY = toY(0.165);
      const stripBotY = toY(0.595);
      const stripLeftX = toX(0.69);
      const stripRightX = toX(1.0);
      const stripGradTop = ctx.createLinearGradient(stripLeftX, stripTopY - layout.drawH * 0.14, stripLeftX, stripTopY + layout.drawH * 0.16);
      stripGradTop.addColorStop(0, `rgba(${primaryCss}, 0)`);
      stripGradTop.addColorStop(0.52, `rgba(${primaryCss}, ${Math.min(0.42, 0.20 * roomBoost)})`);
      stripGradTop.addColorStop(1, `rgba(${primaryCss}, 0)`);
      ctx.fillStyle = stripGradTop;
      ctx.fillRect(stripLeftX - layout.drawW * 0.05, stripTopY - layout.drawH * 0.14, stripRightX - stripLeftX + layout.drawW * 0.08, layout.drawH * 0.30);

      const stripGradBot = ctx.createLinearGradient(stripLeftX, stripBotY - layout.drawH * 0.12, stripLeftX, stripBotY + layout.drawH * 0.18);
      stripGradBot.addColorStop(0, `rgba(${accentCss}, 0)`);
      stripGradBot.addColorStop(0.48, `rgba(${accentCss}, ${Math.min(0.38, 0.18 * roomBoost)})`);
      stripGradBot.addColorStop(1, `rgba(${accentCss}, 0)`);
      ctx.fillStyle = stripGradBot;
      ctx.fillRect(stripLeftX - layout.drawW * 0.05, stripBotY - layout.drawH * 0.12, stripRightX - stripLeftX + layout.drawW * 0.08, layout.drawH * 0.30);

      // 2b. Soft room color wash over right wall & brick pillar
      const wallX = toX(0.84);
      const wallY = toY(0.36);
      const wallR = layout.drawH * 0.52;
      const wallGrad = ctx.createRadialGradient(wallX, wallY, 10, wallX, wallY, wallR);
      wallGrad.addColorStop(0, `rgba(${primaryCss}, ${Math.min(0.28, 0.13 * roomBoost)})`);
      wallGrad.addColorStop(0.55, `rgba(${accentCss}, ${Math.min(0.16, 0.07 * roomBoost)})`);
      wallGrad.addColorStop(1, `rgba(${accentCss}, 0)`);
      ctx.fillStyle = wallGrad;
      ctx.beginPath();
      ctx.arc(wallX, wallY, wallR, 0, Math.PI * 2);
      ctx.fill();

      // 2c. Secondary ambient spill onto the loft brick pillar & DJ table surface
      const deskX = toX(0.56);
      const deskY = toY(0.76);
      const deskR = layout.drawH * 0.34;
      const deskGrad = ctx.createRadialGradient(deskX, deskY, 8, deskX, deskY, deskR);
      deskGrad.addColorStop(0, `rgba(${accentCss}, ${Math.min(0.22, 0.09 * roomBoost)})`);
      deskGrad.addColorStop(0.6, `rgba(${primaryCss}, ${Math.min(0.11, 0.045 * roomBoost)})`);
      deskGrad.addColorStop(1, `rgba(${primaryCss}, 0)`);
      ctx.fillStyle = deskGrad;
      ctx.beginPath();
      ctx.arc(deskX, deskY, deskR, 0, Math.PI * 2);
      ctx.fill();

      // 3. Thumping Speakers (Left Tower Speaker + Right Studio Monitor + Expanding Bass Shockwaves)
      const bassKick = playing ? Math.min(1, smoothSub * 0.85 + smoothBass * 0.45 + beat.beatPulse * 0.55) : 0.06;

      if (playing && !reducedMotion && (beat.isBeat || bassKick > 0.62) && now - lastWaveMs > 240) {
        lastWaveMs = now;
        const w = LEFT_TOWER_WOOFERS[beat.beatCount % LEFT_TOWER_WOOFERS.length];
        bassWaves.push({
          nx: w.nx,
          ny: w.ny,
          radius: layout.drawH * 0.035,
          maxRadius: layout.drawH * (0.20 + bassKick * 0.14),
          alpha: Math.min(0.55, 0.24 + bassKick * 0.32),
          color: beat.barBeat % 2 === 0 ? primaryRgb : accentRgb,
        });
        if (bassWaves.length > 8) bassWaves.shift();
      }

      // 3a. Left Tower Speaker pulsing woofer cones (visible bass excursion glow)
      for (const woofer of LEFT_TOWER_WOOFERS) {
        const sx = toX(woofer.nx);
        const sy = toY(woofer.ny);
        const excursion = 1 + bassKick * 0.28;
        const r = layout.drawH * woofer.rScale * excursion;

        const spGrad = ctx.createRadialGradient(sx, sy, r * 0.12, sx, sy, r);
        spGrad.addColorStop(0, `rgba(${primaryCss}, ${0.34 * bassKick + 0.04})`);
        spGrad.addColorStop(0.55, `rgba(${accentCss}, ${0.18 * bassKick})`);
        spGrad.addColorStop(1, `rgba(${accentCss}, 0)`);
        ctx.fillStyle = spGrad;
        ctx.beginPath();
        ctx.ellipse(sx, sy, r * 0.72, r, 0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp speaker cone rim ring expanding on bass kick
        if (playing && bassKick > 0.18) {
          ctx.strokeStyle = `rgba(${primaryCss}, ${Math.min(0.65, bassKick * 0.55)})`;
          ctx.lineWidth = 1.5 + bassKick * 1.4;
          ctx.beginPath();
          ctx.ellipse(sx, sy, r * 0.48, r * 0.64, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 3b. Right Studio Monitor thump + power LED
      {
        const rx = toX(RIGHT_MONITOR.nx);
        const ry = toY(RIGHT_MONITOR.ny);
        const mr = layout.drawH * RIGHT_MONITOR.rScale * (1 + bassKick * 0.26);
        const monGrad = ctx.createRadialGradient(rx, ry, 2, rx, ry, mr);
        monGrad.addColorStop(0, `rgba(${accentCss}, ${0.34 * bassKick + 0.05})`);
        monGrad.addColorStop(0.65, `rgba(${primaryCss}, ${0.14 * bassKick})`);
        monGrad.addColorStop(1, `rgba(${primaryCss}, 0)`);
        ctx.fillStyle = monGrad;
        ctx.beginPath();
        ctx.arc(rx, ry, mr, 0, Math.PI * 2);
        ctx.fill();

        // Tiny glowing white/cyan monitor LED
        ctx.fillStyle = playing
          ? `rgba(125, 211, 252, ${0.55 + beat.beatPulse * 0.45})`
          : 'rgba(148, 163, 184, 0.35)';
        ctx.beginPath();
        ctx.arc(rx, ry - layout.drawH * 0.036, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3c. Expanding sub-bass pressure rings radiating from the tower speaker
      for (let i = bassWaves.length - 1; i >= 0; i--) {
        const wave = bassWaves[i];
        wave.radius += (wave.maxRadius - wave.radius) * 0.11 + 1.4;
        wave.alpha *= 0.91;
        if (wave.alpha < 0.015 || wave.radius >= wave.maxRadius) {
          bassWaves.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(${wave.color[0]}, ${wave.color[1]}, ${wave.color[2]}, ${wave.alpha})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(toX(wave.nx), toY(wave.ny), wave.radius * 0.72, wave.radius, 0, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
      }

      // 4. Dynamic Blinking DJ Console (CDJ Jog Wheels + Screens + RGB Pads + 4-Channel Mixer VU)
      // 4a. Rotating LED Jog-Wheel Rings (Left & Right CDJ)
      const decks = [
        { ...LEFT_JOG, color: '56, 189, 248', boost: smoothBass, rScale: 0.084, dir: 1 },
        { ...RIGHT_JOG, color: '236, 72, 153', boost: smoothMid, rScale: 0.072, dir: -1 },
      ];
      for (const d of decks) {
        const dx = toX(d.nx);
        const dy = toY(d.ny);
        const pulse = 0.45 + (playing ? d.boost * 0.72 + beat.beatPulse * 0.45 : 0.12 * Math.sin(t * 1.6));
        const rad = layout.drawH * d.rScale;

        ctx.save();
        ctx.translate(dx, dy);
        ctx.scale(1, 0.42);

        const grad = ctx.createRadialGradient(0, 0, rad * 0.25, 0, 0, rad);
        grad.addColorStop(0, `rgba(${d.color}, ${0.38 * pulse})`);
        grad.addColorStop(0.62, `rgba(${d.color}, ${0.20 * pulse})`);
        grad.addColorStop(1, `rgba(${d.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();

        // Spinning CDJ platter position marker arc
        if (playing) {
          const angle = t * 2.8 * d.dir;
          ctx.strokeStyle = `rgba(${d.color}, ${Math.min(0.95, 0.55 + beat.beatPulse * 0.4)})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.62, angle, angle + 1.15);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4b. CDJ Waveform Screen Glow
      for (const scr of [
        { ...LEFT_SCREEN, color: '56, 189, 248' },
        { ...RIGHT_SCREEN, color: '168, 85, 247' },
      ]) {
        const sx = toX(scr.nx);
        const sy = toY(scr.ny);
        const sr = layout.drawH * 0.048;
        const flick = playing ? 0.22 + smoothTreble * 0.28 + beat.beatPulse * 0.18 : 0.10;
        const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, sr);
        sg.addColorStop(0, `rgba(${scr.color}, ${flick})`);
        sg.addColorStop(1, `rgba(${scr.color}, 0)`);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(sx, sy, sr * 1.2, sr * 0.55, -0.15, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4c. Blinking RGB Performance / Cue / Play Pads on Both CDJs
      const renderPads = (pads: typeof LEFT_PADS, offset: number) => {
        pads.forEach((pad, idx) => {
          const px = toX(pad.nx);
          const py = toY(pad.ny);
          const isStepLit = playing && ((beat.barBeat + offset) % pads.length === idx);
          const glow = playing
            ? isStepLit
              ? 0.92
              : 0.26 + smoothMid * 0.30
            : 0.20 + 0.10 * Math.sin(t * 2.0 + idx);
          const r = layout.drawH * (isStepLit ? 0.022 : 0.014);
          const col = `${pad.baseColor[0]}, ${pad.baseColor[1]}, ${pad.baseColor[2]}`;
          const pg = ctx.createRadialGradient(px, py, 0.5, px, py, r);
          pg.addColorStop(0, `rgba(255, 255, 255, ${glow * 0.85})`);
          pg.addColorStop(0.35, `rgba(${col}, ${glow})`);
          pg.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        });
      };
      renderPads(LEFT_PADS, 0);
      renderPads(RIGHT_PADS, 2);

      // 4d. 4-Channel DJ Mixer Live LED VU-Meter Columns (Green -> Amber -> Red Peaks)
      const channelLevels = playing
        ? [
            Math.min(1, smoothBass * 1.05 + beat.beatPulse * 0.35),
            Math.min(1, smoothMid * 1.05 + beat.beatPulse * 0.25),
            Math.min(1, smoothTreble * 1.15 + beat.beatPulse * 0.2),
            Math.min(1, (smoothBass + smoothMid) * 0.65 + beat.beatPulse * 0.3),
          ]
        : [0.14, 0.18, 0.12, 0.16];

      const mxBase = toX(MIXER_CENTER.nx);
      const myBase = toY(MIXER_CENTER.ny);
      const colSpacing = layout.drawW * 0.015;
      const segStep = layout.drawH * 0.0055;
      const segments = 6;

      channelLevels.forEach((lvl, ch) => {
        const cx = mxBase + (ch - 1.5) * colSpacing;
        const litCount = Math.max(1, Math.round(lvl * segments));
        for (let s = 0; s < litCount; s++) {
          const sy = myBase + layout.drawH * 0.014 - s * segStep;
          const segColor =
            s >= 5 ? '244, 63, 94' : s >= 3 ? '250, 204, 21' : '52, 211, 153';
          const ledR = layout.drawH * 0.009;
          const lg = ctx.createRadialGradient(cx, sy, 0.5, cx, sy, ledR);
          lg.addColorStop(0, `rgba(255, 255, 255, 0.85)`);
          lg.addColorStop(0.4, `rgba(${segColor}, 0.85)`);
          lg.addColorStop(1, `rgba(${segColor}, 0)`);
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.arc(cx, sy, ledR, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Soft warm mixer master glow underneath VU meters
      const vuPulse = 0.35 + (playing ? smoothMid * 0.45 + smoothTreble * 0.35 + beat.beatPulse * 0.3 : 0.08);
      const vuR = layout.drawH * 0.095;
      const vuGrad = ctx.createRadialGradient(mxBase, myBase, 2, mxBase, myBase, vuR);
      vuGrad.addColorStop(0, `rgba(255, 200, 96, ${0.30 * vuPulse})`);
      vuGrad.addColorStop(0.5, `rgba(${primaryCss}, ${0.14 * vuPulse})`);
      vuGrad.addColorStop(1, `rgba(${primaryCss}, 0)`);
      ctx.fillStyle = vuGrad;
      ctx.beginPath();
      ctx.arc(mxBase, myBase, vuR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!reducedMotion && !rafId && !stopped) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    rafId = requestAnimationFrame(drawFrame);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
