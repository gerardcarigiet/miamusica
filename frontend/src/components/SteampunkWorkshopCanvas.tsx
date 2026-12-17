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

// Exact light & steam sources in steampunk-photo.jpg (16:9, bg-bottom)
const BOILER_FIRE = { nx: 0.700, ny: 0.672 };
const EDISON_LAMP = { nx: 0.606, ny: 0.605 };
const OIL_LAMP = { nx: 0.842, ny: 0.655 };
const STEAM_VENT = { nx: 0.705, ny: 0.48 };

interface SteamWisp {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

export default function SteampunkWorkshopCanvas() {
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

    const steam: SteamWisp[] = [];
    let lastSteamSpawn = 0;
    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothBass = 0.08;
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
      smoothBass += (bands.bass - smoothBass) * 0.14;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);
      const layout = computeCoverLayout(width, height, 16 / 9, 1.0);

      // 1. Soft Rising Copper Boiler Steam Wisps
      const ventX = layout.offsetX + STEAM_VENT.nx * layout.drawW;
      const ventY = layout.offsetY + STEAM_VENT.ny * layout.drawH;
      if (!reducedMotion && now - lastSteamSpawn > (playing ? 260 : 420)) {
        lastSteamSpawn = now;
        steam.push({
          x: ventX + (Math.random() - 0.5) * layout.drawW * 0.03,
          y: ventY,
          vx: (Math.random() - 0.45) * 0.3,
          vy: -(0.55 + Math.random() * 0.55),
          r: layout.drawH * (0.025 + Math.random() * 0.022),
          life: 0,
          maxLife: 2.8 + Math.random() * 1.4,
        });
      }
      for (let i = steam.length - 1; i >= 0; i--) {
        const st = steam[i];
        st.life += 0.016;
        st.x += st.vx + Math.sin(t * 0.8 + i) * 0.2;
        st.y += st.vy;
        st.r += 0.25;
        if (st.life >= st.maxLife) {
          steam.splice(i, 1);
          continue;
        }
        const a = Math.sin((st.life / st.maxLife) * Math.PI) * (zen ? 0.11 : 0.075);
        const g = ctx.createRadialGradient(st.x, st.y, 1, st.x, st.y, st.r);
        g.addColorStop(0, `rgba(220, 225, 232, ${a})`);
        g.addColorStop(1, 'rgba(180, 190, 200, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Live Flickering Boiler Firebox, Edison Bulb & Brass Oil Lamp
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const fireFlicker = reducedMotion
        ? 1.0
        : 0.85 + 0.08 * Math.sin(t * 8.2) + 0.05 * Math.sin(t * 15.6) + (playing ? smoothBass * 0.20 : 0);
      const bx = layout.offsetX + BOILER_FIRE.nx * layout.drawW;
      const by = layout.offsetY + BOILER_FIRE.ny * layout.drawH;
      const bR = layout.drawH * (0.16 * fireFlicker);
      const bGrad = ctx.createRadialGradient(bx, by, 2, bx, by, bR);
      bGrad.addColorStop(0, `rgba(255, 215, 125, ${0.46 * fireFlicker})`);
      bGrad.addColorStop(0.4, `rgba(245, 130, 32, ${0.22 * fireFlicker})`);
      bGrad.addColorStop(1, 'rgba(200, 70, 10, 0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(bx, by, bR, 0, Math.PI * 2);
      ctx.fill();

      const lamps = [
        { pos: EDISON_LAMP, r: 0.11, phase: 0.0 },
        { pos: OIL_LAMP, r: 0.12, phase: 2.1 },
      ];
      for (const lamp of lamps) {
        const lx = layout.offsetX + lamp.pos.nx * layout.drawW;
        const ly = layout.offsetY + lamp.pos.ny * layout.drawH;
        const pulse = 0.90 + 0.06 * Math.sin(t * 5.2 + lamp.phase) + (playing ? smoothEnergy * 0.12 : 0);
        const lr = layout.drawH * lamp.r * pulse;
        const lGrad = ctx.createRadialGradient(lx, ly, 1, lx, ly, lr);
        lGrad.addColorStop(0, `rgba(255, 240, 185, ${0.38 * pulse})`);
        lGrad.addColorStop(0.45, `rgba(255, 182, 72, ${0.16 * pulse})`);
        lGrad.addColorStop(1, 'rgba(255, 140, 30, 0)');
        ctx.fillStyle = lGrad;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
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
