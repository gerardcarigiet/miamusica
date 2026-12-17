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

// Exact Earthrise center in moon-photo.jpg (16:9, bg-bottom)
const EARTH_POS = { nx: 0.652, ny: 0.312 };

interface DeepStar {
  nx: number;
  ny: number;
  r: number;
  phase: number;
  speed: number;
}

export default function MoonSurfaceCanvas() {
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

    const stars: DeepStar[] = Array.from({ length: 68 }).map(() => ({
      nx: 0.02 + Math.random() * 0.96,
      ny: 0.02 + Math.random() * 0.48,
      r: 0.55 + Math.random() * 1.0,
      phase: Math.random() * Math.PI * 2,
      speed: 0.8 + Math.random() * 1.8,
    }));

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.10;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      const ex = layout.offsetX + EARTH_POS.nx * layout.drawW;
      const ey = layout.offsetY + EARTH_POS.ny * layout.drawH;

      // 1. Crisp Deep-Space Stars Above the Lunar Horizon
      for (const s of stars) {
        const sx = layout.offsetX + s.nx * layout.drawW;
        const sy = layout.offsetY + s.ny * layout.drawH;
        // Skip stars directly overlapping Earth disc
        if (Math.hypot(sx - ex, sy - ey) < layout.drawH * 0.145) continue;
        const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
        ctx.fillStyle = `rgba(235, 244, 255, ${twinkle * (zen ? 0.65 : 0.42)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Luminous Blue Atmospheric Halo Around Earthrise
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const earthPulse = (zen ? 0.20 : 0.13) + smoothEnergy * 0.10;
      const earthR = layout.drawH * 0.24;
      const earthGrad = ctx.createRadialGradient(
        ex - layout.drawH * 0.03,
        ey,
        layout.drawH * 0.11,
        ex - layout.drawH * 0.03,
        ey,
        earthR
      );
      earthGrad.addColorStop(0, `rgba(96, 185, 255, ${earthPulse})`);
      earthGrad.addColorStop(0.55, `rgba(56, 130, 246, ${earthPulse * 0.35})`);
      earthGrad.addColorStop(1, 'rgba(30, 64, 175, 0)');
      ctx.fillStyle = earthGrad;
      ctx.beginPath();
      ctx.arc(ex - layout.drawH * 0.03, ey, earthR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3. Rare Distant Shooting Star / Micrometeor in Deep Space
      if (!reducedMotion) {
        const period = 20.0;
        const cycle = Math.floor(t / period);
        const localT = t % period;
        if (localT < 0.85) {
          const p = localT / 0.85;
          const seed = Math.sin(cycle * 47.3) * 0.5 + 0.5;
          const sx0 = width * (0.08 + seed * 0.36);
          const sy0 = height * (0.08 + ((seed * 5.3) % 1) * 0.18);
          const hx = sx0 + p * width * 0.18;
          const hy = sy0 + p * height * 0.09;
          const tx = hx - width * 0.055;
          const ty = hy - height * 0.027;
          const fade = Math.sin(p * Math.PI);
          const grad = ctx.createLinearGradient(hx, hy, tx, ty);
          grad.addColorStop(0, `rgba(240, 248, 255, ${0.82 * fade})`);
          grad.addColorStop(1, 'rgba(200, 225, 255, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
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
