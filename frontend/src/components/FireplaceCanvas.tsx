'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import {
  getLivingWorldDpr,
  getTargetFrameIntervalMs,
} from '@/lib/webglHelpers';

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  phase: number;
  swirl: number;
  bokeh: boolean;
}

export default function FireplaceCanvas() {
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

    const embers: Ember[] = [];
    let lastSpawn = 0;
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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.14;

      ctx.clearRect(0, 0, width, height);

      // Spawn turbulent glowing embers & bokeh sparks across the full width of the log bed
      const spawnInterval = playing ? (zen ? 38 : 65) : (zen ? 58 : 95);
      if (!reducedMotion && now - lastSpawn > spawnInterval) {
        lastSpawn = now;
        const bokeh = Math.random() < 0.22;
        embers.push({
          x: width * (0.08 + Math.random() * 0.84),
          y: height * (0.72 + Math.random() * 0.24),
          vx: (Math.random() - 0.5) * 1.4,
          vy: -(1.4 + Math.random() * 2.8 + (playing ? smoothEnergy * 1.4 : 0)),
          life: 0,
          maxLife: bokeh ? 1.8 + Math.random() * 1.4 : 1.4 + Math.random() * 1.8,
          size: bokeh ? 3.2 + Math.random() * 4.5 : 1.0 + Math.random() * 2.2,
          phase: Math.random() * Math.PI * 2,
          swirl: 0.45 + Math.random() * 1.15,
          bokeh,
        });
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.life += 0.016;
        e.x += e.vx + Math.sin(t * 2.8 + e.phase) * e.swirl;
        e.y += e.vy;
        e.vy *= 0.996;
        if (e.life >= e.maxLife || e.y < -30) {
          embers.splice(i, 1);
          continue;
        }
        const prog = e.life / e.maxLife;
        const flicker = 0.68 + 0.32 * Math.sin(t * 16.0 + e.phase * 5.0);
        const alpha = Math.sin(prog * Math.PI) * flicker * (e.bokeh ? 0.52 : 0.95);
        const gCol = Math.round(240 - prog * 165);
        const bCol = Math.round(145 - prog * 130);

        if (e.bokeh) {
          const r = e.size * (1.2 + prog * 0.4);
          const grad = ctx.createRadialGradient(e.x, e.y, 0.5, e.x, e.y, r * 2.0);
          grad.addColorStop(0, `rgba(255, ${gCol}, ${bCol}, ${alpha})`);
          grad.addColorStop(0.55, `rgba(255, ${Math.round(gCol * 0.65)}, 20, ${alpha * 0.45})`);
          grad.addColorStop(1, 'rgba(200, 40, 0, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(e.x, e.y, r * 2.0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.shadowColor = `rgba(255, ${gCol}, 20, ${alpha})`;
          ctx.shadowBlur = 8;
          ctx.fillStyle = `rgba(255, ${gCol}, ${bCol}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.size * (1 - prog * 0.45), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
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
