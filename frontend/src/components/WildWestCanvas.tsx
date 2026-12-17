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

// Exact campfire flame coordinates in wild-west-photo.jpg (16:9, bg-bottom)
const FIRE_NORM_X = 0.671;
const FIRE_NORM_Y = 0.705;

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  phase: number;
}

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

interface DesertStar {
  nx: number;
  ny: number;
  r: number;
  phase: number;
  speed: number;
}

export default function WildWestCanvas() {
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

    const stars: DesertStar[] = Array.from({ length: 58 }).map(() => ({
      nx: 0.02 + Math.random() * 0.96,
      ny: 0.03 + Math.random() * 0.36,
      r: 0.65 + Math.random() * 1.15,
      phase: Math.random() * Math.PI * 2,
      speed: 1.0 + Math.random() * 2.2,
    }));

    const embers: Ember[] = [];
    const smokes: SmokePuff[] = [];
    let lastEmberSpawn = 0;
    let lastSmokeSpawn = 0;
    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothEnergy = 0.08;
    let smoothBass = 0.08;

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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.14;
      smoothBass += (bands.bass - smoothBass) * 0.16;

      ctx.clearRect(0, 0, width, height);

      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);
      const fireX = layout.offsetX + FIRE_NORM_X * layout.drawW;
      const fireY = layout.offsetY + FIRE_NORM_Y * layout.drawH;

      // 1. Twinkling Desert Twilight Stars
      for (const s of stars) {
        const twinkle = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * s.speed + s.phase), 2);
        const sx = s.nx * width;
        const sy = s.ny * height;
        ctx.fillStyle = `rgba(235, 244, 255, ${twinkle * (zen ? 0.72 : 0.48)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Occasional delicate shooting star high above Monument Valley
      if (!reducedMotion) {
        const period = 18.0;
        const cycle = Math.floor(t / period);
        const localT = t % period;
        if (localT < 0.95) {
          const p = localT / 0.95;
          const seed = Math.sin(cycle * 91.7) * 0.5 + 0.5;
          const sx0 = width * (0.14 + seed * 0.55);
          const sy0 = height * (0.08 + ((seed * 3.7) % 1) * 0.14);
          const headX = sx0 + p * width * 0.22;
          const headY = sy0 + p * height * 0.10;
          const tailX = headX - width * 0.065;
          const tailY = headY - height * 0.03;
          const fade = Math.sin(p * Math.PI);
          const grad = ctx.createLinearGradient(headX, headY, tailX, tailY);
          grad.addColorStop(0, `rgba(255, 250, 235, ${0.85 * fade})`);
          grad.addColorStop(1, 'rgba(255, 240, 210, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(headX, headY);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
        }
      }

      // 2. Live Crackling Campfire Glow (multi-frequency organic wood-fire flicker)
      const flicker = reducedMotion
        ? 1.0
        : 0.85
          + 0.08 * Math.sin(t * 8.4)
          + 0.05 * Math.sin(t * 15.1 + 1.2)
          + 0.04 * Math.sin(t * 24.7 + 0.5)
          + (playing ? smoothBass * 0.18 : 0);

      // 2a. Soft rising campfire smoke wisps
      if (!reducedMotion && now - lastSmokeSpawn > 380) {
        lastSmokeSpawn = now;
        smokes.push({
          x: fireX + (Math.random() - 0.5) * layout.drawW * 0.025,
          y: fireY - layout.drawH * 0.06,
          vx: 0.18 + Math.random() * 0.35,
          vy: -0.55 - Math.random() * 0.45,
          r: layout.drawH * (0.024 + Math.random() * 0.02),
          life: 0,
          maxLife: 3.0 + Math.random() * 1.4,
        });
      }
      for (let i = smokes.length - 1; i >= 0; i--) {
        const sm = smokes[i];
        sm.life += 0.016;
        sm.x += sm.vx + Math.sin(t * 0.9 + i) * 0.2;
        sm.y += sm.vy;
        sm.r += 0.22;
        if (sm.life >= sm.maxLife) {
          smokes.splice(i, 1);
          continue;
        }
        const a = Math.sin((sm.life / sm.maxLife) * Math.PI) * 0.085;
        const g = ctx.createRadialGradient(sm.x, sm.y, 1, sm.x, sm.y, sm.r);
        g.addColorStop(0, `rgba(180, 165, 155, ${a})`);
        g.addColorStop(1, 'rgba(120, 110, 115, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2b. Wide warm firelight wash across wagon wheel, saddle & desert floor
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const wideR = layout.drawH * (0.34 + (flicker - 0.85) * 0.18);
      const wideGrad = ctx.createRadialGradient(
        fireX - layout.drawW * 0.015,
        fireY + layout.drawH * 0.055,
        layout.drawH * 0.02,
        fireX - layout.drawW * 0.015,
        fireY + layout.drawH * 0.055,
        wideR
      );
      wideGrad.addColorStop(0, `rgba(255, 148, 36, ${0.26 * flicker})`);
      wideGrad.addColorStop(0.45, `rgba(234, 88, 12, ${0.12 * flicker})`);
      wideGrad.addColorStop(1, 'rgba(180, 45, 0, 0)');
      ctx.fillStyle = wideGrad;
      ctx.beginPath();
      ctx.arc(fireX - layout.drawW * 0.015, fireY + layout.drawH * 0.055, wideR, 0, Math.PI * 2);
      ctx.fill();

      // 2c. Hot dancing flame core right on the campfire flames
      const flameShiftX = reducedMotion ? 0 : Math.sin(t * 11.5) * 2.5;
      const flameShiftY = reducedMotion ? 0 : Math.cos(t * 9.2) * 3.0;
      const coreR = layout.drawH * (0.095 * flicker);
      const coreGrad = ctx.createRadialGradient(
        fireX + flameShiftX,
        fireY + flameShiftY,
        2,
        fireX + flameShiftX,
        fireY + flameShiftY,
        coreR
      );
      coreGrad.addColorStop(0, `rgba(255, 245, 195, ${Math.min(0.92, 0.56 * flicker)})`);
      coreGrad.addColorStop(0.38, `rgba(255, 162, 42, ${0.34 * flicker})`);
      coreGrad.addColorStop(1, 'rgba(255, 90, 10, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(fireX + flameShiftX, fireY + flameShiftY, coreR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3. Swirling Glowing Campfire Embers & Sparks
      const spawnInterval = playing ? (zen ? 65 : 100) : 130;
      if (!reducedMotion && now - lastEmberSpawn > spawnInterval) {
        lastEmberSpawn = now;
        embers.push({
          x: fireX + (Math.random() - 0.5) * layout.drawW * 0.045,
          y: fireY + (Math.random() - 0.3) * layout.drawH * 0.03,
          vx: (Math.random() - 0.35) * 0.95,
          vy: -(0.9 + Math.random() * 1.55 + (playing ? smoothEnergy * 0.8 : 0)),
          life: 0,
          maxLife: 1.5 + Math.random() * 1.6,
          size: 1.0 + Math.random() * 2.0,
          phase: Math.random() * Math.PI * 2,
        });
      }

      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.life += 0.016;
        e.x += e.vx + Math.sin(t * 3.2 + e.phase) * 0.45;
        e.y += e.vy;
        e.vy *= 0.994;
        if (e.life >= e.maxLife) {
          embers.splice(i, 1);
          continue;
        }
        const progress = e.life / e.maxLife;
        const a = Math.sin(progress * Math.PI) * 0.92;
        const gCol = Math.round(235 - progress * 150);
        const bCol = Math.round(130 - progress * 115);
        ctx.save();
        ctx.shadowColor = `rgba(255, ${gCol}, 20, ${a})`;
        ctx.shadowBlur = 7;
        ctx.fillStyle = `rgba(255, ${gCol}, ${bCol}, ${a})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size * (1 - progress * 0.45), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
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
