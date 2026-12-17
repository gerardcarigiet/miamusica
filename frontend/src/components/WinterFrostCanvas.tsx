'use client';

import React, { useEffect, useRef } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import { getLivingWorldDpr, getTargetFrameIntervalMs } from '@/lib/webglHelpers';

// Exact normalized coordinates of the hurricane lantern glass in winter-frost-fg.png (1440x810)
const FG_ASPECT = 1440 / 810;
const LANTERN_NORM_X = 0.665;
const LANTERN_NORM_Y = 0.752;

interface Snowflake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  depth: 0 | 1 | 2; // 0 = far tiny, 1 = mid, 2 = near soft bokeh
  crystal: boolean;
  alpha: number;
}

interface LanternMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

interface SnowSparkle {
  nx: number; // 0..1 relative to fg width
  ny: number; // 0.72..0.98 relative to fg height
  phase: number;
  speed: number;
  size: number;
}

export default function WinterFrostCanvas() {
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

    // 3-layer depth-of-field snowfall
    const flakes: Snowflake[] = Array.from({ length: 105 }).map((_, i) => {
      const depth: 0 | 1 | 2 = i < 46 ? 0 : i < 88 ? 1 : 2;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: depth === 0 ? -0.10 + Math.random() * 0.32 : depth === 1 ? -0.22 + Math.random() * 0.65 : -0.35 + Math.random() * 1.0,
        vy: depth === 0 ? 0.25 + Math.random() * 0.42 : depth === 1 ? 0.50 + Math.random() * 0.90 : 0.95 + Math.random() * 1.25,
        r: depth === 0 ? 0.85 + Math.random() * 1.05 : depth === 1 ? 1.5 + Math.random() * 2.0 : 3.0 + Math.random() * 3.2,
        phase: Math.random() * Math.PI * 2,
        depth,
        crystal: depth === 1 && i % 7 === 0,
        alpha: depth === 0 ? 0.20 + Math.random() * 0.30 : depth === 1 ? 0.38 + Math.random() * 0.42 : 0.14 + Math.random() * 0.22,
      };
    });

    // Subtle moonlit micro-sparkles twinkling on the snowdrifts
    const snowSparkles: SnowSparkle[] = Array.from({ length: 28 }).map(() => ({
      nx: 0.08 + Math.random() * 0.84,
      ny: 0.74 + Math.random() * 0.23,
      phase: Math.random() * Math.PI * 2,
      speed: 1.4 + Math.random() * 2.4,
      size: 1.0 + Math.random() * 1.4,
    }));

    // Warm golden frost/ember motes dancing inside the lantern's light cone
    const motes: LanternMote[] = [];
    let lastMoteSpawn = 0;

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothEnergy = 0.08;

    const drawSnowCrystal = (x: number, y: number, r: number, rot: number, alpha: number, color = '186, 230, 253') => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = `rgba(${color}, ${alpha})`;
      ctx.lineWidth = 1.05;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r * 1.55);
        ctx.moveTo(0, -r * 0.92);
        ctx.lineTo(-r * 0.34, -r * 1.25);
        ctx.moveTo(0, -r * 0.92);
        ctx.lineTo(r * 0.34, -r * 1.25);
        ctx.stroke();
      }
      ctx.restore();
    };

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
      smoothEnergy += (bands.energy - smoothEnergy) * 0.12;

      ctx.clearRect(0, 0, width, height);

      // Compute exact CSS `bg-cover bg-bottom` layout of winter-frost-fg.png (1440x810)
      const viewAspect = width / Math.max(1, height);
      let drawW: number;
      let drawH: number;
      let offsetX: number;
      let offsetY: number;
      if (viewAspect > FG_ASPECT) {
        drawW = width;
        drawH = width / FG_ASPECT;
        offsetX = 0;
        offsetY = height - drawH;
      } else {
        drawH = height;
        drawW = height * FG_ASPECT;
        offsetX = (width - drawW) * 0.5;
        offsetY = 0;
      }

      const lanternX = offsetX + LANTERN_NORM_X * drawW;
      const lanternY = offsetY + LANTERN_NORM_Y * drawH;

      // Synced rich aurora hue shift (emerald -> cyan -> royal violet -> magenta)
      const hueWave = 0.5 + 0.5 * Math.sin(t * 0.26);
      const magWave = Math.pow(0.5 + 0.5 * Math.sin(t * 0.17 + 1.2), 2.0);
      const aR = Math.round(22 + hueWave * 110 + magWave * 95);
      const aG = Math.round(235 - hueWave * 125 - magWave * 45);
      const aB = Math.round(165 + hueWave * 80);

      // 1. Seamless Aurora-to-Snow reflection across the snowy clearing (zero horizontal clip)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const glowCenterX = width * (0.42 + 0.08 * Math.sin(t * 0.25));
      const glowCenterY = height * 0.94;
      ctx.translate(glowCenterX, glowCenterY);
      ctx.scale(1, 0.32);
      const snowRadius = Math.max(width * 0.46, height * 0.62);
      const snowGlow = ctx.createRadialGradient(0, 0, snowRadius * 0.04, 0, 0, snowRadius);
      const glowAlpha = (zen ? 0.14 : 0.08) + smoothEnergy * 0.07;
      snowGlow.addColorStop(0, `rgba(${aR}, ${aG}, ${aB}, ${glowAlpha})`);
      snowGlow.addColorStop(0.5, `rgba(${Math.round(aR * 0.7)}, ${Math.round(aG * 0.85)}, ${aB}, ${glowAlpha * 0.34})`);
      snowGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = snowGlow;
      ctx.beginPath();
      ctx.arc(0, 0, snowRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Live Warm Flickering Hurricane Lantern Firelight (multi-frequency oil flame flicker!)
      const flicker = reducedMotion
        ? 1.0
        : 0.86
          + 0.07 * Math.sin(t * 7.3)
          + 0.05 * Math.sin(t * 13.7 + 1.4)
          + 0.03 * Math.sin(t * 23.1 + 0.6)
          + (playing ? smoothEnergy * 0.14 : 0);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // 2a. Wide warm amber firelight bounce across the surrounding snowdrift & snowman
      const wideR = drawH * (0.24 + (flicker - 0.86) * 0.14);
      const wideGrad = ctx.createRadialGradient(
        lanternX + drawW * 0.008,
        lanternY + drawH * 0.035,
        drawH * 0.01,
        lanternX + drawW * 0.008,
        lanternY + drawH * 0.035,
        wideR
      );
      wideGrad.addColorStop(0, `rgba(255, 178, 72, ${0.26 * flicker})`);
      wideGrad.addColorStop(0.42, `rgba(255, 134, 38, ${0.13 * flicker})`);
      wideGrad.addColorStop(1, 'rgba(255, 110, 20, 0)');
      ctx.fillStyle = wideGrad;
      ctx.beginPath();
      ctx.arc(lanternX + drawW * 0.008, lanternY + drawH * 0.035, wideR, 0, Math.PI * 2);
      ctx.fill();

      // 2b. Tight glowing golden flame core right inside the hurricane lantern glass
      const coreR = drawH * (0.048 * flicker);
      const coreGrad = ctx.createRadialGradient(lanternX, lanternY, 1, lanternX, lanternY, coreR);
      coreGrad.addColorStop(0, `rgba(255, 246, 205, ${Math.min(0.95, 0.72 * flicker)})`);
      coreGrad.addColorStop(0.38, `rgba(255, 184, 72, ${0.44 * flicker})`);
      coreGrad.addColorStop(1, 'rgba(255, 130, 30, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(lanternX, lanternY, coreR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2c. Tiny golden-lit snow motes drifting softly through the warm lantern halo
      if (!reducedMotion && now - lastMoteSpawn > (playing ? 180 : 320)) {
        lastMoteSpawn = now;
        motes.push({
          x: lanternX + (Math.random() - 0.5) * drawH * 0.14,
          y: lanternY + (Math.random() - 0.3) * drawH * 0.10,
          vx: (Math.random() - 0.35) * 0.55,
          vy: -0.25 - Math.random() * 0.45,
          life: 0,
          maxLife: 1.4 + Math.random() * 1.1,
          size: 1.0 + Math.random() * 1.5,
        });
      }
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        m.life += 0.016;
        m.x += m.vx + Math.sin(t * 2.0 + i) * 0.15;
        m.y += m.vy;
        if (m.life >= m.maxLife) {
          motes.splice(i, 1);
          continue;
        }
        const a = Math.sin((m.life / m.maxLife) * Math.PI) * 0.72 * flicker;
        ctx.fillStyle = `rgba(255, 224, 152, ${a})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Subtle moonlit snow-crystal micro-sparkles twinkling on the snowdrifts
      for (const sp of snowSparkles) {
        const glint = Math.pow(Math.max(0, Math.sin(t * sp.speed + sp.phase)), 14);
        if (glint < 0.08) continue;
        const sx = offsetX + sp.nx * drawW;
        const sy = offsetY + sp.ny * drawH;
        ctx.fillStyle = `rgba(232, 246, 255, ${glint * (zen ? 0.75 : 0.45)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sp.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. 3-Layer Depth-of-Field Snowfall with occasional gentle arctic wind gusts
      const windGust = reducedMotion ? 0 : Math.max(0, Math.sin(t * 0.32) - 0.35) * 1.4;
      for (const f of flakes) {
        if (!reducedMotion) {
          const speedMul = playing ? 1.1 + smoothEnergy * 0.4 : 0.85;
          f.x += (f.vx + windGust * (0.4 + f.depth * 0.4) + Math.sin(t * 0.9 + f.phase) * (0.25 + f.depth * 0.18)) * speedMul;
          f.y += f.vy * speedMul;
          if (f.y > height + 16) {
            f.y = -16;
            f.x = Math.random() * width;
          }
          if (f.x > width + 16) f.x = -16;
          if (f.x < -16) f.x = width + 16;
        }

        // Snowflakes passing near the lantern catch a warm golden rim tint!
        const dxL = f.x - lanternX;
        const dyL = f.y - lanternY;
        const distL = Math.hypot(dxL, dyL);
        const warmFactor = Math.max(0, 1 - distL / (drawH * 0.22));

        if (f.depth === 2) {
          const bokehGrad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.6);
          const rCol = Math.round(240 + warmFactor * 15);
          const gCol = Math.round(249 - warmFactor * 38);
          const bCol = Math.round(255 - warmFactor * 110);
          bokehGrad.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${f.alpha})`);
          bokehGrad.addColorStop(0.55, `rgba(${rCol}, ${gCol}, ${bCol}, ${f.alpha * 0.45})`);
          bokehGrad.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
          ctx.fillStyle = bokehGrad;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 1.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.crystal) {
          const cStr = warmFactor > 0.25 ? '255, 224, 168' : '196, 234, 255';
          drawSnowCrystal(f.x, f.y, f.r, t * 0.75 + f.phase, f.alpha, cStr);
        } else {
          const rCol = Math.round(226 + warmFactor * 29);
          const gCol = Math.round(242 - warmFactor * 26);
          const bCol = Math.round(255 - warmFactor * 95);
          ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${f.alpha})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Gentle cold drifting ground mist / spindrift along the lower snowdrifts
      ctx.save();
      const mistShift = Math.sin(t * 0.22) * width * 0.06;
      const mistGrad = ctx.createLinearGradient(0, height * 0.85, 0, height);
      mistGrad.addColorStop(0, 'rgba(186, 230, 253, 0)');
      mistGrad.addColorStop(1, `rgba(186, 230, 253, ${zen ? 0.09 : 0.05})`);
      ctx.fillStyle = mistGrad;
      ctx.fillRect(mistShift - width * 0.08, height * 0.85, width * 1.16, height * 0.15);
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
