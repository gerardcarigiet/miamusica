'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { sampleLivingWorldAudio } from '@/lib/livingWorldAudio';
import {
  createFullscreenQuadProgram,
  disposeFullscreenQuad,
  getLivingWorldDpr,
  getTargetFrameIntervalMs,
} from '@/lib/webglHelpers';

const FIRE_FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_energy;
uniform float u_zen;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 5-octave organic FBM for turbulent licking fire tongues
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.06 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

// Physically inspired blackbody fire color gradient
vec3 fireColor(float heat) {
  heat = clamp(heat, 0.0, 1.4);
  vec3 darkRed  = vec3(0.45, 0.03, 0.00);
  vec3 deepOrg  = vec3(0.95, 0.22, 0.01);
  vec3 brightAm = vec3(1.00, 0.62, 0.06);
  vec3 goldYel  = vec3(1.00, 0.90, 0.36);
  vec3 whiteHot = vec3(1.00, 0.99, 0.88);

  vec3 col = mix(vec3(0.0), darkRed, smoothstep(0.0, 0.22, heat));
  col = mix(col, deepOrg, smoothstep(0.18, 0.48, heat));
  col = mix(col, brightAm, smoothstep(0.44, 0.74, heat));
  col = mix(col, goldYel, smoothstep(0.70, 0.98, heat));
  col = mix(col, whiteHot, smoothstep(0.95, 1.28, heat));
  return col;
}

