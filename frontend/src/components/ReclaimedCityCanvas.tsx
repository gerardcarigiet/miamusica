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

interface PollenSpore {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

interface WaterShimmer {
  nx: number;
  ny: number;
  len: number;
  phase: number;
  speed: number;
}

export default function ReclaimedCityCanvas() {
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

    const spores: PollenSpore[] = Array.from({ length: 58 }).map(() => ({
      nx: Math.random(),
      ny: 0.15 + Math.random() * 0.80,
      vx: 0.00010 + Math.random() * 0.00018,
      vy: -0.00008 + Math.random() * 0.00014,
      r: 0.9 + Math.random() * 1.7,
      phase: Math.random() * Math.PI * 2,
    }));

    const shimmers: WaterShimmer[] = Array.from({ length: 34 }).map(() => ({
      nx: 0.40 + Math.random() * 0.20,
      ny: 0.72 + Math.random() * 0.26,
      len: 0.012 + Math.random() * 0.025,
      phase: Math.random() * Math.PI * 2,
      speed: 1.3 + Math.random() * 2.0,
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

      // 1. Volumetric Golden-Hour God-Rays Breaking Between the Overgrown Skyscrapers
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const sunX = layout.offsetX + 0.30 * layout.drawW;
      const sunY = layout.offsetY + 0.22 * layout.drawH;
      const rayPulse = (zen ? 0.14 : 0.09) + smoothEnergy * 0.06;

      for (let i = 0; i < 4; i++) {
        const drift = reducedMotion ? 0 : Math.sin(t * 0.25 + i * 1.4) * 0.04;
        const angle = 0.58 + i * 0.14 + drift;
        const len = layout.drawH * 0.92;
        const spread = 0.065;
        const x1 = sunX + Math.cos(angle - spread) * len;
        const y1 = sunY + Math.sin(angle - spread) * len;
        const x2 = sunX + Math.cos(angle + spread) * len;
        const y2 = sunY + Math.sin(angle + spread) * len;
        const grad = ctx.createLinearGradient(sunX, sunY, sunX + Math.cos(angle) * len, sunY + Math.sin(angle) * len);
        const a = rayPulse * (0.7 + 0.3 * Math.sin(t * 0.4 + i));
        grad.addColorStop(0, `rgba(255, 224, 152, ${a})`);
        grad.addColorStop(0.55, `rgba(253, 196, 108, ${a * 0.35})`);
        grad.addColorStop(1, 'rgba(253, 196, 108, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(sunX, sunY);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Gentle Golden Shimmering Ripples on the Flooded Boulevard
      for (const sh of shimmers) {
        const wave = Math.pow(Math.max(0, Math.sin(t * sh.speed + sh.phase)), 3.0);
        if (wave < 0.08) continue;
        const sx = layout.offsetX + sh.nx * layout.drawW + Math.sin(t * 0.9 + sh.phase) * 3;
        const sy = layout.offsetY + sh.ny * layout.drawH;
        const halfLen = sh.len * layout.drawW * (0.6 + wave * 0.6);
        const grad = ctx.createLinearGradient(sx - halfLen, sy, sx + halfLen, sy);
        grad.addColorStop(0, 'rgba(255, 226, 165, 0)');
        grad.addColorStop(0.5, `rgba(255, 232, 180, ${wave * (zen ? 0.36 : 0.24)})`);
        grad.addColorStop(1, 'rgba(255, 226, 165, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx - halfLen, sy);
        ctx.lineTo(sx + halfLen, sy);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Drifting Sunlit Pollen & Golden Spores
      for (const sp of spores) {
        if (!reducedMotion) {
          const mul = playing ? 1.15 : 0.85;
          sp.nx += (sp.vx + Math.sin(t * 0.6 + sp.phase) * 0.00008) * mul;
          sp.ny += (sp.vy + Math.cos(t * 0.5 + sp.phase) * 0.00006) * mul;
          if (sp.nx > 1.02) sp.nx = -0.02;
          if (sp.ny < 0.1) sp.ny = 0.95;
          if (sp.ny > 0.98) sp.ny = 0.15;
        }
        const glow = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 1.5 + sp.phase));
        const px = layout.offsetX + sp.nx * layout.drawW;
        const py = layout.offsetY + sp.ny * layout.drawH;
        const g = ctx.createRadialGradient(px, py, 0.3, px, py, sp.r * 2.4);
        g.addColorStop(0, `rgba(255, 240, 188, ${glow * (zen ? 0.68 : 0.45)})`);
        g.addColorStop(1, 'rgba(255, 215, 130, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, sp.r * 2.4, 0, Math.PI * 2);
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
