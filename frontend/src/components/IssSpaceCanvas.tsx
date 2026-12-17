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

// Exact ISS Cupola interior status LEDs in iss-space-photo.jpg (16:9, bg-center)
const CABIN_LEDS = [
  { nx: 0.785, ny: 0.818, color: '74, 222, 128', speed: 1.6, phase: 0.0 },
  { nx: 0.886, ny: 0.888, color: '74, 222, 128', speed: 2.3, phase: 1.8 },
  { nx: 0.766, ny: 0.840, color: '251, 191, 36', speed: 0.9, phase: 3.1 },
];

interface CabinMote {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

interface CityGlint {
  nx: number;
  ny: number;
  phase: number;
  speed: number;
}

export default function IssSpaceCanvas() {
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

    // Zero-gravity cabin dust motes drifting slowly through Earthlight
    const motes: CabinMote[] = Array.from({ length: 34 }).map(() => ({
      nx: 0.15 + Math.random() * 0.70,
      ny: 0.15 + Math.random() * 0.70,
      vx: (Math.random() - 0.5) * 0.00012,
      vy: (Math.random() - 0.5) * 0.00010,
      r: 0.8 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    // Subtle twinkling golden night city lights visible through the lower-right Cupola window
    const cityGlints: CityGlint[] = Array.from({ length: 24 }).map(() => ({
      nx: 0.62 + Math.random() * 0.15,
      ny: 0.62 + Math.random() * 0.22,
      phase: Math.random() * Math.PI * 2,
      speed: 1.2 + Math.random() * 2.4,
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
      const layout = computeCoverLayout(width, height, 16 / 9, 0.5);

      // 1. Slowly Breathing Orbital Atmospheric Limb & Terminator Glow in Center Cupola
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const cx = layout.offsetX + 0.50 * layout.drawW;
      const cy = layout.offsetY + 0.52 * layout.drawH;
      const orbitShift = Math.sin(t * 0.22) * layout.drawW * 0.03;
      const glowR = layout.drawH * (0.28 + smoothEnergy * 0.04);
      const earthGlow = ctx.createRadialGradient(cx + orbitShift, cy, glowR * 0.12, cx, cy, glowR);
      const limbAlpha = (zen ? 0.16 : 0.10) + smoothEnergy * 0.08;
      earthGlow.addColorStop(0, `rgba(125, 211, 252, ${limbAlpha})`);
      earthGlow.addColorStop(0.55, `rgba(56, 189, 248, ${limbAlpha * 0.4})`);
      earthGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = earthGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Subtle Shimmering Night City Lights in Lower-Right Cupola Window
      for (const cg of cityGlints) {
        const twinkle = Math.pow(0.5 + 0.5 * Math.sin(t * cg.speed + cg.phase), 3);
        if (twinkle < 0.15) continue;
        const gx = layout.offsetX + cg.nx * layout.drawW;
        const gy = layout.offsetY + cg.ny * layout.drawH;
        ctx.fillStyle = `rgba(255, 224, 140, ${twinkle * 0.58})`;
        ctx.beginPath();
        ctx.arc(gx, gy, 1.25, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Authentic Blinking ISS Cabin Telemetry Status LEDs
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const led of CABIN_LEDS) {
        const pulse = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * led.speed + led.phase), 2);
        const lx = layout.offsetX + led.nx * layout.drawW;
        const ly = layout.offsetY + led.ny * layout.drawH;
        const lr = 10 + pulse * 6;
        const grad = ctx.createRadialGradient(lx, ly, 0.8, lx, ly, lr);
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.75 * pulse})`);
        grad.addColorStop(0.35, `rgba(${led.color}, ${0.55 * pulse})`);
        grad.addColorStop(1, `rgba(${led.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 4. Zero-Gravity Floating Dust Motes Catching Orbital Earthlight
      for (const m of motes) {
        if (!reducedMotion) {
          m.nx += m.vx + Math.sin(t * 0.35 + m.phase) * 0.00004;
          m.ny += m.vy + Math.cos(t * 0.28 + m.phase) * 0.00004;
          if (m.nx < 0.08) m.nx = 0.92;
          if (m.nx > 0.92) m.nx = 0.08;
          if (m.ny < 0.08) m.ny = 0.92;
          if (m.ny > 0.92) m.ny = 0.08;
        }
        const a = (0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.1 + m.phase))) * (zen ? 1.0 : 0.7);
        const mx = layout.offsetX + m.nx * layout.drawW;
        const my = layout.offsetY + m.ny * layout.drawH;
        ctx.fillStyle = `rgba(215, 240, 255, ${a})`;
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
