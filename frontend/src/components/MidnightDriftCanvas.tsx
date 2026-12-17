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

// Exact headlight & fog light coordinates in midnight-drift-photo.jpg (16:9, bg-bottom)
const HEADLIGHTS = [
  { nx: 0.642, ny: 0.642 },
  { nx: 0.822, ny: 0.638 },
];
const FOGLIGHTS = [
  { nx: 0.635, ny: 0.728 },
  { nx: 0.825, ny: 0.722 },
];

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  depth: 0 | 1 | 2;
  alpha: number;
}

interface PuddleRipple {
  nx: number;
  ny: number;
  life: number;
  maxLife: number;
  maxRx: number;
  color: string;
}

export default function MidnightDriftCanvas() {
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

    // 3-layer atmospheric Tokyo midnight rain
    const drops: RainDrop[] = Array.from({ length: 145 }).map((_, i) => {
      const depth: 0 | 1 | 2 = i < 65 ? 0 : i < 120 ? 1 : 2;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        len: depth === 0 ? 10 + Math.random() * 10 : depth === 1 ? 18 + Math.random() * 16 : 28 + Math.random() * 20,
        speed: depth === 0 ? 7 + Math.random() * 4 : depth === 1 ? 13 + Math.random() * 6 : 20 + Math.random() * 7,
        depth,
        alpha: depth === 0 ? 0.08 + Math.random() * 0.08 : depth === 1 ? 0.14 + Math.random() * 0.12 : 0.18 + Math.random() * 0.14,
      };
    });

    const ripples: PuddleRipple[] = [];
    let lastRippleSpawn = 0;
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
      smoothBass += (bands.bass - smoothBass) * 0.16;
      smoothMid += (bands.mid - smoothMid) * 0.14;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);

      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Live Volumetric LED Headlights & Warm Amber Fog Lights (subtly pulsing on bass)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamPulse = 0.88 + 0.08 * Math.sin(t * 2.2) + (playing ? smoothBass * 0.34 : 0);

      for (const hl of HEADLIGHTS) {
        const hx = layout.offsetX + hl.nx * layout.drawW;
        const hy = layout.offsetY + hl.ny * layout.drawH;

        // Soft volumetric rain-mist halo around headlight (subtle, no fake anamorphic bars)
        const haloR = layout.drawH * (0.08 * beamPulse);
        const haloGrad = ctx.createRadialGradient(hx, hy, 2, hx, hy, haloR);
        haloGrad.addColorStop(0, `rgba(230, 248, 255, ${0.22 * beamPulse})`);
        haloGrad.addColorStop(0.45, `rgba(125, 224, 255, ${0.08 * beamPulse})`);
        haloGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(hx, hy, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const fl of FOGLIGHTS) {
        const fx = layout.offsetX + fl.nx * layout.drawW;
        const fy = layout.offsetY + fl.ny * layout.drawH;
        const fogR = layout.drawH * (0.055 * beamPulse);
        const fogGrad = ctx.createRadialGradient(fx, fy, 1, fx, fy, fogR);
        fogGrad.addColorStop(0, `rgba(255, 215, 130, ${0.20 * beamPulse})`);
        fogGrad.addColorStop(1, 'rgba(255, 130, 20, 0)');
        ctx.fillStyle = fogGrad;
        ctx.beginPath();
        ctx.arc(fx, fy, fogR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Expanding Raindrop Puddle Ripples on the Wet Foreground Asphalt
      if (!reducedMotion && now - lastRippleSpawn > (zen ? 120 : 180)) {
        lastRippleSpawn = now;
        const rnx = 0.08 + Math.random() * 0.84;
        const rny = 0.75 + Math.random() * 0.22;
        const color = rnx < 0.34 ? '255, 195, 130' : rnx < 0.56 ? '235, 150, 255' : '175, 232, 255';
        ripples.push({
          nx: rnx,
          ny: rny,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.55,
          maxRx: 10 + Math.random() * 18,
          color,
        });
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.life += 0.016;
        if (rp.life >= rp.maxLife) {
          ripples.splice(i, 1);
          continue;
        }
        const prog = rp.life / rp.maxLife;
        const rx = rp.maxRx * prog;
        const ry = rx * 0.26;
        const a = (1 - prog) * 0.32;
        const x = layout.offsetX + rp.nx * layout.drawW;
        const y = layout.offsetY + rp.ny * layout.drawH;
        ctx.strokeStyle = `rgba(${rp.color}, ${a})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. 3-Layer Atmospheric Midnight Rain Streaks
      const slantX = -1.6;
      const speedMul = playing ? 1.05 + smoothEnergy * 0.25 : 0.92;
      for (const d of drops) {
        if (!reducedMotion) {
          d.x += slantX * (0.5 + d.depth * 0.35) * speedMul;
          d.y += d.speed * speedMul;
          if (d.y > height + 30) {
            d.y = -30;
            d.x = Math.random() * (width + 80);
          }
          if (d.x < -40) d.x = width + 40;
        }
        // Subtle tint based on nearby Tokyo neon / headlights
        const isWarmLeft = d.x < width * 0.26;
        const isHeadlightZone = d.x > width * 0.55 && d.y > height * 0.52;
        const col = isHeadlightZone
          ? '215, 245, 255'
          : isWarmLeft
            ? '255, 224, 185'
            : '190, 218, 248';
        ctx.strokeStyle = `rgba(${col}, ${d.alpha})`;
        ctx.lineWidth = d.depth === 2 ? 1.35 : d.depth === 1 ? 0.95 : 0.65;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + slantX * (d.len / 14), d.y + d.len);
        ctx.stroke();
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
