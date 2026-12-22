'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { createBeatDetector, sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import { getLivingWorldDpr, getTargetFrameIntervalMs } from '@/lib/webglHelpers';

interface StudioDust {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
}

function drawAnalogVuMeter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  level: number,
  channelLabel: string,
  peakHot: boolean
) {
  ctx.save();

  // Recessed brushed bezel
  ctx.fillStyle = '#16100b';
  ctx.strokeStyle = 'rgba(217, 155, 67, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();

  // Warm backlit incandescent dial face
  const glow = ctx.createRadialGradient(x + w * 0.5, y + h * 0.92, w * 0.08, x + w * 0.5, y + h * 0.65, w * 0.72);
  glow.addColorStop(0, '#ffdfa0');
  glow.addColorStop(0.55, '#f2b84b');
  glow.addColorStop(1, '#9c5c19');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.roundRect(x + 5, y + 5, w - 10, h - 10, 5);
  ctx.fill();

  // Scale arc & ticks (-20 dB .. 0 .. +3 dB)
  const pivotX = x + w * 0.5;
  const pivotY = y + h * 1.08;
  const arcR = Math.min(w * 0.44, h * 0.86);
  const startA = -Math.PI * 0.77;
  const endA = -Math.PI * 0.23;

  // Normal zone arc
  ctx.strokeStyle = '#2d1c0c';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, arcR, startA, startA + (endA - startA) * 0.72);
  ctx.stroke();

  // Red overload zone (+0 to +3 dB)
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, arcR, startA + (endA - startA) * 0.72, endA);
  ctx.stroke();

  // Tick marks
  const ticks = 11;
  for (let i = 0; i <= ticks; i++) {
    const frac = i / ticks;
    const a = startA + (endA - startA) * frac;
    const isRed = frac > 0.72;
    const inner = arcR - (i % 2 === 0 ? 8 : 5);
    ctx.strokeStyle = isRed ? '#b91c1c' : '#2d1c0c';
    ctx.lineWidth = i % 2 === 0 ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(pivotX + Math.cos(a) * inner, pivotY + Math.sin(a) * inner);
    ctx.lineTo(pivotX + Math.cos(a) * arcR, pivotY + Math.sin(a) * arcR);
    ctx.stroke();
  }

  // VU & Channel badge
  ctx.fillStyle = '#3b2410';
  ctx.font = 'bold 11px ui-serif, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`VU · ${channelLabel}`, pivotX, y + h * 0.58);

  // Red Peak LED in top-right corner
  ctx.beginPath();
  ctx.arc(x + w - 16, y + 16, 4, 0, Math.PI * 2);
  ctx.fillStyle = peakHot ? '#ef4444' : '#4a1b16';
  ctx.fill();
  if (peakHot) {
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Damped analog needle
  const clamped = Math.max(0.02, Math.min(1, level));
  const needleA = startA + (endA - startA) * clamped;
  ctx.strokeStyle = '#1c120a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pivotX, pivotY);
  ctx.lineTo(pivotX + Math.cos(needleA) * (arcR + 4), pivotY + Math.sin(needleA) * (arcR + 4));
  ctx.stroke();

  // Pivot cap
  ctx.fillStyle = '#291b0f';
  ctx.beginPath();
  ctx.arc(pivotX, pivotY - h * 0.12, 8, 0, Math.PI * 2);
  ctx.fill();

  // Subtle curved glass reflection
  const glass = ctx.createLinearGradient(x, y, x, y + h * 0.45);
  glass.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  glass.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.roundRect(x + 6, y + 6, w - 12, h * 0.4, 4);
  ctx.fill();

  ctx.restore();
}

