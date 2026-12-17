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

// Exact DJ console coordinates in teen-dj-photo.jpg (16:9, bg-bottom)
const LEFT_JOG = { nx: 0.448, ny: 0.702, color: '56, 189, 248' };
const RIGHT_JOG = { nx: 0.672, ny: 0.638, color: '236, 72, 153' };
const MIXER_CENTER = { nx: 0.555, ny: 0.665 };

interface LoftRain {
  nx: number;
  ny: number;
  speed: number;
  len: number;
  alpha: number;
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

    const rain: LoftRain[] = Array.from({ length: 42 }).map(() => ({
      nx: 0.01 + Math.random() * 0.54,
      ny: Math.random() * 0.64,
      speed: 0.0025 + Math.random() * 0.0045,
      len: 0.012 + Math.random() * 0.018,
      alpha: 0.09 + Math.random() * 0.14,
    }));

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothBass = 0.08;
    let smoothMid = 0.08;
    let smoothTreble = 0.08;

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
      smoothBass += (bands.bass - smoothBass) * 0.18;
      smoothMid += (bands.mid - smoothMid) * 0.16;
      smoothTreble += (bands.treble - smoothTreble) * 0.16;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Subtle Midnight Rain Trickling Down the Loft Window
      for (const r of rain) {
        if (!reducedMotion) {
          r.ny += r.speed;
          if (r.ny > 0.65) {
            r.ny = 0.0;
            r.nx = 0.01 + Math.random() * 0.54;
          }
        }
        const rx = layout.offsetX + r.nx * layout.drawW;
        const ry = layout.offsetY + r.ny * layout.drawH;
        ctx.strokeStyle = `rgba(185, 215, 250, ${r.alpha})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 1.2, ry + r.len * layout.drawH);
        ctx.stroke();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 2. Beat-Reactive Glowing CDJ Jog-Wheel LED Rings (Cyan Left / Magenta Right)
      const decks = [
        { ...LEFT_JOG, boost: smoothBass, rScale: 0.085 },
        { ...RIGHT_JOG, boost: smoothMid, rScale: 0.072 },
      ];
      for (const d of decks) {
        const dx = layout.offsetX + d.nx * layout.drawW;
        const dy = layout.offsetY + d.ny * layout.drawH;
        const pulse = 0.45 + (playing ? d.boost * 0.75 : 0.12 * Math.sin(t * 1.6));
        const rad = layout.drawH * d.rScale;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.scale(1, 0.42);
        const grad = ctx.createRadialGradient(0, 0, rad * 0.25, 0, 0, rad);
        grad.addColorStop(0, `rgba(${d.color}, ${0.34 * pulse})`);
        grad.addColorStop(0.6, `rgba(${d.color}, ${0.18 * pulse})`);
        grad.addColorStop(1, `rgba(${d.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 3. Pulsing Mixer VU Glow (warm amber + cyan blend synced to treble/mid)
      const mx = layout.offsetX + MIXER_CENTER.nx * layout.drawW;
      const my = layout.offsetY + MIXER_CENTER.ny * layout.drawH;
      const vuPulse = 0.40 + (playing ? (smoothMid * 0.45 + smoothTreble * 0.35) : 0.08);
      const vuR = layout.drawH * 0.095;
      const vuGrad = ctx.createRadialGradient(mx, my, 2, mx, my, vuR);
      vuGrad.addColorStop(0, `rgba(255, 200, 96, ${0.32 * vuPulse})`);
      vuGrad.addColorStop(0.5, `rgba(56, 189, 248, ${0.14 * vuPulse})`);
      vuGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = vuGrad;
      ctx.beginPath();
      ctx.arc(mx, my, vuR, 0, Math.PI * 2);
      ctx.fill();

      // 4. Warm Ambient Backlight Breathing on the Right Walnut Acoustic Panel
      const wallPulse = (zen ? 0.14 : 0.09) + (playing ? smoothBass * 0.14 : 0.03 * Math.sin(t * 1.1));
      const wx = layout.offsetX + 0.85 * layout.drawW;
      const wy = layout.offsetY + 0.35 * layout.drawH;
      const wr = layout.drawH * 0.36;
      const wallGrad = ctx.createRadialGradient(wx, wy, 10, wx, wy, wr);
      wallGrad.addColorStop(0, `rgba(255, 190, 108, ${wallPulse})`);
      wallGrad.addColorStop(0.6, `rgba(255, 155, 68, ${wallPulse * 0.38})`);
      wallGrad.addColorStop(1, 'rgba(255, 140, 50, 0)');
      ctx.fillStyle = wallGrad;
      ctx.beginPath();
      ctx.arc(wx, wy, wr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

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
