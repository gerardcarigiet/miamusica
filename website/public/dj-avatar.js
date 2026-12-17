(function () {
  'use strict';

  if (typeof window === 'undefined' || !window.customElements) return;
  if (window.customElements.get('dj-allegra')) return;

  const REDUCED_MOTION =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const TEMPLATE = document.createElement('template');
  TEMPLATE.innerHTML = `
    <style>
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--dj-avatar-size, 32px);
        height: var(--dj-avatar-size, 32px);
        flex-shrink: 0;
        vertical-align: middle;
        --beat: 0;
        --mid: 0;
      }

      svg {
        width: 100%;
        height: 100%;
        display: block;
        overflow: visible;
      }

      .frame {
        display: none;
      }

      :host([frame]) .frame {
        display: block;
      }

      .vinyl-wrap {
        transform-origin: 50px 50px;
      }

      :host([frame]) .vinyl-wrap {
        transform: scale(0.89);
      }

      .rim-glow {
        transform-origin: 50px 50px;
        opacity: calc(0.32 + var(--beat) * 0.58);
        transform: scale(calc(1 + var(--beat) * 0.055));
        transition: opacity 0.08s linear;
      }

      .grooves {
        transform-origin: 50px 50px;
        will-change: transform;
      }

      .label-wrap {
        transform-origin: 50px 50px;
        transform: scale(calc(1 + var(--beat) * 0.068));
        will-change: transform;
      }

      .spindle {
        transition: opacity 0.18s ease;
      }

      .eq {
        opacity: 0;
        transition: opacity 0.18s ease;
      }

      :host([state="thinking"]) .spindle,
      :host([state="speaking"]) .spindle {
        opacity: 0;
      }

      :host([state="thinking"]) .eq,
      :host([state="speaking"]) .eq {
        opacity: 1;
      }

      .eq-bar {
        transform-origin: 50% 50%;
        transform-box: fill-box;
      }

      @media (prefers-reduced-motion: reduce) {
        .rim-glow,
        .label-wrap {
          transform: none !important;
          opacity: 0.35 !important;
        }
      }
    </style>
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="mmLabel" cx="46%" cy="42%" r="62%">
          <stop offset="0%" stop-color="#8b2cf5" />
          <stop offset="52%" stop-color="#c918c7" />
          <stop offset="100%" stop-color="#ff0088" />
        </radialGradient>
        <radialGradient id="mmGlow" cx="50%" cy="50%" r="50%">
          <stop offset="76%" stop-color="#00f0ff" stop-opacity="0.7" />
          <stop offset="92%" stop-color="#00f0ff" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#00f0ff" stop-opacity="0" />
        </radialGradient>
      </defs>

      <!-- Optionales App-Icon-Squircle (exakt wie icon.png) -->
      <rect class="frame" x="2.5" y="2.5" width="95" height="95" rx="23" fill="#0b0614" stroke="#e6007a" stroke-width="3.2" />

      <g class="vinyl-wrap">
        <!-- Pulsierender Cyan-Glow -->
        <circle class="rim-glow" cx="50" cy="50" r="49" fill="url(#mmGlow)" />

        <!-- Schallplatten-Basis & Cyan-Rand -->
        <circle cx="50" cy="50" r="44" fill="#0b0614" stroke="#00f0ff" stroke-width="2.6" />

        <!-- Drehende Rillen & markante Glanzbögen -->
        <g class="grooves">
          <circle cx="50" cy="50" r="40.6" fill="none" stroke="rgba(255,255,255,0.84)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="37.8" fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="35.0" fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="32.2" fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="29.4" fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="26.6" fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="23.8" fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="1.05" />
          <circle cx="50" cy="50" r="21.0" fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="1.05" />
          <!-- Zwei weisse Licht-Reflexionsbögen -->
          <path d="M 18.66 33.33 A 35.5 35.5 0 0 1 42.62 15.28" fill="none" stroke="#ffffff" stroke-width="4.4" stroke-linecap="butt" />
          <path d="M 81.34 66.67 A 35.5 35.5 0 0 1 57.38 84.72" fill="none" stroke="#ffffff" stroke-width="4.4" stroke-linecap="butt" />
        </g>

        <!-- Im Beat atmendes Magenta/Violett-Label -->
        <g class="label-wrap">
          <circle cx="50" cy="50" r="16.4" fill="url(#mmLabel)" stroke="#00f0ff" stroke-width="1.5" />
          <circle cx="50" cy="50" r="10.2" fill="none" stroke="#ffffff" stroke-width="1.05" />
          <!-- Mittelloch (Idle / Playing) -->
          <circle class="spindle" cx="50" cy="50" r="3.4" fill="#0b0614" stroke="#00f0ff" stroke-width="1.15" />
          <!-- 3 dezente Equalizer-Balken (Thinking / Speaking) -->
          <g class="eq">
            <rect class="eq-bar eq-1" x="43.6" y="45" width="3" height="10" rx="1.5" fill="#ffffff" />
            <rect class="eq-bar eq-2" x="48.5" y="44" width="3" height="12" rx="1.5" fill="#ffffff" />
            <rect class="eq-bar eq-3" x="53.4" y="45" width="3" height="10" rx="1.5" fill="#ffffff" />
          </g>
        </g>
      </g>
    </svg>
  `;

  class DjAllegraAvatar extends HTMLElement {
    static get observedAttributes() {
      return ['size', 'bpm', 'state'];
    }

    constructor() {
      super();
      this._shadow = this.attachShadow({ mode: 'open' });
      this._shadow.appendChild(TEMPLATE.content.cloneNode(true));
      this._grooves = this._shadow.querySelector('.grooves');
      this._bars = [
        this._shadow.querySelector('.eq-1'),
        this._shadow.querySelector('.eq-2'),
        this._shadow.querySelector('.eq-3')
      ];

      this._raf = null;
      this._lastTs = 0;
      this._angle = 0;
      this._speed = 0;
      this._beat = 0;
      this._extBeat = null;
      this._extBeatTs = 0;
      this._visible = true;
      this._observer = null;
      this._bpm = 118;
      this._state = 'idle';
      this._tick = this._tick.bind(this);
    }

    connectedCallback() {
      this._applySize();
      this._bpm = this._parseBpm(this.getAttribute('bpm'));
      this._state = this.getAttribute('state') || 'idle';

      if (typeof IntersectionObserver !== 'undefined') {
        this._observer = new IntersectionObserver((entries) => {
          this._visible = entries.some((e) => e.isIntersecting);
          this._syncLoop();
        }, { threshold: 0.01 });
        this._observer.observe(this);
      }
      this._syncLoop();
    }

    disconnectedCallback() {
      this._stopLoop();
      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
    }

    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'size') {
        this._applySize();
      } else if (name === 'bpm') {
        this._bpm = this._parseBpm(newVal);
      } else if (name === 'state') {
        this._state = newVal || 'idle';
        this._syncLoop();
      }
    }

    /** Optional: echtes Audio-Signal (0..1) aus Web Audio AnalyserNode einspeisen */
    setBeat(bass, mid) {
      const b = Math.max(0, Math.min(1, Number(bass) || 0));
      const m = Math.max(0, Math.min(1, Number(mid) || b));
      this._extBeat = { bass: b, mid: m };
      this._extBeatTs = performance.now();
      this._syncLoop();
    }

    _parseBpm(val) {
      const n = parseFloat(val);
      return Number.isFinite(n) && n >= 40 && n <= 240 ? n : 118;
    }

    _applySize() {
      const raw = this.getAttribute('size');
      if (!raw) return;
      const val = /^\d+(\.\d+)?$/.test(raw) ? raw + 'px' : raw;
      this.style.setProperty('--dj-avatar-size', val);
    }

    _needsLoop() {
      if (REDUCED_MOTION || !this._visible) return false;
      if (this._state === 'playing' || this._state === 'thinking' || this._state === 'speaking') {
        return true;
      }
      return this._speed > 0.5 || this._beat > 0.01;
    }

    _syncLoop() {
      if (this._needsLoop()) {
        if (!this._raf) {
          this._lastTs = performance.now();
          this._raf = requestAnimationFrame(this._tick);
        }
      } else {
        this._stopLoop();
      }
    }

    _stopLoop() {
      if (this._raf) {
        cancelAnimationFrame(this._raf);
        this._raf = null;
      }
    }

    _tick(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this._lastTs) / 1000));
      this._lastTs = ts;

      const isActive =
        this._state === 'playing' ||
        this._state === 'thinking' ||
        this._state === 'speaking';

      // Zielgeschwindigkeit in Grad/Sekunde (sanft proportional zu BPM)
      const targetSpeed = isActive ? (this._bpm / 118) * 52 : 0;
      const ease = isActive ? 5.5 : 4.0;
      this._speed += (targetSpeed - this._speed) * Math.min(1, dt * ease);
      this._angle = (this._angle + this._speed * dt) % 360;

      // Beat-Impuls: externes Analyser-Signal (falls frisch) oder musikalische BPM-Hüllkurve
      let targetBeat = 0;
      const hasFreshExt = this._extBeat && (ts - this._extBeatTs) < 220;
      if (hasFreshExt && isActive) {
        targetBeat = this._extBeat.bass;
      } else if (this._state === 'playing') {
        const beatSec = 60 / this._bpm;
        const phase = ((ts / 1000) % beatSec) / beatSec;
        targetBeat = Math.exp(-phase * 6.2);
      } else if (this._state === 'speaking') {
        targetBeat = 0.25 + 0.35 * Math.abs(Math.sin(ts * 0.011));
      } else if (this._state === 'thinking') {
        targetBeat = 0.14 + 0.16 * (0.5 + 0.5 * Math.sin(ts * 0.0045));
      }

      // Schneller Attack, weiches Release
      const beatRate = targetBeat > this._beat ? 22 : 9;
      this._beat += (targetBeat - this._beat) * Math.min(1, dt * beatRate);

      this._grooves.style.transform = 'rotate(' + this._angle.toFixed(2) + 'deg)';
      this.style.setProperty('--beat', this._beat.toFixed(3));

      // 3 dezente Equalizer-Balken im Label beim Denken/Sprechen
      if (this._state === 'speaking' || this._state === 'thinking') {
        const t = ts * (this._state === 'speaking' ? 0.014 : 0.006);
        const mid = hasFreshExt ? this._extBeat.mid : 0.65;
        const scales = [
          0.35 + 0.65 * Math.abs(Math.sin(t + 0.0)) * mid,
          0.40 + 0.75 * Math.abs(Math.sin(t + 1.3)) * mid,
          0.35 + 0.65 * Math.abs(Math.sin(t + 2.6)) * mid
        ];
        for (let i = 0; i < 3; i++) {
          this._bars[i].style.transform = 'scaleY(' + scales[i].toFixed(2) + ')';
        }
      }

      if (this._needsLoop()) {
        this._raf = requestAnimationFrame(this._tick);
      } else {
        this._beat = 0;
        this._speed = 0;
        this.style.setProperty('--beat', '0');
        this._raf = null;
      }
    }
  }

  window.customElements.define('dj-allegra', DjAllegraAvatar);
})();
