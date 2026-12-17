'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sliders, Volume2, X, RotateCcw } from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';

const BAND_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'];

const EQ_PRESETS: Record<string, { label: string; bands: number[] }> = {
  flat: { label: 'Flat', bands: [0, 0, 0, 0, 0] },
  bass: { label: 'Bass Boost', bands: [7, 4, 0, 1, 2] },
  pop: { label: 'Pop', bands: [-1, 3, 4, 2, -1] },
  rock: { label: 'Rock', bands: [5, 2, -1, 3, 5] },
  classic: { label: 'Klassik', bands: [4, 2, 0, 2, 4] },
  vocal: { label: 'Vocal', bands: [-2, 1, 5, 4, 1] },
  electronic: { label: 'Electronic', bands: [6, 3, 0, 2, 5] },
};

interface EqualizerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function EqualizerModal({ isOpen, onClose }: EqualizerModalProps) {
  const {
    eqEnabled,
    eqPreset,
    eqBands,
    normalizeVolume,
    setEqEnabled,
    setEqPreset,
    setEqBand,
    setNormalizeVolume,
  } = usePlayerStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="relative w-full max-w-lg bg-[#0e071b]/95 border border-cyan-500/40 rounded-3xl shadow-[0_0_35px_rgba(0,240,255,0.25)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-cyan-500/30 bg-gradient-to-r from-cyan-950/50 via-purple-950/40 to-pink-950/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-purple-300 to-pink-400">
                Equalizer & Lautstärke
              </h2>
              <p className="text-[10px] text-slate-400">
                5-Band Klangregelung & ReplayGain · Nur für dein Profil
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* ReplayGain / Loudness Normalization Toggle */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-100">Lautstärke-Normalisierung (ReplayGain)</p>
                <p className="text-[10px] text-slate-400">
                  Gleicht Lautstärke-Unterschiede zwischen CD-Rips, MP3s & Downloads aus
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNormalizeVolume(!normalizeVolume)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition flex-shrink-0 ${
                normalizeVolume
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {normalizeVolume ? 'Aktiv' : 'Aus'}
            </button>
          </div>

          {/* EQ Enable + Reset */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">5-Band Equalizer</span>
              <button
                type="button"
                onClick={() => setEqEnabled(!eqEnabled)}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition ${
                  eqEnabled
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {eqEnabled ? 'EIN' : 'AUS'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setEqPreset('flat', [0, 0, 0, 0, 0])}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Zurücksetzen</span>
            </button>
          </div>

          {/* Presets */}
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(EQ_PRESETS).map(([key, preset]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEqPreset(key, preset.bands)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                  eqPreset === key && (key === 'flat' ? !eqEnabled : eqEnabled)
                    ? 'bg-pink-500/25 border-pink-400 text-pink-200 shadow-[0_0_10px_rgba(255,0,127,0.25)]'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* 5 Band Sliders */}
          <div className="space-y-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
            {BAND_LABELS.map((label, idx) => {
              const val = eqBands[idx] ?? 0;
              return (
                <div key={label} className="flex items-center gap-3">
                  <span className="w-14 text-[11px] text-slate-400 font-bold">{label}</span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={val}
                    onChange={(e) => setEqBand(idx, Number(e.target.value))}
                    className="flex-1 accent-cyan-400 cursor-pointer"
                  />
                  <span
                    className={`w-12 text-right text-[11px] font-bold ${
                      val > 0 ? 'text-cyan-300' : val < 0 ? 'text-pink-300' : 'text-slate-500'
                    }`}
                  >
                    {val > 0 ? `+${val}` : val} dB
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
