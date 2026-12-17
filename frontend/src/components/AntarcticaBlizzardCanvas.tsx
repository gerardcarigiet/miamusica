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

// Exact glowing polar expedition tent coordinates in antarctica-photo.jpg (16:9, bg-bottom)
const TENT_POS = { nx: 0.806, ny: 0.596 };

interface SpindriftFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  depth: 0 | 1;
}

export default function AntarcticaBlizzardCanvas() {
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

    const flakes: SpindriftFlake[] = Array.from({ length: 115 }).map((_, i) => {
      const depth: 0 | 1 = i < 75 ? 0 : 1;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: depth === 0 ? 1.4 + Math.random() * 1.6 : 2.8 + Math.random() * 2.4,
        vy: depth === 0 ? 0.35 + Math.random() * 0.55 : 0.65 + Math.random() * 0.9,
        r: depth === 0 ? 0.8 + Math.random() * 1.1 : 1.6 + Math.random() * 2.0,
        alpha: depth === 0 ? 0.18 + Math.random() * 0.25 : 0.28 + Math.random() * 0.34,
        phase: Math.random() * Math.PI * 2,
        depth,
      };
    });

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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Warm Flickering Expedition Tent Lantern Glow (warm vs cold polar contrast!)
      const tx = layout.offsetX + TENT_POS.nx * layout.drawW;
      const ty = layout.offsetY + TENT_POS.ny * layout.drawH;
      const tentFlicker = reducedMotion
        ? 1.0
        : 0.88 + 0.07 * Math.sin(t * 5.8) + 0.04 * Math.sin(t * 13.1) + (playing ? smoothEnergy * 0.16 : 0);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const tentR = layout.drawH * (0.14 * tentFlicker);
      const tentGrad = ctx.createRadialGradient(tx, ty, 2, tx, ty + 4, tentR);
      tentGrad.addColorStop(0, `rgba(255, 210, 120, ${0.42 * tentFlicker})`);
      tentGrad.addColorStop(0.4, `rgba(255, 148, 42, ${0.18 * tentFlicker})`);
      tentGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
      ctx.fillStyle = tentGrad;
      ctx.beginPath();
      ctx.arc(tx, ty + 4, tentR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Wind-Driven Antarctic Spindrift & Snow Crystals
      const gust = reducedMotion ? 1.0 : 0.85 + Math.max(0, Math.sin(t * 0.45)) * 0.95 + (playing ? smoothEnergy * 0.45 : 0);
      for (const f of flakes) {
        if (!reducedMotion) {
          f.x += f.vx * gust;
          f.y += (f.vy + Math.sin(t * 1.4 + f.phase) * 0.25) * (0.85 + gust * 0.25);
          if (f.x > width + 20) {
            f.x = -20;
            f.y = Math.random() * height;
          }
          if (f.y > height + 20) {
            f.y = -20;
            f.x = Math.random() * width;
          }
        }
        ctx.fillStyle = `rgba(220, 240, 255, ${f.alpha * (zen ? 1.0 : 0.72)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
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
