'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import {
  computeCoverLayout,
  getLivingWorldDpr,
  getTargetFrameIntervalMs,
} from '@/lib/webglHelpers';

// Exact light coordinates in scrapbot-world-photo.jpg (16:9, bg-bottom)
const EDISON_BULB = { nx: 0.602, ny: 0.302 };
const VACUUM_TUBES = [
  { nx: 0.870, ny: 0.622, phase: 0.0 },
  { nx: 0.908, ny: 0.630, phase: 1.7 },
  { nx: 0.946, ny: 0.642, phase: 3.2 },
];
const ROBOT_EYES = [
  { nx: 0.696, ny: 0.402 },
  { nx: 0.724, ny: 0.403 },
];

interface DustMote {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

interface WindowRain {
  nx: number;
  ny: number;
  speed: number;
  len: number;
}

export default function ScrapbotCanvas() {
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

    const motes: DustMote[] = Array.from({ length: 38 }).map(() => ({
      nx: 0.42 + Math.random() * 0.44,
      ny: 0.24 + Math.random() * 0.56,
      vx: (Math.random() - 0.5) * 0.00010,
      vy: -0.00005 + Math.random() * 0.00012,
      r: 0.8 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    const windowRain: WindowRain[] = Array.from({ length: 24 }).map(() => ({
      nx: 0.01 + Math.random() * 0.25,
      ny: Math.random() * 0.44,
      speed: 0.004 + Math.random() * 0.005,
      len: 0.014 + Math.random() * 0.018,
    }));

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothBass = 0.08;
    let smoothMid = 0.08;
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
      smoothBass += (bands.bass - smoothBass) * 0.14;
      smoothMid += (bands.mid - smoothMid) * 0.14;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      const bulbX = layout.offsetX + EDISON_BULB.nx * layout.drawW;
      const bulbY = layout.offsetY + EDISON_BULB.ny * layout.drawH;

      // 1. Subtle Rain Streaks Outside the Midnight Workshop Window (upper-left)
      for (const r of windowRain) {
        if (!reducedMotion) {
          r.ny += r.speed;
          if (r.ny > 0.44) {
            r.ny = 0.0;
            r.nx = 0.01 + Math.random() * 0.25;
          }
        }
        const rx = layout.offsetX + r.nx * layout.drawW;
        const ry = layout.offsetY + r.ny * layout.drawH;
        ctx.strokeStyle = 'rgba(165, 205, 240, 0.16)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + r.len * layout.drawH);
        ctx.stroke();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 2. Warm Edison Desk Lamp Tungsten Glow & Soft Cone over the Brass Robot
      const lampHum = reducedMotion
        ? 1.0
        : 0.94 + 0.04 * Math.sin(t * 6.5) + 0.02 * Math.sin(t * 17.2) + (playing ? smoothEnergy * 0.08 : 0);
      const bulbR = layout.drawH * (0.28 * lampHum);
      const bulbGrad = ctx.createRadialGradient(bulbX, bulbY, 3, bulbX, bulbY + layout.drawH * 0.08, bulbR);
      bulbGrad.addColorStop(0, `rgba(255, 232, 162, ${0.34 * lampHum})`);
      bulbGrad.addColorStop(0.38, `rgba(255, 178, 72, ${0.14 * lampHum})`);
      bulbGrad.addColorStop(1, 'rgba(255, 140, 30, 0)');
      ctx.fillStyle = bulbGrad;
      ctx.beginPath();
      ctx.arc(bulbX, bulbY + layout.drawH * 0.08, bulbR, 0, Math.PI * 2);
      ctx.fill();

      // 3. Music-Reactive Glowing Amber Vacuum Tubes (like a real hi-fi tube amp!)
      for (const tube of VACUUM_TUBES) {
        const tx = layout.offsetX + tube.nx * layout.drawW;
        const ty = layout.offsetY + tube.ny * layout.drawH;
        const tubePulse = 0.72 + 0.12 * Math.sin(t * 2.4 + tube.phase) + (playing ? smoothMid * 0.42 : 0);
        const tr = layout.drawH * (0.055 * tubePulse);
        const tg = ctx.createRadialGradient(tx, ty, 1, tx, ty, tr);
        tg.addColorStop(0, `rgba(255, 224, 150, ${0.52 * tubePulse})`);
        tg.addColorStop(0.45, `rgba(255, 142, 36, ${0.24 * tubePulse})`);
        tg.addColorStop(1, 'rgba(255, 100, 10, 0)');
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Subtle Cyan Lens Glint on the Brass Robot's Eyes (breathing softly to music)
      const eyeGlow = 0.35 + 0.25 * Math.sin(t * 1.4) + (playing ? smoothBass * 0.45 : 0);
      for (const eye of ROBOT_EYES) {
        const ex = layout.offsetX + eye.nx * layout.drawW;
        const ey = layout.offsetY + eye.ny * layout.drawH;
        const er = layout.drawH * 0.022;
        const eg = ctx.createRadialGradient(ex, ey, 0.5, ex, ey, er);
        eg.addColorStop(0, `rgba(165, 243, 252, ${0.55 * eyeGlow})`);
        eg.addColorStop(0.5, `rgba(56, 189, 248, ${0.22 * eyeGlow})`);
        eg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Warm Floating Workshop Dust Motes in the Edison Lamp Light
      for (const m of motes) {
        if (!reducedMotion) {
          m.nx += m.vx + Math.sin(t * 0.5 + m.phase) * 0.00004;
          m.ny += m.vy + Math.cos(t * 0.4 + m.phase) * 0.00004;
          if (m.nx < 0.40) m.nx = 0.86;
          if (m.nx > 0.88) m.nx = 0.42;
          if (m.ny < 0.22) m.ny = 0.80;
          if (m.ny > 0.82) m.ny = 0.24;
        }
        const mx = layout.offsetX + m.nx * layout.drawW;
        const my = layout.offsetY + m.ny * layout.drawH;
        const distBulb = Math.hypot(mx - bulbX, my - bulbY);
        const lit = Math.max(0.15, 1 - distBulb / (layout.drawH * 0.45));
        const a = lit * (0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.4 + m.phase))) * (zen ? 0.85 : 0.55);
        ctx.fillStyle = `rgba(255, 226, 168, ${a})`;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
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
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
