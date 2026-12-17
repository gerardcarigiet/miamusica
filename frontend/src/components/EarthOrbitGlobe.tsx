'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useNavStore } from '@/store/useNavStore';

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform sampler2D u_dayTex;
uniform sampler2D u_nightTex;

const float PI = 3.14159265359;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

mat3 rotY(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}

mat3 rotZ(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
}

mat3 rotX(float a) {
  float c = cos(a), s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float aspect = u_res.x / u_res.y;

  // Position Earth hero slightly right-of-center like an ISS cupola view
  vec2 p = (uv - vec2(0.60, 0.48)) * vec2(aspect, 1.0);
  float radius = 0.46;

  // Deep space background with subtle crisp stars
  vec3 bg = vec3(0.008, 0.016, 0.036);
  vec2 starGrid = floor(gl_FragCoord.xy * 0.25);
  float starSeed = hash21(starGrid);
  if (starSeed > 0.9965) {
    float twinkle = 0.65 + 0.35 * sin(u_time * 2.2 + starSeed * 90.0);
    bg += vec3(0.75, 0.86, 1.0) * twinkle * smoothstep(0.9965, 1.0, starSeed);
  }

  float dist = length(p);

  // Gently drifting sunlight so Earth smoothly transitions Day <-> Night across a realistic twilight terminator
  float sunAngle = 1.95 + u_time * 0.015;
  vec3 lightDir = normalize(vec3(cos(sunAngle), 0.24, sin(sunAngle)));

  // Outer atmospheric blue corona around the planet edge
  if (dist > radius) {
    float edge = (dist - radius) / 0.085;
    float halo = exp(-edge * 3.8) * 0.72;
    vec2 dir2 = p / max(dist, 0.0001);
    float sunSide = clamp(dot(normalize(vec3(dir2, 0.15)), lightDir) * 0.65 + 0.45, 0.12, 1.0);
    vec3 atmoColor = vec3(0.18, 0.56, 1.0) * halo * sunSide;
    gl_FragColor = vec4(bg + atmoColor, 1.0);
    return;
  }

  // Exact 3D sphere normal at pixel
  vec2 sp = p / radius;
  float z = sqrt(max(0.0, 1.0 - dot(sp, sp)));
  vec3 N = normalize(vec3(sp.x, sp.y, z));
  vec3 V = vec3(0.0, 0.0, 1.0);

  // Astronomically accurate West -> East planetary rotation, starting centered over Europe & Africa
  float spin = -0.14 + u_time * 0.042;
  vec3 rotated = rotY(spin) * rotZ(-0.28) * rotX(0.22) * N;

  // Geographically accurate equirectangular UV projection (atan(x, z): West left, East right)
  float u = fract(atan(rotated.x, rotated.z) / (2.0 * PI) + 0.5);
  float v = clamp(0.5 - asin(clamp(rotated.y, -1.0, 1.0)) / PI, 0.002, 0.998);

  vec3 dayTex = texture2D(u_dayTex, vec2(u, v)).rgb;
  vec3 nightTex = texture2D(u_nightTex, vec2(u, v)).rgb;

  // Day/Night terminator illumination
  float NdotL = dot(N, lightDir);
  float dayFactor = smoothstep(-0.14, 0.22, NdotL);
  float diffuse = max(NdotL, 0.0);

  // Realistic ocean specular glint on sunlit water
  float oceanMask = smoothstep(0.04, 0.18, dayTex.b - max(dayTex.r, dayTex.g) * 0.85);
  vec3 H = normalize(lightDir + V);
  float spec = pow(max(dot(N, H), 0.0), 28.0) * oceanMask * 0.55 * dayFactor;

  // Day surface with crisp orbital lighting
  vec3 dayColor = dayTex * (0.14 + 0.98 * diffuse) + vec3(0.95, 0.98, 1.0) * spec;

  // Night surface with glowing golden-amber city lights
  vec3 nightColor = nightTex * 1.45 + dayTex * 0.025;

  // Warm golden-orange sunset scattering band right along the terminator
  float twilight = exp(-pow((NdotL + 0.02) * 8.5, 2.0));
  vec3 sunsetGlow = vec3(0.95, 0.36, 0.10) * twilight * 0.24;

  // Rayleigh blue atmospheric Fresnel limb glow
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
  float limbSun = clamp(NdotL * 0.75 + 0.45, 0.14, 1.0);
  vec3 rimGlow = vec3(0.22, 0.66, 1.0) * fresnel * 0.95 * limbSun;

  vec3 color = mix(nightColor, dayColor, dayFactor) + sunsetGlow + rimGlow;

  // Anti-aliased soft planet edge blend into deep space
  float aa = smoothstep(radius, radius - 0.004, dist);
  color = mix(bg, color, aa);

  gl_FragColor = vec4(color, 1.0);
}
`;

function loadTexture(gl: WebGLRenderingContext, url: string, unit: number): Promise<WebGLTexture | null> {
  return new Promise((resolve) => {
    const tex = gl.createTexture();
    if (!tex) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      resolve(tex);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export default function EarthOrbitGlobe() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fallback, setFallback] = useState(false);
  const zenMode = useNavStore((s) => s.zenMode);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', { alpha: false, antialias: true, powerPreference: 'low-power' });
    if (!gl) {
      setFallback(true);
      return;
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      setFallback(true);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) {
      setFallback(true);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uDay = gl.getUniformLocation(prog, 'u_dayTex');
    const uNight = gl.getUniformLocation(prog, 'u_nightTex');

    let rafId = 0;
    let alive = true;
    const start = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    let texDay: WebGLTexture | null = null;
    let texNight: WebGLTexture | null = null;

    Promise.all([
      loadTexture(gl, '/skins/earth-tex-day.webp', 0),
      loadTexture(gl, '/skins/earth-tex-night.webp', 1),
    ]).then(([tDay, tNight]) => {
      texDay = tDay;
      texNight = tNight;
      if (!alive) {
        if (texDay) gl.deleteTexture(texDay);
        if (texNight) gl.deleteTexture(texNight);
        return;
      }
      if (!tDay || !tNight) {
        setFallback(true);
        return;
      }
      gl.uniform1i(uDay, 0);
      gl.uniform1i(uNight, 1);

      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const render = (now: number) => {
        if (!alive) return;
        if (!document.hidden) {
          const t = reducedMotion ? 0 : (now - start) * 0.001;
          gl.uniform2f(uRes, canvas.width, canvas.height);
          gl.uniform1f(uTime, t);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        if (!reducedMotion) {
          rafId = requestAnimationFrame(render);
        }
      };
      rafId = requestAnimationFrame(render);
    });

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (texDay) gl.deleteTexture(texDay);
      if (texNight) gl.deleteTexture(texNight);
      if (buf) gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  if (fallback) {
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#020611]">
        <div
          className="earth-orbital-drift absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/skins/earth-orbit-day.webp')" }}
        />
        <div
          className="earth-orbital-drift earth-daynight-fade absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/skins/earth-orbit-night.webp')" }}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#020611]">
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full block" />
      <div
        className={`absolute inset-0 pointer-events-none transition-opacity duration-700 ${zenMode ? 'opacity-0' : 'opacity-100'}`}
        style={{
          background: 'radial-gradient(circle at 60% 48%, rgba(0,0,0,0.02) 25%, rgba(2,6,17,0.45) 85%)',
        }}
      />
    </div>
  );
}
