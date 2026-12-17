'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import { getLivingWorldDpr, getTargetFrameIntervalMs } from '@/lib/webglHelpers';

export type AtmosphereMode = 'dust_warm' | 'dust_cool' | 'mist' | 'water_shimmer' | 'space_earth' | 'orbital' | 'christmas_bokeh';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  speed: number;
  alpha: number;
}

/**
 * Ultra-subtle, natural photographic atmospheric overlay.
 * Avoids heavy HDR glow balls, hard geometric beams, or CGI-looking artifacts.
 */
export default function AmbientFilmAtmosphere({
  mode,
  earthPos = { nx: 0.58, ny: 0.31 },
}: {
  mode: AtmosphereMode;
  earthPos?: { nx: number; ny: number };
}) {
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

    const count =
      mode === 'space_earth' || mode === 'orbital'
        ? 0
        : mode === 'mist'
          ? 22
          : mode === 'water_shimmer'
            ? 36
            : mode === 'christmas_bokeh'
              ? 24
              : 32;

    const particles: Particle[] = Array.from({ length: count }).map(() => {
      if (mode === 'water_shimmer') {
        return {
          x: Math.random() * width,
          y: height * (0.63 + Math.random() * 0.33),
          vx: (Math.random() - 0.5) * 0.15,
          vy: 0,
          r: 12 + Math.random() * 26,
          phase: Math.random() * Math.PI * 2,
          speed: 1.0 + Math.random() * 1.8,
          alpha: 0.10 + Math.random() * 0.14,
        };
      }
      if (mode === 'mist') {
        return {
          x: Math.random() * width,
          y: height * (0.35 + Math.random() * 0.55),
          vx: 0.18 + Math.random() * 0.25,
          vy: (Math.random() - 0.5) * 0.04,
          r: 80 + Math.random() * 140,
          phase: Math.random() * Math.PI * 2,
          speed: 0.3 + Math.random() * 0.4,
          alpha: 0.025 + Math.random() * 0.03,
        };
      }
      if (mode === 'christmas_bokeh') {
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.12,
          vy: -0.06 - Math.random() * 0.12,
          r: 1.4 + Math.random() * 2.8,
          phase: Math.random() * Math.PI * 2,
          speed: 0.9 + Math.random() * 1.6,
          alpha: 0.16 + Math.random() * 0.24,
        };
      }
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.4) * 0.16,
        vy: (Math.random() - 0.5) * 0.10,
        r: 0.7 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2,
        speed: 0.7 + Math.random() * 1.4,
        alpha: 0.14 + Math.random() * 0.22,
      };
    });

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothEnergy = 0.05;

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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.08;

      ctx.clearRect(0, 0, width, height);

      if (mode === 'space_earth') {
        // Authentic Apollo 8 Earthrise: zero fake stars (pitch-black space), ultra-subtle atmospheric limb breath
        const ex = width * earthPos.nx;
        const ey = height * earthPos.ny;
        const r = Math.min(width, height) * 0.19;
        const a = 0.08 + 0.03 * Math.sin(t * 0.6) + (playing ? smoothEnergy * 0.05 : 0);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const g = ctx.createRadialGradient(ex, ey, r * 0.45, ex, ey, r);
        g.addColorStop(0, `rgba(120, 180, 255, ${a})`);
        g.addColorStop(1, 'rgba(60, 120, 220, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ex, ey, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (mode === 'orbital') {
        // Ultra-subtle sweeping orbital sunlight glint over NASA Earth horizon
        const sx = width * (0.55 + 0.14 * Math.sin(t * 0.14));
        const sy = height * 0.56;
        const r = Math.max(width, height) * 0.42;
        const a = 0.055 + (playing ? smoothEnergy * 0.035 : 0);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const g = ctx.createRadialGradient(sx, sy, 10, sx, sy, r);
        g.addColorStop(0, `rgba(255, 240, 210, ${a})`);
        g.addColorStop(1, 'rgba(200, 225, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (mode === 'water_shimmer') {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (const p of particles) {
          const w = Math.pow(Math.max(0, Math.sin(t * p.speed + p.phase)), 3.2);
          if (w < 0.1) continue;
          const x = p.x + Math.sin(t * 0.7 + p.phase) * 3;
          const grad = ctx.createLinearGradient(x - p.r, p.y, x + p.r, p.y);
          grad.addColorStop(0, 'rgba(255, 210, 195, 0)');
          grad.addColorStop(0.5, `rgba(255, 220, 200, ${p.alpha * w * (zen ? 1 : 0.7)})`);
          grad.addColorStop(1, 'rgba(255, 210, 195, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x - p.r, p.y);
          ctx.lineTo(x + p.r, p.y);
          ctx.stroke();
        }
        ctx.restore();
      } else if (mode === 'mist') {
        for (const p of particles) {
          if (!reducedMotion) {
            p.x += p.vx;
            if (p.x - p.r > width) p.x = -p.r;
          }
          const a = p.alpha * (0.7 + 0.3 * Math.sin(t * p.speed + p.phase)) * (zen ? 1 : 0.65);
          const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
          g.addColorStop(0, `rgba(215, 222, 220, ${a})`);
          g.addColorStop(1, 'rgba(215, 222, 220, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const rgb =
          mode === 'dust_warm'
            ? '255, 234, 196'
            : mode === 'christmas_bokeh'
              ? '255, 226, 162'
              : '215, 228, 240';
        for (const p of particles) {
          if (!reducedMotion) {
            p.x += p.vx + Math.sin(t * 0.45 + p.phase) * 0.08;
            p.y += p.vy + Math.cos(t * 0.35 + p.phase) * 0.06;
            if (p.x > width + 10) p.x = -10;
            if (p.x < -10) p.x = width + 10;
            if (p.y > height + 10) p.y = -10;
            if (p.y < -10) p.y = height + 10;
          }
          const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * p.speed + p.phase));
          const a = p.alpha * twinkle * (zen ? 1 : 0.65);
          if (mode === 'christmas_bokeh') {
            const g = ctx.createRadialGradient(p.x, p.y, 0.3, p.x, p.y, p.r * 2.2);
            g.addColorStop(0, `rgba(${rgb}, ${a})`);
            g.addColorStop(1, `rgba(${rgb}, 0)`);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r * 2.2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = `rgba(${rgb}, ${a})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
          }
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
  }, [mode, earthPos.nx, earthPos.ny]);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
