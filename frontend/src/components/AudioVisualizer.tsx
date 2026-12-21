'use client';

import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  audioRef: React.RefObject<HTMLAudioElement>;
  isPlaying: boolean;
}

export default function AudioVisualizer({ audioRef, isPlaying }: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameId = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bars = 16;
    const width = canvas.width;
    const height = canvas.height;
    const gradient = ctx.createLinearGradient(0, height, 0, 0);
    gradient.addColorStop(0, '#0284c7');
    gradient.addColorStop(1, '#38bdf8');
    let stopped = false;

    const renderFrame = () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.hidden) {
        animationFrameId.current = null;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = gradient;

      for (let i = 0; i < bars; i++) {
        const barWidth = width / bars - 2;
        // Generate smooth visualizer bars during playback
        const barHeight = isPlaying
          ? Math.sin(Date.now() / 150 + i * 0.5) * (height / 2.5) + height / 2.2
          : 4;

        const x = i * (barWidth + 2);
        const y = height - barHeight;
        ctx.fillRect(x, y, barWidth, barHeight);
      }

      if (isPlaying) {
        animationFrameId.current = requestAnimationFrame(renderFrame);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (animationFrameId.current) {
          cancelAnimationFrame(animationFrameId.current);
          animationFrameId.current = null;
        }
      } else if (isPlaying && animationFrameId.current === null) {
        animationFrameId.current = requestAnimationFrame(renderFrame);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    renderFrame();

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
        animationFrameId.current = null;
      }
    };
  }, [isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      width={120}
      height={28}
      className="rounded overflow-hidden"
    />
  );
}
