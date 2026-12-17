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

const TRUSS_ORIGINS = [
  { nx: 0.21, ny: 0.12, baseAngle: 0.78, color: '236, 72, 153' },
  { nx: 0.35, ny: 0.22, baseAngle: 0.92, color: '34, 211, 238' },
  { nx: 0.47, ny: 0.32, baseAngle: 1.04, color: '217, 70, 239' },
  { nx: 0.64, ny: 0.29, baseAngle: 2.08, color: '56, 189, 248' },
  { nx: 0.80, ny: 0.20, baseAngle: 2.22, color: '192, 132, 252' },
  { nx: 0.91, ny: 0.13, baseAngle: 2.34, color: '34, 211, 238' },
];

interface CrowdLightstick {
  nx: number;
  ny: number;
  phase: number;
  speed: number;
  color: string;
  size: number;
}

export default function KpopStageCanvas() {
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

    const palette = ['255, 235, 250', '244, 114, 182', '103, 232, 249', '196, 181, 253'];
    const sticks: CrowdLightstick[] = Array.from({ length: 65 }).map((_, i) => ({
      nx: 0.02 + Math.random() * 0.42,
      ny: 0.31 + Math.random() * 0.34,
      phase: Math.random() * Math.PI * 2,
      speed: 2.0 + Math.random() * 2.8,
      color: palette[i % palette.length],
      size: 1.2 + Math.random() * 1.5,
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
      smoothBass += (bands.bass - smoothBass) * 0.18;
      smoothMid += (bands.mid - smoothMid) * 0.15;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.14;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Subtle Beat-Reactive Moving-Head Concert Beams (blended softly into stage haze)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamIntensity = (zen ? 0.09 : 0.06) + (playing ? smoothEnergy * 0.11 : 0.01);

      TRUSS_ORIGINS.forEach((tr, idx) => {
        const ox = layout.offsetX + tr.nx * layout.drawW;
        const oy = layout.offsetY + tr.ny * layout.drawH;
        const sweep = reducedMotion
          ? 0
          : Math.sin(t * (playing ? 1.15 : 0.38) + idx * 1.1) * (playing ? 0.26 : 0.10);
        const angle = tr.baseAngle + sweep;
        const beamLen = layout.drawH * 0.82;
        const spread = 0.075 + smoothBass * 0.035;

        const x1 = ox + Math.cos(angle - spread) * beamLen;
        const y1 = oy + Math.sin(angle - spread) * beamLen;
        const x2 = ox + Math.cos(angle + spread) * beamLen;
        const y2 = oy + Math.sin(angle + spread) * beamLen;

        const grad = ctx.createLinearGradient(ox, oy, ox + Math.cos(angle) * beamLen, oy + Math.sin(angle) * beamLen);
        grad.addColorStop(0, `rgba(${tr.color}, ${beamIntensity * 1.3})`);
        grad.addColorStop(0.55, `rgba(${tr.color}, ${beamIntensity * 0.38})`);
        grad.addColorStop(1, `rgba(${tr.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();

        // Bright truss fixture flare
        const flareR = 14 + smoothBass * 14;
        const flare = ctx.createRadialGradient(ox, oy, 1, ox, oy, flareR);
        flare.addColorStop(0, `rgba(255, 255, 255, ${0.55 + smoothEnergy * 0.35})`);
        flare.addColorStop(0.45, `rgba(${tr.color}, ${0.32 + smoothEnergy * 0.25})`);
        flare.addColorStop(1, `rgba(${tr.color}, 0)`);
        ctx.fillStyle = flare;
        ctx.beginPath();
        ctx.arc(ox, oy, flareR, 0, Math.PI * 2);
        ctx.fill();
      });

      // 2. Glossy Obsidian Stage Floor Color Wash (synced to beat)
      const floorPulse = (zen ? 0.16 : 0.10) + smoothBass * 0.16;
      const fx = layout.offsetX + layout.drawW * 0.56;
      const fy = layout.offsetY + layout.drawH * 0.84;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, 0.28);
      const floorR = layout.drawW * 0.42;
      const floorGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, floorR);
      floorGrad.addColorStop(0, `rgba(217, 70, 239, ${floorPulse})`);
      floorGrad.addColorStop(0.5, `rgba(56, 189, 248, ${floorPulse * 0.5})`);
      floorGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = floorGrad;
      ctx.beginPath();
      ctx.arc(0, 0, floorR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();

      // 3. Shimmering Arena Crowd Lightsticks Wave
      for (const s of sticks) {
        const wave = Math.pow(0.5 + 0.5 * Math.sin(t * s.speed + s.phase + s.nx * 8.0), 2.2);
        const a = (0.18 + wave * (playing ? 0.72 : 0.42)) * (zen ? 1.0 : 0.75);
        const sx = layout.offsetX + s.nx * layout.drawW;
        const sy = layout.offsetY + s.ny * layout.drawH;
        const r = s.size * (1.6 + smoothMid * 1.1);
        const g = ctx.createRadialGradient(sx, sy, 0.4, sx, sy, r * 2.2);
        g.addColorStop(0, `rgba(${s.color}, ${a})`);
        g.addColorStop(1, `rgba(${s.color}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 2.2, 0, Math.PI * 2);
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
