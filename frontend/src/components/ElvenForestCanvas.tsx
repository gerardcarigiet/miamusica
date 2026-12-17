'use client';

import React, { useEffect, useRef } from 'react';

interface Fairy {
  baseX: number;
  baseY: number;
  ampX: number;
  ampY: number;
  freqX: number;
  freqY: number;
  phase: number;
  size: number;
  wingSpeed: number;
  hue: string;
  core: string;
  x: number;
  y: number;
  vx: number;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Firefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  speed: number;
  gold: boolean;
}

export default function ElvenForestCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    // 5 luminous flying elves with organic figure-8 flight paths
    const fairies: Fairy[] = [
      { baseX: 0.72, baseY: 0.30, ampX: 0.16, ampY: 0.11, freqX: 0.24, freqY: 0.37, phase: 0.2, size: 11, wingSpeed: 14, hue: 'rgba(110, 231, 183, 0.85)', core: '#fef08a', x: 0, y: 0, vx: 1 },
      { baseX: 0.35, baseY: 0.26, ampX: 0.18, ampY: 0.10, freqX: 0.19, freqY: 0.31, phase: 2.1, size: 9.5, wingSpeed: 16, hue: 'rgba(253, 224, 71, 0.85)', core: '#fffbeb', x: 0, y: 0, vx: 1 },
      { baseX: 0.82, baseY: 0.62, ampX: 0.13, ampY: 0.13, freqX: 0.28, freqY: 0.22, phase: 4.0, size: 10, wingSpeed: 15, hue: 'rgba(52, 211, 153, 0.85)', core: '#ecfdf5', x: 0, y: 0, vx: -1 },
      { baseX: 0.54, baseY: 0.52, ampX: 0.21, ampY: 0.14, freqX: 0.17, freqY: 0.29, phase: 5.2, size: 8.5, wingSpeed: 18, hue: 'rgba(167, 243, 208, 0.85)', core: '#fef9c3', x: 0, y: 0, vx: 1 },
      { baseX: 0.24, baseY: 0.68, ampX: 0.14, ampY: 0.10, freqX: 0.22, freqY: 0.33, phase: 1.3, size: 9, wingSpeed: 15.5, hue: 'rgba(251, 191, 36, 0.85)', core: '#fef08a', x: 0, y: 0, vx: -1 },
    ];

    const dust: DustParticle[] = [];
    const fireflies: Firefly[] = Array.from({ length: 42 }).map((_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.35,
      vy: -0.15 - Math.random() * 0.28,
      radius: 1.5 + Math.random() * 2.4,
      phase: Math.random() * Math.PI * 2,
      speed: 1.2 + Math.random() * 2.0,
      gold: i % 3 !== 0,
    }));

    let rafId = 0;
    const start = performance.now();

    const drawFairy = (f: Fairy, t: number) => {
      const flap = Math.sin(t * f.wingSpeed + f.phase);
      const wingSpread = 0.45 + 0.55 * Math.abs(flap);
      const dir = f.vx >= 0 ? 1 : -1;

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(dir, 1);

      // Soft magical aura glow
      const aura = ctx.createRadialGradient(0, 0, 1, 0, 0, f.size * 3.4);
      aura.addColorStop(0, 'rgba(254, 240, 138, 0.65)');
      aura.addColorStop(0.4, f.hue.replace('0.85', '0.26'));
      aura.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, f.size * 3.4, 0, Math.PI * 2);
      ctx.fill();

      // Animated luminous upper & lower elfin wings
      ctx.fillStyle = f.hue;
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 12;

      // Upper back wing
      ctx.save();
      ctx.rotate(-0.55 - wingSpread * 0.55);
      ctx.beginPath();
      ctx.ellipse(-f.size * 0.75, -f.size * 0.2, f.size * 1.15 * wingSpread, f.size * 0.42, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Lower back wing
      ctx.save();
      ctx.rotate(0.25 + wingSpread * 0.35);
      ctx.beginPath();
      ctx.ellipse(-f.size * 0.55, f.size * 0.35, f.size * 0.78 * wingSpread, f.size * 0.28, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Delicate glowing silhouette body & head
      ctx.fillStyle = f.core;
      ctx.beginPath();
      ctx.ellipse(0, 0, f.size * 0.28, f.size * 0.62, 0.18, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(f.size * 0.14, -f.size * 0.72, f.size * 0.24, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      return () => window.removeEventListener('resize', onResize);
    }

    const render = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(render);
        return;
      }
      const t = (now - start) * 0.001;
      ctx.clearRect(0, 0, width, height);

      // 1. Pulsing Forest Fireflies
      for (const ff of fireflies) {
        ff.x += ff.vx + Math.sin(t * 0.8 + ff.phase) * 0.22;
        ff.y += ff.vy;
        if (ff.y < -12) {
          ff.y = height + 12;
          ff.x = Math.random() * width;
        }
        if (ff.x < -12) ff.x = width + 12;
        if (ff.x > width + 12) ff.x = -12;

        const alpha = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * ff.speed + ff.phase));
        const g = ctx.createRadialGradient(ff.x, ff.y, 0.2, ff.x, ff.y, ff.radius * 4.2);
        if (ff.gold) {
          g.addColorStop(0, `rgba(254, 240, 138, ${alpha})`);
          g.addColorStop(0.5, `rgba(251, 191, 36, ${alpha * 0.45})`);
          g.addColorStop(1, 'rgba(251, 191, 36, 0)');
        } else {
          g.addColorStop(0, `rgba(167, 243, 208, ${alpha})`);
          g.addColorStop(0.5, `rgba(52, 211, 153, ${alpha * 0.4})`);
          g.addColorStop(1, 'rgba(52, 211, 153, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ff.x, ff.y, ff.radius * 4.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Update & draw Fairy Dust Trail
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.008; // gentle sparkle gravity
        p.life += 1;
        if (p.life >= p.maxLife) {
          dust.splice(i, 1);
          continue;
        }
        const a = 1 - p.life / p.maxLife;
        ctx.fillStyle = p.color.replace('ALPHA', (a * 0.85).toFixed(2));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Update & draw Flying Luminous Elves
      for (const f of fairies) {
        const nextX = (f.baseX + Math.sin(t * f.freqX + f.phase) * f.ampX) * width;
        const nextY = (f.baseY + Math.cos(t * f.freqY + f.phase * 1.3) * f.ampY) * height;
        if (f.x !== 0) {
          f.vx = nextX - f.x;
        }
        f.x = nextX;
        f.y = nextY;

        if (Math.random() < 0.45 && dust.length < 180) {
          dust.push({
            x: f.x + (Math.random() - 0.5) * 6,
            y: f.y + (Math.random() - 0.5) * 6,
            vx: (Math.random() - 0.5) * 0.45,
            vy: 0.15 + Math.random() * 0.4,
            life: 0,
            maxLife: 38 + Math.random() * 32,
            size: 1.4 + Math.random() * 1.8,
            color: Math.random() > 0.4 ? 'rgba(254, 240, 138, ALPHA)' : 'rgba(110, 231, 183, ALPHA)',
          });
        }

        drawFairy(f, t);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#03120c]">
      {/* Photorealistic Enchanted Forest with Woodland Animals */}
      <div
        className="earth-orbital-drift absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/skins/elven-forest.webp')" }}
      />
      {/* Gentle Breathing Sunbeam Overlay */}
      <div
        className="absolute inset-0 opacity-30 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 72% 12%, rgba(254, 240, 138, 0.25) 0%, rgba(16, 185, 129, 0.08) 42%, transparent 72%)',
        }}
      />
      {/* Soft Readability Vignette keeping Stag, Fox & Owl Vivid */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 68% 54%, rgba(3, 18, 12, 0.08) 0%, rgba(2, 12, 8, 0.56) 80%)',
        }}
      />
      {/* Live Animated Flying Luminous Elves, Fairy Dust & Fireflies */}
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full block pointer-events-none" />
    </div>
  );
}
