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

interface DiscoPalette {
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  photoHue: number;
}

const DISCO_PALETTES: DiscoPalette[] = [
  // 0: Classic Modern Neon (Electric Cyan / Hot Pink / Ultraviolet)
  { primary: [34, 211, 238], secondary: [236, 72, 153], accent: [168, 85, 247], photoHue: 0 },
  // 1: Cyber Mint & Hyper Magenta
  { primary: [45, 212, 191], secondary: [244, 63, 94], accent: [192, 132, 252], photoHue: -48 },
  // 2: Electric Violet & Neon Gold
  { primary: [168, 85, 247], secondary: [250, 204, 21], accent: [56, 189, 248], photoHue: 52 },
  // 3: Miami Laser Pink & Ice Blue
  { primary: [244, 114, 182], secondary: [56, 189, 248], accent: [248, 250, 252], photoHue: -102 },
  // 4: Sunset Coral & Electric Aqua
  { primary: [251, 113, 133], secondary: [34, 211, 238], accent: [251, 146, 60], photoHue: 108 },
];

// Overhead LED ring fixtures aligned to roller-disco-photo.jpg
const RING_SPOTS = [
  { nx: 0.49, ny: 0.11, baseAngle: 2.15, side: -1, role: 0 },
  { nx: 0.55, ny: 0.04, baseAngle: 1.82, side: -1, role: 1 },
  { nx: 0.72, ny: 0.04, baseAngle: 1.32, side: 1, role: 2 },
  { nx: 0.77, ny: 0.11, baseAngle: 1.05, side: 1, role: 0 },
];

// Foreground quad roller-skate glowing LED wheels in roller-disco-photo.jpg
const SKATE_WHEELS = [
  { nx: 0.724, ny: 0.845, role: 0 },
  { nx: 0.785, ny: 0.870, role: 0 },
  { nx: 0.828, ny: 0.858, role: 1 },
];

// Chrome disco ball center in roller-disco-photo.jpg
const BALL_NX = 0.632;
const BALL_NY = 0.210;

interface MirrorDot {
  orbitY: number;     // vertical lane 0.15..0.95
  phase: number;      // initial horizontal phase 0..2PI
  speed: number;      // drift speed multiplier
  size: number;       // base dot radius
  role: 0 | 1 | 2;
  onFloor: boolean;   // stretched ellipse when projected on glossy floor
}

interface BallSparkle {
  dx: number; // -1..1 normalized offset inside ball radius
  dy: number;
  phase: number;
  speed: number;
}

