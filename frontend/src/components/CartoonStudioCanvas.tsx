'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { createBeatDetector, sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import { getLivingWorldDpr, getTargetFrameIntervalMs } from '@/lib/webglHelpers';

interface ComicBurst {
  nx: number;
  ny: number;
  label: string;
  bg: string;
  fg: string;
  angle: number;
  scale: number;
  phase: number;
  spikes: number;
}

interface FloatingDoodle {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  glyph: string;
  color: string;
  size: number;
  rot: number;
  vrot: number;
}

const BURSTS: ComicBurst[] = [
  { nx: 0.14, ny: 0.24, label: 'BOING!', bg: '#ffdf00', fg: '#111827', angle: -0.18, scale: 1, phase: 0, spikes: 12 },
  { nx: 0.86, ny: 0.22, label: 'GROOVE!', bg: '#ff5e7e', fg: '#ffffff', angle: 0.15, scale: 1.05, phase: 1.7, spikes: 14 },
  { nx: 0.12, ny: 0.74, label: 'ZAP!', bg: '#38bdf8', fg: '#111827', angle: 0.12, scale: 0.92, phase: 3.1, spikes: 10 },
  { nx: 0.88, ny: 0.72, label: 'POW!', bg: '#ff8c1a', fg: '#ffffff', angle: -0.14, scale: 0.96, phase: 4.5, spikes: 12 },
];