export default function HiFiWalnutCanvas() {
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

    const dust: StudioDust[] = Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      r: 1 + (i % 3) * 0.9,
      vx: (i % 2 === 0 ? 1 : -1) * (0.003 + (i % 4) * 0.0015),
      vy: -(0.004 + (i % 5) * 0.0018),
      alpha: 0.14 + (i % 4) * 0.07,
      phase: i * 0.9,
    }));

    const beatDetector = createBeatDetector();
    let vuLeft = 0.08;
    let vuRight = 0.08;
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

      // 1. Deep vintage American Walnut wood backdrop
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#1b110b');
      bg.addColorStop(0.5, '#2b180e');
      bg.addColorStop(1, '#140c08');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle wood grain streaks
      ctx.strokeStyle = 'rgba(217, 138, 60, 0.045)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 24; i++) {
        const y = (i / 24) * height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(
          width * 0.33,
          y + Math.sin(i * 1.1) * 14,
          width * 0.66,
          y - Math.cos(i * 0.9) * 14,
          width,
          y
        );
        ctx.stroke();
      }

      // 2. Warm vacuum-tube incandescent ambient halo
      const tubeGlow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.85,
        20,
        width * 0.5,
        height * 0.85,
        Math.max(width, height) * 0.72
      );
      const glowStrength = 0.16 + audio.energy * 0.14 + beat.beatPulse * 0.08;
      tubeGlow.addColorStop(0, `rgba(251, 191, 36, ${glowStrength.toFixed(3)})`);
      tubeGlow.addColorStop(0.45, `rgba(217, 119, 6, ${(glowStrength * 0.45).toFixed(3)})`);
      tubeGlow.addColorStop(1, 'rgba(20, 12, 8, 0)');
      ctx.fillStyle = tubeGlow;
      ctx.fillRect(0, 0, width, height);

      // 3. Top champagne-brass trim bar & subtle FM tuning dial strip
      const trimGrad = ctx.createLinearGradient(0, 0, width, 0);
      trimGrad.addColorStop(0, '#4a260a');
      trimGrad.addColorStop(0.25, '#d99b43');
      trimGrad.addColorStop(0.5, '#fde68a');
      trimGrad.addColorStop(0.75, '#d99b43');
      trimGrad.addColorStop(1, '#4a260a');
      ctx.fillStyle = trimGrad;
      ctx.fillRect(0, 0, width, 4);

      // 4. Twin analog VU meters in lower corners (behind glass UI, vivid in Zen mode)
      const targetL = isPlaying
        ? Math.min(0.98, 0.18 + audio.bass * 0.72 + beat.beatPulse * 0.22 + Math.sin(t * 5.2) * 0.05)
        : 0.07 + Math.sin(t * 0.9) * 0.015;
      const targetR = isPlaying
        ? Math.min(0.98, 0.16 + audio.mid * 0.68 + audio.treble * 0.25 + beat.beatPulse * 0.16 + Math.cos(t * 4.7) * 0.05)
        : 0.07 + Math.cos(t * 0.85) * 0.015;

      // Authentic analog needle inertia (fast attack, smooth decay)
      const atkL = targetL > vuLeft ? 15 : 5.5;
      const atkR = targetR > vuRight ? 15 : 5.5;
      vuLeft += (targetL - vuLeft) * Math.min(1, dt * atkL);
      vuRight += (targetR - vuRight) * Math.min(1, dt * atkR);

      const meterW = Math.min(220, Math.max(135, width * 0.18));
      const meterH = meterW * 0.56;
      const meterY = height - meterH - 110;

      ctx.save();
      ctx.globalAlpha = 0.42 + audio.energy * 0.24;
      drawAnalogVuMeter(ctx, 28, meterY, meterW, meterH, vuLeft, 'L', vuLeft > 0.78);
      drawAnalogVuMeter(ctx, width - meterW - 28, meterY, meterW, meterH, vuRight, 'R', vuRight > 0.78);
      ctx.restore();

      // 5. Warm floating golden studio dust motes
      for (const p of dust) {
        p.x = (p.x + p.vx * dt + 1) % 1;
        p.y = (p.y + p.vy * dt + 1) % 1;
        const twinkle = 0.55 + 0.45 * Math.sin(t * 1.8 + p.phase);
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(253, 224, 138, ${(p.alpha * twinkle).toFixed(3)})`;
        ctx.fill();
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