interface RollerDiscoCanvasProps {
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

export default function RollerDiscoCanvas({ backdropRef }: RollerDiscoCanvasProps) {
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

  // Automatically attach live Web Audio AnalyserNode for same-origin tracks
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

    // Sweeping mirror-ball light dots across rink floor & upper walls
    const mirrorDots: MirrorDot[] = Array.from({ length: 78 }).map((_, i) => {
      const onFloor = i < 46;
      return {
        orbitY: onFloor ? 0.62 + Math.random() * 0.34 : 0.16 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
        speed: 0.42 + Math.random() * 0.38,
        size: onFloor ? 3.2 + Math.random() * 4.5 : 2.0 + Math.random() * 3.0,
        role: (i % 3) as 0 | 1 | 2,
        onFloor,
      };
    });

    // Specular sparkles across the chrome mirror ball itself
    const ballSparkles: BallSparkle[] = Array.from({ length: 24 }).map(() => {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 0.86;
      return {
        dx: Math.cos(a) * r,
        dy: Math.sin(a) * r,
        phase: Math.random() * Math.PI * 2,
        speed: 2.4 + Math.random() * 4.2,
      };
    });

    const beatDetector = createBeatDetector();
    let paletteIdx = 0;
    let lastAppliedHue: number | null = null;
    let lastAppliedPlaying: boolean | null = null;
    const curPrimary: RGB = [...DISCO_PALETTES[0].primary];
    const curSecondary: RGB = [...DISCO_PALETTES[0].secondary];
    const curAccent: RGB = [...DISCO_PALETTES[0].accent];

    const spotAngles = RING_SPOTS.map((s) => s.baseAngle);
    let ballSpin = 0;

    const applyBackdropFilter = (hue: number, playing: boolean) => {
      const el = backdropElRef.current?.current;
      if (!el || reducedMotion) return;
      if (lastAppliedHue === hue && lastAppliedPlaying === playing) return;
      lastAppliedHue = hue;
      lastAppliedPlaying = playing;
      const sat = playing ? 1.1 : 0.9;
      const bright = playing ? 1.02 : 0.94;
      el.style.filter = `hue-rotate(${hue}deg) saturate(${sat}) brightness(${bright})`;
    };

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let prevNow = start;
    let smoothBass = 0.08;
    let smoothMid = 0.08;
    let smoothTreble = 0.06;
    let smoothEnergy = 0.08;

    const drawFrame = (now: number) => {
      if (document.hidden) {
        prevNow = now;
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const interval = getTargetFrameIntervalMs(zenRef.current);
      if (interval > 0 && now - lastDraw < interval) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;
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

      if (playing && !reducedMotion) {
        if (beat.isDrop) {
          paletteIdx = (paletteIdx + 1) % DISCO_PALETTES.length;
        } else if (beat.isBeat && beat.beatCount % 8 === 0) {
          paletteIdx = (paletteIdx + 1) % DISCO_PALETTES.length;
        }
      }

      const targetPalette = DISCO_PALETTES[paletteIdx];
      const colorLerp = beat.isDrop ? 0.5 : playing ? 0.15 : 0.06;
      lerpRgb(curPrimary, targetPalette.primary, colorLerp);
      lerpRgb(curSecondary, targetPalette.secondary, colorLerp);
      lerpRgb(curAccent, targetPalette.accent, colorLerp);

      applyBackdropFilter(playing ? targetPalette.photoHue : 0, playing);

      const paletteStrings: [string, string, string] = [
        rgbStr(curPrimary),
        rgbStr(curSecondary),
        rgbStr(curAccent),
      ];

      // Spin the mirror ball continuously, accelerating slightly during energetic choruses
      if (!reducedMotion) {
        ballSpin += dt * (playing ? 0.55 + smoothEnergy * 0.85 : 0.16);
      }

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 0.5);
      const showScale = zen ? 1.0 : 0.70;

      const ballX = layout.offsetX + BALL_NX * layout.drawW;
      const ballY = layout.offsetY + BALL_NY * layout.drawH;
      const ballR = layout.drawW * 0.048;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 1. Subtle Beat-Reactive Club Haze Bloom around the Disco Ball
      if (playing && !reducedMotion && (beat.beatPulse > 0.05 || beat.dropPulse > 0.05)) {
        const hazeAlpha = (beat.beatPulse * 0.08 + beat.dropPulse * 0.13) * showScale;
        const hazeR = layout.drawW * 0.44;
        const hazeGrad = ctx.createRadialGradient(ballX, ballY, ballR * 0.5, ballX, ballY, hazeR);
        hazeGrad.addColorStop(0, `rgba(255, 255, 255, ${hazeAlpha * 0.85})`);
        hazeGrad.addColorStop(0.32, `rgba(${paletteStrings[0]}, ${hazeAlpha})`);
        hazeGrad.addColorStop(0.7, `rgba(${paletteStrings[1]}, ${hazeAlpha * 0.4})`);
        hazeGrad.addColorStop(1, `rgba(${paletteStrings[1]}, 0)`);
        ctx.fillStyle = hazeGrad;
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Rotating Mirror Ball Light Rays radiating outward into the club fog
      const rayCount = 12;
      const rayAlpha =
        ((zen ? 0.075 : 0.05) + (playing ? smoothEnergy * 0.12 + beat.beatPulse * 0.10 : 0.01)) *
        showScale;
      for (let i = 0; i < rayCount; i++) {
        const angle = (i / rayCount) * Math.PI * 2 + ballSpin * 0.65;
        const rayLen = layout.drawW * (0.28 + (i % 3) * 0.08 + smoothBass * 0.06);
        const spread = 0.022 + smoothTreble * 0.015;
        const rayColor = paletteStrings[(i + beat.phraseIndex) % 3];

        const grad = ctx.createLinearGradient(
          ballX,
          ballY,
          ballX + Math.cos(angle) * rayLen,
          ballY + Math.sin(angle) * rayLen
        );
        grad.addColorStop(0, `rgba(255, 255, 255, ${rayAlpha * 0.95})`);
        grad.addColorStop(0.25, `rgba(${rayColor}, ${rayAlpha})`);
        grad.addColorStop(1, `rgba(${rayColor}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ballX, ballY);
        ctx.lineTo(
          ballX + Math.cos(angle - spread) * rayLen,
          ballY + Math.sin(angle - spread) * rayLen
        );
        ctx.lineTo(
          ballX + Math.cos(angle + spread) * rayLen,
          ballY + Math.sin(angle + spread) * rayLen
        );
        ctx.closePath();
        ctx.fill();
      }

      // 3. Overhead Ring Spotlights sweeping across the rink floor on the beat
      RING_SPOTS.forEach((sp, idx) => {
        const ox = layout.offsetX + sp.nx * layout.drawW;
        const oy = layout.offsetY + sp.ny * layout.drawH;
        const beatSign = beat.barBeat % 2 === 0 ? 1 : -1;
        const targetAngle = reducedMotion
          ? sp.baseAngle
          : sp.baseAngle +
            (playing
              ? Math.sin(t * 1.65 + idx * 1.2) * 0.34 + sp.side * beatSign * 0.14
              : Math.sin(t * 0.4 + idx) * 0.10);
        spotAngles[idx] += (targetAngle - spotAngles[idx]) * (playing ? 0.18 : 0.07);

        const angle = spotAngles[idx];
        const isChaseLit = !playing || (idx + beat.beatCount) % 2 === 0 || beat.barBeat === 0;
        const gain = isChaseLit ? 1.15 : 0.48;
        const beamLen = layout.drawH * 0.88;
        const spread = 0.062 + smoothBass * 0.036;
        const beamColor = paletteStrings[(sp.role + beat.phraseIndex) % 3];
        const alpha =
          Math.min(0.42, ((zen ? 0.08 : 0.055) + smoothEnergy * 0.13 + beat.beatPulse * 0.10) * gain) *
          showScale;

        const grad = ctx.createLinearGradient(
          ox,
          oy,
          ox + Math.cos(angle) * beamLen,
          oy + Math.sin(angle) * beamLen
        );
        grad.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.75})`);
        grad.addColorStop(0.18, `rgba(${beamColor}, ${alpha * 1.1})`);
        grad.addColorStop(0.65, `rgba(${beamColor}, ${alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${beamColor}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(angle - spread) * beamLen, oy + Math.sin(angle - spread) * beamLen);
        ctx.lineTo(ox + Math.cos(angle + spread) * beamLen, oy + Math.sin(angle + spread) * beamLen);
        ctx.closePath();
        ctx.fill();
      });

      // 4. Sweeping Disco Ball Light Dots (Spiegelkugel-Lichtpunkte) across rink & walls
      for (const dot of mirrorDots) {
        // Horizontal sweep wraps smoothly left-to-right across the arena like a real spinning mirror ball
        const rawX = ((dot.phase / (Math.PI * 2) + ballSpin * dot.speed * 0.18) % 1 + 1) % 1;
        // Fade gently at left & right edges so dots don't pop in/out
        const edgeFade = Math.sin(rawX * Math.PI);
        if (edgeFade < 0.05) continue;

        const dx = layout.offsetX + rawX * layout.drawW;
        const dy = layout.offsetY + dot.orbitY * layout.drawH + Math.sin(rawX * Math.PI * 2 + dot.phase) * 14;
        const twinkle = 0.55 + 0.45 * Math.sin(t * 4.5 + dot.phase * 3.0);
        const dotAlpha =
          Math.min(
            0.92,
            (0.24 + twinkle * 0.42 + (playing ? beat.beatPulse * 0.42 + smoothTreble * 0.25 : 0)) *
              edgeFade *
              showScale
          );
        const dotColor = paletteStrings[(dot.role + beat.phraseIndex) % 3];
        const r = dot.size * (1.0 + (playing ? beat.beatPulse * 0.55 : 0));

        ctx.save();
        ctx.translate(dx, dy);
        if (dot.onFloor) {
          // Perspective-foreshortened reflection ellipse on the glossy rink floor
          ctx.scale(1.65, 0.52);
        }
        const g = ctx.createRadialGradient(0, 0, 0.4, 0, 0, r * 2.2);
        g.addColorStop(0, `rgba(255, 255, 255, ${dotAlpha})`);
        g.addColorStop(0.38, `rgba(${dotColor}, ${dotAlpha * 0.85})`);
        g.addColorStop(1, `rgba(${dotColor}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Chrome Mirror Ball Surface Facet Sparkles (twinkling star glints on the ball)
      for (const sp of ballSparkles) {
        const sx = ballX + sp.dx * ballR;
        const sy = ballY + sp.dy * ballR;
        const glint = Math.pow(0.5 + 0.5 * Math.sin(t * sp.speed + sp.phase + ballSpin * 2.0), 4.0);
        const a = Math.min(0.95, glint * (0.45 + (playing ? smoothTreble * 0.65 + beat.beatPulse * 0.55 : 0.2)));
        if (a < 0.08) continue;

        const arm = (4 + glint * 7 + (playing ? beat.beatPulse * 6 : 0)) * (zen ? 1.15 : 0.9);
        ctx.strokeStyle = `rgba(255, 255, 255, ${a})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx - arm, sy);
        ctx.lineTo(sx + arm, sy);
        ctx.moveTo(sx, sy - arm);
        ctx.lineTo(sx, sy + arm);
        ctx.stroke();

        const core = ctx.createRadialGradient(sx, sy, 0.2, sx, sy, arm * 0.8);
        core.addColorStop(0, `rgba(255, 255, 255, ${a})`);
        core.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(sx, sy, arm * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. Glossy Rink Floor Beat-Synced Neon Color Wash
      const floorAlpha =
        ((zen ? 0.14 : 0.09) + (playing ? smoothBass * 0.17 + beat.beatPulse * 0.13 : 0.01)) * showScale;
      const fx = layout.offsetX + layout.drawW * 0.48;
      const fy = layout.offsetY + layout.drawH * 0.80;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, 0.28);
      const floorR = layout.drawW * 0.48;
      const floorGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, floorR);
      floorGrad.addColorStop(0, `rgba(${paletteStrings[0]}, ${floorAlpha})`);
      floorGrad.addColorStop(0.5, `rgba(${paletteStrings[1]}, ${floorAlpha * 0.65})`);
      floorGrad.addColorStop(1, `rgba(${paletteStrings[1]}, 0)`);
      ctx.fillStyle = floorGrad;
      ctx.beginPath();
      ctx.arc(0, 0, floorR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 7. Foreground LED Roller-Skate Wheel Glow Pulse (synced to kick drum!)
      const wheelPulse = (0.24 + (playing ? smoothBass * 0.42 + beat.beatPulse * 0.45 : 0.06)) * showScale;
      SKATE_WHEELS.forEach((w, idx) => {
        const wx = layout.offsetX + w.nx * layout.drawW;
        const wy = layout.offsetY + w.ny * layout.drawH;
        const wColor = paletteStrings[(w.role + beat.phraseIndex) % 3];
        const wr = (24 + (playing ? beat.beatPulse * 20 + smoothBass * 14 : 0)) * (zen ? 1.15 : 0.95);

        ctx.save();
        ctx.translate(wx, wy);
        ctx.scale(1.3, 0.65);
        const wg = ctx.createRadialGradient(0, 0, 2, 0, 0, wr);
        wg.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.85, wheelPulse * 0.7)})`);
        wg.addColorStop(0.35, `rgba(${wColor}, ${Math.min(0.85, wheelPulse)})`);
        wg.addColorStop(1, `rgba(${wColor}, 0)`);
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(0, 0, wr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Tiny bright LED rim glint
        if (playing && beat.beatPulse > 0.35 && idx % 2 === beat.barBeat % 2) {
          ctx.fillStyle = `rgba(255, 255, 255, ${beat.beatPulse * 0.65})`;
          ctx.beginPath();
          ctx.arc(wx, wy - 4, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      ctx.restore();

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
        el.style.filter = 'saturate(0.95) contrast(0.98)';
      }
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