// Single multi-tongue flame cluster rising organically from (centerX, baseY)
float flameCluster(vec2 uv, float aspect, float t, float centerX, float baseY, float widthScale, float heightScale, float speed, float seed) {
  vec2 p = uv - vec2(centerX, baseY);
  p.x *= aspect;

  // Height normalized 0 (base at logs) -> 1 (tip)
  float h = p.y / heightScale;
  if (h < -0.18 || h > 1.35) return 0.0;

  // Natural gentle sideways draft sway increasing with height
  float sway = sin(t * (1.8 + seed * 0.4) + h * 3.8 + seed * 6.0) * 0.08 * max(h, 0.0)
             + sin(t * (3.7 - seed * 0.3) + h * 6.5) * 0.035 * max(h, 0.0);
  p.x -= sway;

  // Flame tapers inward as it rises, slightly billowing near the base
  float taper = widthScale * mix(1.08, 0.16, smoothstep(0.0, 1.05, max(h, 0.0)));
  float radial = abs(p.x) / max(taper, 0.001);

  // Domain-warped upward turbulent convection (creates real detached licking flame tips!)
  vec2 q = vec2(p.x * (3.2 / widthScale) + seed * 11.0, p.y * (2.6 / heightScale) - t * speed);
  vec2 warp = vec2(
    fbm(q + vec2(0.0, -t * speed * 0.45)),
    fbm(q + vec2(5.2, 1.3 - t * speed * 0.65))
  );
  float turb = fbm(q + warp * 1.45 - vec2(0.0, t * speed * 0.35));

  // Fine high-frequency crackling tongue detail
  float fine = noise(vec2(p.x * (11.0 / widthScale), p.y * (9.5 / heightScale) - t * speed * 1.9 + seed * 4.0));

  // Shape mask: hot wide core near logs, jagged turbulent breakup higher up
  float baseMask = smoothstep(-0.14, 0.09, h);
  float heightFalloff = 1.0 - smoothstep(0.05, 1.05, h);
  float shape = (heightFalloff * 1.25) - radial * radial * (0.82 + 0.55 * max(h, 0.0));

  // Inject turbulence stronger as flame climbs so tips whip & separate realistically
  float turbStrength = mix(0.32, 0.98, smoothstep(0.0, 0.85, max(h, 0.0)));
  float density = shape + (turb - 0.48) * 1.45 * turbStrength + (fine - 0.5) * 0.34 * turbStrength;

  return clamp(density * baseMask, 0.0, 1.35);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float aspect = u_res.x / u_res.y;
  float t = u_time;

  // Subtle organic fire breathing + gentle music reactivity
  float breathe = 0.94 + 0.08 * sin(t * 2.1) + 0.05 * sin(t * 5.3) + u_bass * 0.22 + u_energy * 0.14;
  float zenScale = mix(0.92, 1.08, u_zen);
  float hMul = breathe * zenScale;

  // 5 rich overlapping flame clusters igniting directly from the glowing fissures between the charred logs
  float f1 = flameCluster(uv, aspect, t, 0.48, 0.24, 0.38, 0.72 * hMul, 1.65, 1.0);
  float f2 = flameCluster(uv, aspect, t, 0.33, 0.28, 0.34, 0.62 * hMul, 1.82, 2.7);
  float f3 = flameCluster(uv, aspect, t, 0.63, 0.26, 0.35, 0.65 * hMul, 1.54, 4.1);
  float f4 = flameCluster(uv, aspect, t, 0.19, 0.22, 0.26, 0.48 * hMul, 1.95, 5.8);
  float f5 = flameCluster(uv, aspect, t, 0.79, 0.20, 0.26, 0.46 * hMul, 1.74, 7.3);

  // Layer front/mid tongues with hot additive core overlap
  float totalHeat = max(max(f1, max(f2, f3)), max(f4, f5));
  totalHeat += (f1 * f2 + f1 * f3) * 0.45 + (f2 * f4 + f3 * f5) * 0.35;

  // Crisp realistic flame edge sharpness (not muddy fog!)
  float crispHeat = smoothstep(0.06, 0.18, totalHeat) * totalHeat;
  vec3 col = fireColor(crispHeat * 1.12);

  // Deep warm ambient firelight bloom radiating into the dark soot above & around the flames
  float glowFlicker = 0.88 + 0.08 * sin(t * 6.4) + 0.04 * sin(t * 14.2) + u_bass * 0.16;
  vec2 glowP = (uv - vec2(0.50, 0.24)) * vec2(aspect * 0.68, 1.0);
  float halo = exp(-dot(glowP, glowP) * 2.4) * 0.42 * glowFlicker;
  col += vec3(0.95, 0.32, 0.04) * halo;

  // Pulsing low molten ember-bed radiance along the bottom logs
  float emberNoise = fbm(vec2(uv.x * 7.5 + t * 0.15, uv.y * 10.0));
  float emberMask = smoothstep(0.32, 0.0, uv.y) * (0.55 + 0.45 * emberNoise);
  float emberPulse = 0.78 + 0.18 * sin(t * 2.9 + uv.x * 4.0) + u_energy * 0.25;
  col += vec3(1.0, 0.24, 0.02) * emberMask * emberPulse * 0.38;

  // Gentle filmic tone-mapping so bright tongues stay rich golden-white
  col = col / (1.0 + col * 0.32);

  gl_FragColor = vec4(col, 1.0);
}
`;

export default function FireplaceWebGL() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const zenMode = useNavStore((s) => s.zenMode);
  const playingRef = useRef(isPlaying);
  const zenRef = useRef(zenMode);
  playingRef.current = isPlaying;
  zenRef.current = zenMode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });

    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const quad = createFullscreenQuadProgram(gl, FIRE_FRAGMENT_SHADER);
    if (!quad) {
      setWebglFailed(true);
      return;
    }

    gl.useProgram(quad.program);
    const uRes = gl.getUniformLocation(quad.program, 'u_res');
    const uTime = gl.getUniformLocation(quad.program, 'u_time');
    const uBass = gl.getUniformLocation(quad.program, 'u_bass');
    const uEnergy = gl.getUniformLocation(quad.program, 'u_energy');
    const uZen = gl.getUniformLocation(quad.program, 'u_zen');

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let contextLost = false;

    const resize = () => {
      if (contextLost) return;
      const dpr = getLivingWorldDpr(zenRef.current);
      // Slight resolution scaling keeps GPU silky-smooth at 60 FPS even on 4K displays
      const scale = zenRef.current ? Math.min(dpr, 1.35) : Math.min(dpr, 0.9);
      const w = Math.max(1, Math.floor(window.innerWidth * scale));
      const h = Math.max(1, Math.floor(window.innerHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    window.addEventListener('resize', resize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    let rafId = 0;
    const start = performance.now();
    let lastDraw = 0;
    let smoothBass = 0.08;
    let smoothEnergy = 0.08;
    let smoothZen = zenRef.current ? 1 : 0;

    const renderFrame = (now: number) => {
      if (contextLost) return;
      if (document.hidden) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const interval = getTargetFrameIntervalMs(zenRef.current);
      if (interval > 0 && now - lastDraw < interval) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      lastDraw = now;

      const t = (now - start) / 1000;
      const bands = sampleLivingWorldAudio(t, playingRef.current);
      smoothBass += (bands.bass - smoothBass) * 0.16;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.14;
      smoothZen += ((zenRef.current ? 1 : 0) - smoothZen) * 0.08;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reducedMotion ? 8.5 : t);
      gl.uniform1f(uBass, smoothBass);
      gl.uniform1f(uEnergy, smoothEnergy);
      gl.uniform1f(uZen, smoothZen);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (!contextLost) {
        disposeFullscreenQuad(gl, quad);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 85%, rgba(255,140,20,0.85) 0%, rgba(200,45,0,0.45) 45%, #050201 100%)',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none mix-blend-screen"
    />
  );
}
