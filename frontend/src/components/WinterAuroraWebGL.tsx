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

const AURORA_FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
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
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += amp * noise(p);
    p = rot * p * 2.03;
    amp *= 0.5;
  }
  return v;
}

// Single volumetric aurora curtain with vertical magnetic-field ray striations and rich dynamic color shifts
vec3 auroraCurtain(vec2 uv, float t, float speed, float yBase, float heightScale, float phase, float intensity) {
  // Organic meandering ribbon path across the sky
  float xWarp = uv.x * 2.3 + phase;
  float ribbonCenter = yBase
    + 0.095 * sin(xWarp * 1.15 + t * speed * 0.42)
    + 0.055 * sin(xWarp * 2.4 - t * speed * 0.31 + 1.4)
    + 0.045 * (fbm(vec2(uv.x * 2.2 + t * speed * 0.14, phase * 3.1)) - 0.5);

  float dy = uv.y - ribbonCenter;

  // Sharp glowing lower edge (characteristic of real aurora), soft tall upward fade
  float lowerEdge = smoothstep(-0.045, 0.025, dy);
  float upperFade = exp(-max(dy, 0.0) / heightScale);
  float curtainProfile = lowerEdge * upperFade;

  if (curtainProfile < 0.002) {
    return vec3(0.0);
  }

  // Vertical ray striations drifting and shimmering along the curtain
  float rayCoord = uv.x * 16.0 + fbm(vec2(uv.x * 3.5 + t * speed * 0.18, dy * 1.6 + phase)) * 4.2;
  float raysA = noise(vec2(rayCoord, t * speed * 0.28 + phase));
  float raysB = noise(vec2(rayCoord * 2.15 - t * speed * 0.16, dy * 1.2 + t * 0.22));
  float rays = smoothstep(0.22, 0.92, raysA * 0.65 + raysB * 0.45);

  // Subtle horizontal breathing / traveling wave along the ribbon
  float wavePulse = 0.68 + 0.32 * sin(uv.x * 5.2 - t * speed * 0.65 + phase * 2.0);
  float density = curtainProfile * (0.38 + 0.85 * rays) * wavePulse * intensity;

  // Rich, stronger dynamic aurora color shift over time & across sky width:
  // Cycles smoothly through vivid emerald -> electric cyan -> royal violet -> shimmering magenta-rose
  float alt = clamp(dy / (heightScale * 1.45), 0.0, 1.0);
  float hueWave = 0.5 + 0.5 * sin(t * 0.26 + uv.x * 1.65 + phase * 1.35);
  float magentaWave = pow(0.5 + 0.5 * sin(t * 0.17 - uv.x * 1.3 + phase * 2.1), 2.2);

  vec3 emerald  = vec3(0.06, 1.00, 0.52);
  vec3 cyan     = vec3(0.05, 0.88, 1.00);
  vec3 indigo   = vec3(0.32, 0.34, 1.00);
  vec3 violet   = vec3(0.68, 0.20, 0.98);
  vec3 magenta  = vec3(0.98, 0.22, 0.68);

  // Lower band shifts dramatically between emerald, arctic cyan & occasional bright teal-violet
  vec3 lowCol = mix(emerald, cyan, smoothstep(0.18, 0.82, hueWave));
  lowCol = mix(lowCol, indigo, magentaWave * 0.35);

  // Mid band sweeps between electric cyan, royal violet & indigo
  vec3 midCol = mix(cyan, violet, smoothstep(0.15, 0.85, hueWave));
  midCol = mix(midCol, magenta, magentaWave * 0.42);

  // High tips glow luminous violet -> magenta-rose
  vec3 highCol = mix(violet, magenta, 0.35 + 0.65 * hueWave);

  vec3 col = mix(lowCol, midCol, smoothstep(0.04, 0.46, alt));
  col = mix(col, highCol, smoothstep(0.42, 0.92, alt));

  // Extra luminous core right along the sharp lower emission band
  float bottomCore = exp(-pow((dy - 0.012) / 0.032, 2.0)) * (0.45 + 0.55 * rays);
  col += mix(vec3(0.28, 1.0, 0.72), vec3(0.52, 0.90, 1.0), hueWave) * bottomCore * 0.55;

  return col * density;
}

