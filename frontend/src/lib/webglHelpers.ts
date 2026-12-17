export const FULLSCREEN_VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export interface FullscreenQuadResources {
  program: WebGLProgram;
  vertexShader: WebGLShader;
  fragmentShader: WebGLShader;
  buffer: WebGLBuffer;
}

export function compileWebGLShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createFullscreenQuadProgram(
  gl: WebGLRenderingContext,
  fragmentSource: string,
  vertexSource: string = FULLSCREEN_VERTEX_SHADER
): FullscreenQuadResources | null {
  const vertexShader = compileWebGLShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compileWebGLShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertexShader || !fragmentShader) {
    if (vertexShader) gl.deleteShader(vertexShader);
    if (fragmentShader) gl.deleteShader(fragmentShader);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  const posLoc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  return { program, vertexShader, fragmentShader, buffer };
}

export function disposeFullscreenQuad(
  gl: WebGLRenderingContext,
  resources: FullscreenQuadResources | null,
  textures: WebGLTexture[] = []
) {
  for (const tex of textures) {
    gl.deleteTexture(tex);
  }
  if (resources) {
    gl.deleteBuffer(resources.buffer);
    gl.deleteProgram(resources.program);
    gl.deleteShader(resources.vertexShader);
    gl.deleteShader(resources.fragmentShader);
  }
  const loseCtx = gl.getExtension('WEBGL_lose_context');
  if (loseCtx) {
    loseCtx.loseContext();
  }
}

export function getLivingWorldDpr(zenMode: boolean): number {
  if (typeof window === 'undefined') return 1;
  const raw = window.devicePixelRatio || 1;
  return Math.min(raw, zenMode ? 2 : 1.5);
}

export function getTargetFrameIntervalMs(zenMode: boolean): number {
  return zenMode ? 0 : 33; // Full 60fps in Zen screensaver, ~30fps behind normal app UI
}

export interface CoverLayout {
  drawW: number;
  drawH: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Computes exact CSS `bg-cover` screen coordinates for a photo with aspect `imgAspect`
 * and vertical alignment `anchorY` (0.5 = bg-center, 1.0 = bg-bottom).
 */
export function computeCoverLayout(
  viewW: number,
  viewH: number,
  imgAspect: number = 16 / 9,
  anchorY: number = 0.5
): CoverLayout {
  const viewAspect = viewW / Math.max(1, viewH);
  if (viewAspect > imgAspect) {
    const drawW = viewW;
    const drawH = viewW / imgAspect;
    return { drawW, drawH, offsetX: 0, offsetY: (viewH - drawH) * anchorY };
  }
  const drawH = viewH;
  const drawW = viewH * imgAspect;
  return { drawW, drawH, offsetX: (viewW - drawW) * 0.5, offsetY: 0 };
}
