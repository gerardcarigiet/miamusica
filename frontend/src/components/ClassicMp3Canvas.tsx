'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { createBeatDetector, sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import { getLivingWorldDpr, getTargetFrameIntervalMs } from '@/lib/webglHelpers';

export default function ClassicMp3Canvas() {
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

    const bandCount = 36;
    const levels = new Float32Array(bandCount);
    const peaks = new Float32Array(bandCount);
    const beatDetector = createBeatDetector();

    let rafId = 0;
    let lastFrameMs = 0;
    let prevTimeMs = performance.now();

    const render = (nowMs: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden || useNavStore.getState().flightMode) return;

      const state = usePlayerStore.getState();
      const isPlaying = state.isPlaying;
      const interval = isPlaying ? getTargetFrameIntervalMs(isMobile) : 55;
      if (nowMs - lastFrameMs < interval) return;
      const dt = Math.min(0.08, (nowMs - prevTimeMs) / 1000);
      lastFrameMs = nowMs;
      prevTimeMs = nowMs;

      const t = nowMs / 1000;
      const audio = sampleLivingWorldAudio(t, isPlaying);
      const beat = beatDetector.update(audio, nowMs, t, isPlaying);

      // 1. Brushed gunmetal steel chassis background
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#181c22');
      bg.addColorStop(0.5, '#0e1115');
      bg.addColorStop(1, '#080a0d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle horizontal brushed-steel micro-lines
      ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
      for (let y = 0; y < height; y += 6) {
        ctx.fillRect(0, y, width, 1);
      }

      // 2. Classic phosphor-green CRT oscilloscope across upper-mid backdrop
      const oscY = height * 0.24;
      const oscAmp = (isPlaying ? 18 + audio.energy * 48 + beat.beatPulse * 24 : 6);
      ctx.save();
      ctx.strokeStyle = `rgba(0, 255, 65, ${(0.22 + audio.energy * 0.22).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.shadowColor = '#00ff41';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      const samples = 96;
      for (let i = 0; i <= samples; i++) {
        const frac = i / samples;
        const x = frac * width;
        const env = Math.sin(frac * Math.PI);
        const wave =
          Math.sin(frac * 18 + t * 5.2) * (0.55 + audio.bass * 0.6) +
          Math.sin(frac * 42 - t * 8.4) * (0.28 + audio.mid * 0.45) +
          Math.cos(frac * 78 + t * 11.5) * (0.12 + audio.treble * 0.35);
        const y = oscY + wave * oscAmp * env;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // 3. Classic 1999 36-Band Green -> Yellow -> Red Peak-Hold Spectrum Analyzer
      const gap = 5;
      const padX = 24;
      const barW = Math.max(5, (width - padX * 2 - gap * (bandCount - 1)) / bandCount);
      const maxH = Math.min(180, height * 0.22);
      const segH = 6;
      const segGap = 2;
      const baseY = height - 92;

      for (let i = 0; i < bandCount; i++) {
        const norm = i / (bandCount - 1);
        const bandVal = norm < 0.28 ? audio.bass : norm < 0.68 ? audio.mid : audio.treble;
        const ripple = 0.55 + 0.45 * Math.sin(t * (3.2 + (i % 7) * 0.45) + i * 0.62);
        const target = isPlaying
          ? Math.min(1, 0.08 + bandVal * 0.95 * ripple + (norm < 0.3 ? beat.beatPulse * 0.22 : 0))
          : 0.05 + 0.04 * ripple;

        const speed = target > levels[i] ? 18 : 7;
        levels[i] += (target - levels[i]) * Math.min(1, dt * speed);
        if (levels[i] >= peaks[i]) {
          peaks[i] = levels[i];
        } else {
          peaks[i] = Math.max(levels[i], peaks[i] - dt * 0.35);
        }

        const x = padX + i * (barW + gap);
        const segCount = Math.floor((levels[i] * maxH) / (segH + segGap));
        const totalSegs = Math.floor(maxH / (segH + segGap));

        for (let s = 0; s < segCount; s++) {
          const frac = s / Math.max(1, totalSegs);
          const sy = baseY - (s + 1) * (segH + segGap);
          if (frac > 0.8) ctx.fillStyle = 'rgba(239, 68, 68, 0.52)';
          else if (frac > 0.55) ctx.fillStyle = 'rgba(250, 204, 21, 0.48)';
          else ctx.fillStyle = 'rgba(0, 255, 65, 0.42)';
          ctx.fillRect(x, sy, barW, segH);
        }

        // Peak-hold cap
        const peakY = baseY - Math.max(segH, peaks[i] * maxH);
        ctx.fillStyle = 'rgba(217, 255, 226, 0.72)';
        ctx.fillRect(x, peakY, barW, 3);
      }

      // 4. Subtle scrolling LCD marquee at top-right
      const trackLabel = state.currentTrack
        ? `${state.currentTrack.artist} - ${state.currentTrack.title}`.toUpperCase()
        : 'MIAMUSICA 99 · HI-FI DIGITAL AUDIO';
      const ticker = `*** ${trackLabel} *** 44 KHZ STEREO · 320 KBPS ***`;
      ctx.save();
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(0, 255, 65, 0.24)';
      const textW = ctx.measureText(ticker).width;
      const offset = ((t * 36) % (textW + 180));
      ctx.fillText(ticker, width - offset, 26);
      ctx.restore();

      // 5. Crisp CRT phosphor scanline overlay
      ctx.fillStyle = 'rgba(0, 255, 65, 0.045)';
      for (let y = 0; y < height; y += 4) {
        ctx.fillRect(0, y, width, 1);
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