// Occasional delicate shooting star streaking across the upper night sky
vec3 shootingStar(vec2 uv, float t) {
  float period = 16.0;
  float cycle = floor(t / period);
  float localT = mod(t, period);
  if (localT > 1.15) return vec3(0.0);

  float seed = hash21(vec2(cycle, 17.3));
  vec2 startPos = vec2(0.18 + seed * 0.55, 0.74 + fract(seed * 7.13) * 0.18);
  vec2 dir = normalize(vec2(0.88, -0.34 - fract(seed * 3.7) * 0.16));
  float progress = localT / 1.15;
  vec2 head = startPos + dir * (progress * 0.28);

  vec2 toPixel = uv - head;
  float along = dot(toPixel, -dir);
  float perp = length(toPixel + dir * along);

  float tailLen = 0.095;
  float tailMask = smoothstep(tailLen, 0.0, along) * step(0.0, along);
  float core = exp(-perp * 480.0) * tailMask;
  float fade = sin(progress * 3.14159265);
  return vec3(0.88, 0.96, 1.0) * core * fade * 1.15;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float t = u_time;

  // Keep aurora in the upper/mid sky above the valley floor
  float skyMask = smoothstep(0.20, 0.40, uv.y) * smoothstep(1.02, 0.86, uv.y);

  // Subtle audio-reactive intensity & drift boost
  float audioBoost = 1.0 + u_energy * 0.44 + u_bass * 0.24;
  float zenBoost = mix(0.88, 1.15, u_zen);

  // 3 overlapping 3D-layered aurora curtains at different depths, speeds & color phases
  vec3 c1 = auroraCurtain(uv, t, 0.68, 0.56, 0.23, 0.0, 0.96);
  vec3 c2 = auroraCurtain(uv, t, 0.52, 0.65, 0.27, 2.2, 0.78);
  vec3 c3 = auroraCurtain(uv, t, 0.85, 0.48, 0.18, 4.5, 0.62);

  vec3 aurora = (c1 + c2 + c3) * skyMask * audioBoost * zenBoost;

  // Soft horizon atmospheric glow shifting subtly with the dominant aurora hue
  float horizonHue = 0.5 + 0.5 * sin(t * 0.24);
  vec3 horizonTint = mix(vec3(0.06, 0.44, 0.46), vec3(0.28, 0.18, 0.52), horizonHue * 0.65);
  float horizonGlow = exp(-pow((uv.y - 0.34) / 0.16, 2.0)) * (0.14 + u_mid * 0.08);
  aurora += horizonTint * horizonGlow * zenBoost;

  // Add rare shooting star high in the sky
  aurora += shootingStar(uv, t) * smoothstep(0.55, 0.72, uv.y);

  // Compute alpha from perceptual luminance so the starry sky image shines cleanly beneath
  float lum = max(aurora.r, max(aurora.g, aurora.b));
  float alpha = clamp(lum * 0.90, 0.0, 0.93);

  // Tone-map bright peaks gently so curtains stay lush and saturated
  aurora = aurora / (1.0 + aurora * 0.42);

  gl_FragColor = vec4(aurora, alpha);
}
`;

export default function WinterAuroraWebGL() {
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
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'default',
    });

    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const quad = createFullscreenQuadProgram(gl, AURORA_FRAGMENT_SHADER);
    if (!quad) {
      setWebglFailed(true);
      return;
    }

    gl.useProgram(quad.program);
    const uRes = gl.getUniformLocation(quad.program, 'u_res');
    const uTime = gl.getUniformLocation(quad.program, 'u_time');
    const uBass = gl.getUniformLocation(quad.program, 'u_bass');
    const uMid = gl.getUniformLocation(quad.program, 'u_mid');
    const uEnergy = gl.getUniformLocation(quad.program, 'u_energy');
    const uZen = gl.getUniformLocation(quad.program, 'u_zen');

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let contextLost = false;

    const resize = () => {
      if (contextLost) return;
      const dpr = getLivingWorldDpr(zenRef.current);
      // Slight resolution scaling (0.75x in non-zen, 1.0x in zen) keeps GPU ultra-cool
      const scale = zenRef.current ? dpr : Math.min(dpr, 1.0);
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
    let smoothMid = 0.08;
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
      smoothBass += (bands.bass - smoothBass) * 0.12;
      smoothMid += (bands.mid - smoothMid) * 0.12;
      smoothEnergy += (bands.energy - smoothEnergy) * 0.10;
      smoothZen += ((zenRef.current ? 1 : 0) - smoothZen) * 0.08;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reducedMotion ? 12.0 : t);
      gl.uniform1f(uBass, smoothBass);
      gl.uniform1f(uMid, smoothMid);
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
    // Graceful static/CSS fallback if WebGL is unavailable
    return (
      <div
        className="fixed inset-0 pointer-events-none opacity-65"
        style={{
          background:
            'radial-gradient(ellipse 80% 32% at 52% 28%, rgba(34,255,153,0.34) 0%, rgba(34,211,238,0.20) 45%, rgba(168,85,247,0.12) 72%, transparent 100%)',
        }}
      />
    );
  }

  return <canvas ref={canvasRef} className="fixed inset-0 w-full h-full pointer-events-none" />;
}