const DOODLE_GLYPHS = ['♪', '♫', '★', '⚡', '✦', '♬'];
const DOODLE_COLORS = ['#ff8c1a', '#2563eb', '#ec4899', '#16a34a', '#9333ea', '#ef4444'];

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  spikes: number
) {
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / spikes;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export default function CartoonStudioCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isMobile = window.innerWidth < 768;
    const dpr = getLivingWorldDpr(isMobile);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const doodles: FloatingDoodle[] = Array.from({ length: 18 }, (_, i) => ({
      nx: (i * 0.173 + 0.08) % 1,
      ny: (i * 0.271 + 0.1) % 1,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.008 + (i % 4) * 0.004)),
      vy: -(0.012 + (i % 5) * 0.005),
      glyph: DOODLE_GLYPHS[i % DOODLE_GLYPHS.length],
      color: DOODLE_COLORS[i % DOODLE_COLORS.length],
      size: 20 + (i % 4) * 8,
      rot: (i % 5) * 0.3 - 0.6,
      vrot: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 3) * 0.2),
    }));

    const barCount = 24;
    const barHeights = new Float32Array(barCount);
    const beatDetector = createBeatDetector();

    let rafId = 0;
    let lastFrameMs = 0;
    let prevTimeMs = performance.now();

    const render = (nowMs: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden || useNavStore.getState().flightMode) return;

      const isPlaying = usePlayerStore.getState().isPlaying;
      const interval = isPlaying ? getTargetFrameIntervalMs(isMobile) : 55;
      if (nowMs - lastFrameMs < interval) return;
      const dt = Math.min(0.08, (nowMs - prevTimeMs) / 1000);
      lastFrameMs = nowMs;
      prevTimeMs = nowMs;

      const t = nowMs / 1000;
      const audio = sampleLivingWorldAudio(t, isPlaying);
      const beat = beatDetector.update(audio, nowMs, t, isPlaying);

      // 1. Warm comic-paper sky gradient
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#fffef0');
      bgGrad.addColorStop(0.55, '#fff6cc');
      bgGrad.addColorStop(1, '#ffe89e');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Rotating Pop-Art sunburst rays from top-right corner
      ctx.save();
      const sunX = width * 0.88;
      const sunY = height * 0.14;
      const maxRay = Math.hypot(width, height) * 1.15;
      ctx.translate(sunX, sunY);
      ctx.rotate(t * (isPlaying ? 0.12 : 0.04));
      const rays = 16;
      ctx.fillStyle = `rgba(255, 140, 26, ${(0.075 + beat.beatPulse * 0.045).toFixed(3)})`;
      for (let i = 0; i < rays; i++) {
        const a0 = (i * Math.PI * 2) / rays;
        const a1 = a0 + Math.PI / rays;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * maxRay, Math.sin(a0) * maxRay);
        ctx.lineTo(Math.cos(a1) * maxRay, Math.sin(a1) * maxRay);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3. Ben-Day halftone dots along corners
      const dotSpacing = 28;
      ctx.fillStyle = 'rgba(234, 88, 12, 0.11)';
      for (let y = 14; y < height; y += dotSpacing) {
        for (let x = 14; x < width; x += dotSpacing) {
          const edgeDist = Math.min(x / width, (width - x) / width, y / height, (height - y) / height);
          if (edgeDist > 0.24) continue;
          const r = (1 - edgeDist / 0.24) * (3.2 + beat.beatPulse * 1.1);
          ctx.beginPath();
          ctx.arc(x + ((y / dotSpacing) % 2) * 10, y, Math.max(0.8, r), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Floating comic music doodles that boing on beats
      for (const d of doodles) {
        d.nx = (d.nx + d.vx * dt + 1) % 1;
        d.ny = (d.ny + d.vy * dt + 1) % 1;
        d.rot += d.vrot * dt;

        const px = d.nx * width;
        const py = d.ny * height;
        const boing = 1 + beat.beatPulse * 0.28;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(d.rot);
        ctx.scale(boing, boing);
        ctx.font = `900 ${d.size}px "Comic Sans MS", "Fredoka", ui-rounded, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Crisp comic ink shadow
        ctx.fillStyle = 'rgba(17, 24, 39, 0.22)';
        ctx.fillText(d.glyph, 3, 3);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(17, 24, 39, 0.35)';
        ctx.strokeText(d.glyph, 0, 0);
        ctx.fillStyle = d.color;
        ctx.globalAlpha = 0.42 + audio.energy * 0.22;
        ctx.fillText(d.glyph, 0, 0);
        ctx.restore();
      }

      // 5. Corner Pop-Art Comic Action Bursts (subtle behind UI cards)
      for (let idx = 0; idx < BURSTS.length; idx++) {
        const b = BURSTS[idx];
        const bx = b.nx * width;
        const by = b.ny * height;
        const pulse =
          1 +
          Math.sin(t * 2.2 + b.phase) * 0.04 +
          (beat.barBeat === idx ? beat.beatPulse * 0.22 : beat.beatPulse * 0.06);
        const radius = Math.min(width, height) * 0.072 * b.scale * pulse;

        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(b.angle + Math.sin(t * 1.4 + b.phase) * 0.05);
        ctx.globalAlpha = 0.24 + audio.energy * 0.16;

        // Hard offset shadow
        ctx.save();
        ctx.translate(5, 5);
        drawStarburst(ctx, 0, 0, radius, radius * 0.62, b.spikes);
        ctx.fillStyle = '#111827';
        ctx.fill();
        ctx.restore();

        // Main comic starburst
        drawStarburst(ctx, 0, 0, radius, radius * 0.62, b.spikes);
        ctx.fillStyle = b.bg;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#111827';
        ctx.stroke();

        ctx.font = `900 ${Math.max(12, Math.round(radius * 0.34))}px "Comic Sans MS", ui-rounded, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = b.fg;
        ctx.fillText(b.label, 0, 1);
        ctx.restore();
      }

      // 6. Bouncing Comic Equalizer Pillars along bottom edge
      const gap = 8;
      const totalW = width - 48;
      const barW = Math.max(8, (totalW - gap * (barCount - 1)) / barCount);
      const maxBarH = Math.min(130, height * 0.16);
      const palette = ['#ff8c1a', '#ff5e7e', '#38bdf8', '#facc15', '#22c55e', '#a855f7'];

      for (let i = 0; i < barCount; i++) {
        const wave = Math.abs(Math.sin(t * (2.6 + (i % 5) * 0.35) + i * 0.45));
        const bandEnergy = i < 8 ? audio.bass : i < 16 ? audio.mid : audio.treble;
        const target = isPlaying
          ? Math.min(1, 0.16 + bandEnergy * 0.95 * (0.55 + wave * 0.55) + beat.beatPulse * 0.18)
          : 0.1 + wave * 0.08;
        barHeights[i] += (target - barHeights[i]) * Math.min(1, dt * 11);

        const bh = barHeights[i] * maxBarH;
        const x = 24 + i * (barW + gap);
        const y = height - bh;

        ctx.save();
        ctx.globalAlpha = 0.28 + audio.energy * 0.16;
        // Comic ink shadow
        ctx.fillStyle = '#111827';
        ctx.fillRect(x + 3, y + 3, barW, bh);
        // Colored comic bar
        ctx.fillStyle = palette[i % palette.length];
        ctx.fillRect(x, y, barW, bh);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#111827';
        ctx.strokeRect(x, y, barW, bh);
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
