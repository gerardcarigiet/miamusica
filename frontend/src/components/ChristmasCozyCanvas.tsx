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

interface FairyLight {
  nx: number;
  ny: number;
  phase: number;
  speed: number;
  size: number;
  warmRed: boolean;
}

interface WindowSnow {
  nx: number;
  ny: number;
  vy: number;
  vx: number;
  r: number;
  alpha: number;
}

export default function ChristmasCozyCanvas() {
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

    // Fairy lights distributed organically inside the Nordmann spruce triangle (x~0.73, y: 0.08..0.78)
    const lights: FairyLight[] = Array.from({ length: 54 }).map((_, i) => {
      const tY = Math.random(); // 0 = top tip, 1 = bottom boughs
      const ny = 0.09 + tY * 0.68;
      const halfSpread = 0.015 + tY * 0.145;
      const nx = 0.728 + (Math.random() * 2 - 1) * halfSpread;
      return {
        nx,
        ny,
        phase: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 2.4,
        size: 1.8 + Math.random() * 2.4,
        warmRed: i % 9 === 0,
      };
    });

    // Gentle snow falling outside the frost-rimmed Alpine window (x: 0.13..0.51, y: 0.06..0.63)
    const snow: WindowSnow[] = Array.from({ length: 48 }).map(() => ({
      nx: 0.13 + Math.random() * 0.38,
      ny: 0.06 + Math.random() * 0.57,
      vy: 0.0005 + Math.random() * 0.0009,
      vx: -0.0001 + Math.random() * 0.0003,
      r: 0.8 + Math.random() * 1.4,
      alpha: 0.25 + Math.random() * 0.42,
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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Peaceful Midnight Snow Falling Outside the Alpine Window
      for (const s of snow) {
        if (!reducedMotion) {
          s.ny += s.vy;
          s.nx += s.vx + Math.sin(t * 0.9 + s.ny * 12) * 0.00012;
          if (s.ny > 0.63) {
            s.ny = 0.06;
            s.nx = 0.13 + Math.random() * 0.38;
          }
          if (s.nx < 0.13) s.nx = 0.51;
          if (s.nx > 0.51) s.nx = 0.13;
        }
        const sx = layout.offsetX + s.nx * layout.drawW;
        const sy = layout.offsetY + s.ny * layout.drawH;
        ctx.fillStyle = `rgba(215, 236, 255, ${s.alpha * (zen ? 0.9 : 0.65)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Warm Golden Christmas Tree Ambient Aura & Twinkling Fairy Lights
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const treeX = layout.offsetX + 0.728 * layout.drawW;
      const treeY = layout.offsetY + 0.50 * layout.drawH;
      const treeAuraR = layout.drawH * 0.42;
      const auraAlpha = (zen ? 0.16 : 0.10) + smoothEnergy * 0.08;
      const auraGrad = ctx.createRadialGradient(treeX, treeY, 10, treeX, treeY, treeAuraR);
      auraGrad.addColorStop(0, `rgba(255, 206, 112, ${auraAlpha})`);
      auraGrad.addColorStop(0.55, `rgba(245, 158, 42, ${auraAlpha * 0.35})`);
      auraGrad.addColorStop(1, 'rgba(245, 158, 42, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(treeX, treeY, treeAuraR, 0, Math.PI * 2);
      ctx.fill();

      for (const l of lights) {
        const twinkle = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * l.speed + l.phase), 2.2);
        const lx = layout.offsetX + l.nx * layout.drawW;
        const ly = layout.offsetY + l.ny * layout.drawH;
        const r = l.size * (2.2 + twinkle * 1.8 + (playing ? smoothEnergy * 1.4 : 0));
        const g = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, r);
        const boost = twinkle * (zen ? 0.75 : 0.52);
        if (l.warmRed) {
          g.addColorStop(0, `rgba(255, 220, 195, ${boost})`);
          g.addColorStop(0.45, `rgba(239, 68, 68, ${boost * 0.5})`);
          g.addColorStop(1, 'rgba(239, 68, 68, 0)');
        } else {
          g.addColorStop(0, `rgba(255, 250, 220, ${boost})`);
          g.addColorStop(0.45, `rgba(255, 196, 86, ${boost * 0.48})`);
          g.addColorStop(1, 'rgba(255, 175, 45, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(lx, ly, r, 0, Math.PI * 2);
        ctx.fill();
      }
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
