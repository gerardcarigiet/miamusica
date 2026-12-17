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

// Exact tiki torch flame positions in ocean-island-photo.jpg (16:9, bg-bottom)
const TORCHES = [
  { nx: 0.651, ny: 0.542, phase: 0.0 },
  { nx: 0.880, ny: 0.522, phase: 2.3 },
];

interface WaterGlint {
  nx: number;
  ny: number;
  len: number;
  phase: number;
  speed: number;
  warm: boolean;
}

interface BeachFirefly {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
}

interface TorchSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

export default function OceanIslandCanvas() {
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

    // Moonlit lagoon shimmer glints + warm torch reflections on water
    const glints: WaterGlint[] = [
      ...Array.from({ length: 42 }).map(() => ({
        nx: 0.08 + Math.random() * 0.54,
        ny: 0.52 + Math.random() * 0.30,
        len: 0.012 + Math.random() * 0.026,
        phase: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 2.2,
        warm: false,
      })),
      ...Array.from({ length: 18 }).map(() => ({
        nx: 0.675 + (Math.random() - 0.5) * 0.045,
        ny: 0.55 + Math.random() * 0.14,
        len: 0.010 + Math.random() * 0.020,
        phase: Math.random() * Math.PI * 2,
        speed: 2.2 + Math.random() * 2.6,
        warm: true,
      })),
    ];

    // Gentle warm tropical fireflies drifting near the palms & shore
    const fireflies: BeachFirefly[] = Array.from({ length: 18 }).map(() => ({
      nx: 0.58 + Math.random() * 0.38,
      ny: 0.42 + Math.random() * 0.44,
      vx: (Math.random() - 0.5) * 0.00018,
      vy: (Math.random() - 0.5) * 0.00014,
      phase: Math.random() * Math.PI * 2,
      size: 1.2 + Math.random() * 1.4,
    }));

    const sparks: TorchSpark[] = [];
    let lastSparkSpawn = 0;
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

      // 1. Shimmering Lagoon Water Reflections (cool moonlight & warm torch ripples)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const g of glints) {
        const wave = Math.pow(Math.max(0, Math.sin(t * g.speed + g.phase)), 3.2);
        if (wave < 0.06) continue;
        const gx = layout.offsetX + g.nx * layout.drawW + Math.sin(t * 1.1 + g.phase) * 4;
        const gy = layout.offsetY + g.ny * layout.drawH;
        const halfLen = g.len * layout.drawW * (0.65 + wave * 0.65);

        const grad = ctx.createLinearGradient(gx - halfLen, gy, gx + halfLen, gy);
        const alpha = wave * (g.warm ? 0.52 : 0.34) * (zen ? 1.15 : 0.85);
        if (g.warm) {
          grad.addColorStop(0, 'rgba(255, 195, 95, 0)');
          grad.addColorStop(0.5, `rgba(255, 212, 128, ${alpha})`);
          grad.addColorStop(1, 'rgba(255, 195, 95, 0)');
        } else {
          grad.addColorStop(0, 'rgba(186, 238, 255, 0)');
          grad.addColorStop(0.5, `rgba(215, 246, 255, ${alpha})`);
          grad.addColorStop(1, 'rgba(186, 238, 255, 0)');
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = g.warm ? 2.2 : 1.5;
        ctx.beginPath();
        ctx.moveTo(gx - halfLen, gy);
        ctx.lineTo(gx + halfLen, gy);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Live Flickering Bamboo Tiki Torches (warm golden flame + beach light pool)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const torch of TORCHES) {
        const tx = layout.offsetX + torch.nx * layout.drawW;
        const ty = layout.offsetY + torch.ny * layout.drawH;
        const flicker = reducedMotion
          ? 1.0
          : 0.85
            + 0.08 * Math.sin(t * 7.8 + torch.phase)
            + 0.05 * Math.sin(t * 14.3 + torch.phase * 1.7)
            + 0.03 * Math.sin(t * 22.9)
            + (playing ? smoothEnergy * 0.16 : 0);

        // Wide warm sand & palm glow
        const wideR = layout.drawH * (0.24 + (flicker - 0.85) * 0.12);
        const wideGrad = ctx.createRadialGradient(tx, ty + layout.drawH * 0.06, 4, tx, ty + layout.drawH * 0.06, wideR);
        wideGrad.addColorStop(0, `rgba(255, 168, 56, ${0.22 * flicker})`);
        wideGrad.addColorStop(0.48, `rgba(245, 122, 28, ${0.10 * flicker})`);
        wideGrad.addColorStop(1, 'rgba(245, 110, 20, 0)');
        ctx.fillStyle = wideGrad;
        ctx.beginPath();
        ctx.arc(tx, ty + layout.drawH * 0.06, wideR, 0, Math.PI * 2);
        ctx.fill();

        // Tight bright flame core
        const fx = tx + (reducedMotion ? 0 : Math.sin(t * 10.2 + torch.phase) * 1.8);
        const fy = ty + (reducedMotion ? 0 : Math.cos(t * 8.6 + torch.phase) * 1.5);
        const coreR = layout.drawH * (0.048 * flicker);
        const coreGrad = ctx.createRadialGradient(fx, fy, 1, fx, fy, coreR);
        coreGrad.addColorStop(0, `rgba(255, 248, 210, ${Math.min(0.95, 0.72 * flicker)})`);
        coreGrad.addColorStop(0.42, `rgba(255, 174, 58, ${0.42 * flicker})`);
        coreGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, coreR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Occasional Tiny Torch Sparks Drifting on the Sea Breeze
      if (!reducedMotion && now - lastSparkSpawn > (playing ? 190 : 310)) {
        lastSparkSpawn = now;
        const pick = TORCHES[Math.random() > 0.5 ? 0 : 1];
        sparks.push({
          x: layout.offsetX + pick.nx * layout.drawW + (Math.random() - 0.5) * 6,
          y: layout.offsetY + pick.ny * layout.drawH - 4,
          vx: 0.45 + Math.random() * 0.65,
          vy: -0.55 - Math.random() * 0.75,
          life: 0,
          maxLife: 1.1 + Math.random() * 0.9,
          size: 1.0 + Math.random() * 1.4,
        });
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += 0.016;
        s.x += s.vx + Math.sin(t * 3.0 + i) * 0.25;
        s.y += s.vy;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        const a = Math.sin((s.life / s.maxLife) * Math.PI) * 0.85;
        ctx.fillStyle = `rgba(255, 206, 112, ${a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Gentle Tropical Fireflies Drifting Near Palms
      for (const ff of fireflies) {
        if (!reducedMotion) {
          ff.nx += ff.vx + Math.sin(t * 0.8 + ff.phase) * 0.00008;
          ff.ny += ff.vy + Math.cos(t * 0.65 + ff.phase) * 0.00007;
          if (ff.nx < 0.52) ff.nx = 0.96;
          if (ff.nx > 0.98) ff.nx = 0.54;
          if (ff.ny < 0.36) ff.ny = 0.88;
          if (ff.ny > 0.90) ff.ny = 0.38;
        }
        const glow = Math.pow(0.5 + 0.5 * Math.sin(t * 1.9 + ff.phase), 2.5);
        const fx = layout.offsetX + ff.nx * layout.drawW;
        const fy = layout.offsetY + ff.ny * layout.drawH;
        const r = ff.size * (2.6 + glow * 2.2);
        const grad = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, r);
        grad.addColorStop(0, `rgba(255, 236, 165, ${glow * 0.78})`);
        grad.addColorStop(1, 'rgba(255, 195, 85, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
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
