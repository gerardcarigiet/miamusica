'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Monitor, Sparkles, Tv, X, Play, RotateCcw } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import { SKINS, SkinId } from '@/components/SkinSwitcher';
import { isSkinUnlocked } from '@/lib/skinProgression';
import { getPresetLabel, VisualizerPreset } from '@/lib/visualizerPresets';

const VISUALIZER_PRESETS: Array<{
  id: VisualizerPreset;
  subtitle: string;
  accent: string;
}> = [
  { id: 'auto', subtitle: 'Wählt automatisch passend zum Musik-Genre', accent: 'from-pink-500/25 via-purple-500/25 to-cyan-500/25 border-cyan-400/50' },
  { id: 'tunnel', subtitle: 'Endloser Neon-Ringtunnel im Beat', accent: 'from-fuchsia-500/20 to-cyan-500/20 border-fuchsia-400/40' },
  { id: 'particles', subtitle: 'Pulsierende 3D-Sternen-Supernova', accent: 'from-amber-500/20 to-pink-500/20 border-amber-400/40' },
  { id: 'synthwave', subtitle: 'Retro-Sonne & Neon-Gitterhorizont', accent: 'from-pink-600/25 to-purple-600/25 border-pink-400/40' },
  { id: 'rock_flames', subtitle: 'Aufsteigende Magma- & Feuerfunken', accent: 'from-orange-600/25 to-red-600/25 border-orange-400/40' },
  { id: 'hiphop_bounce', subtitle: 'Bass-reaktive 3D-Subwoofer-Säulen', accent: 'from-violet-600/25 to-cyan-600/25 border-violet-400/40' },
  { id: 'disco_lasers', subtitle: 'Club-Laserbeams & Lichtshow', accent: 'from-emerald-500/20 to-cyan-500/20 border-emerald-400/40' },
  { id: 'ambient_nebula', subtitle: 'Sanfte kosmische Nebel-Wellen', accent: 'from-indigo-500/25 to-sky-500/25 border-indigo-400/40' },
  { id: 'acoustic_aurora', subtitle: '3D-Klang-Nordlichter für Akustik & Klassik', accent: 'from-teal-500/25 to-purple-500/25 border-teal-400/40' },
];

// Exclude pure minimalist UI-only skins that have no scenic backdrop
const SCENIC_WORLD_SKINS = SKINS.filter(
  (s) => s.id !== 'cupertino' && s.id !== 'paper'
);

export default function ScreensaverMenuModal() {
  const {
    showScreensaverMenu,
    setShowScreensaverMenu,
    openZenScreensaver,
    openVisualizer3D,
    visualizerPreset,
    zenMode,
    showVisualizer3D,
    screensaverWorldOverride,
    activeStageVisual,
    resetStageVisual,
  } = useNavStore();

  const [tab, setTab] = useState<'worlds' | 'visualizer'>('worlds');
  const [mounted, setMounted] = useState(false);
  const [activeAppSkin, setActiveAppSkin] = useState<SkinId>('synthwave');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!showScreensaverMenu) return;
    const attr = document.documentElement.getAttribute('data-skin') as SkinId | null;
    setActiveAppSkin(attr || 'synthwave');
    // Default to whichever mode is currently active
    if (showVisualizer3D) {
      setTab('visualizer');
    } else if (zenMode) {
      setTab('worlds');
    }
  }, [showScreensaverMenu, showVisualizer3D, zenMode]);

  useEffect(() => {
    if (!showScreensaverMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowScreensaverMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showScreensaverMenu, setShowScreensaverMenu]);

  if (!mounted || !showScreensaverMenu) return null;

  const activeWorldId = zenMode && screensaverWorldOverride ? screensaverWorldOverride : activeAppSkin;
  const currentSkinMeta = SKINS.find((s) => s.id === activeAppSkin);
  const armedLabel = activeStageVisual
    ? activeStageVisual.kind === 'visualizer'
      ? `3D-Visualizer (${getPresetLabel(activeStageVisual.preset)})`
      : SKINS.find((s) => s.id === (activeStageVisual.worldId || activeAppSkin))?.label || 'Aktuelle Themenwelt'
    : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-150"
      onClick={() => setShowScreensaverMenu(false)}
    >
      <div
        className="relative w-full max-w-2xl max-h-[85vh] flex flex-col rounded-3xl bg-[#0b0718]/95 border border-cyan-400/30 shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden font-mono text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-purple-500/30 to-cyan-500/30 border border-cyan-400/40 flex items-center justify-center">
              <Monitor className="w-4 h-4 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white leading-tight">
                Bildschirmschoner &amp; Visuals
              </h2>
              <p className="text-[11px] text-slate-400">
                Wähle zwischen gemütlicher Themenwelt oder beat-reaktiver 3D-Musikshow
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowScreensaverMenu(false)}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Visual Auto-Stage Status & Reset to Standard */}
        {armedLabel && (
          <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-400/35 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-cyan-200 truncate">
                ✨ Aktives Vollbild-Visual: {armedLabel}
              </p>
              <p className="text-[10px] text-slate-300/90 leading-snug">
                Startet automatisch im Vollbild, sobald du eine Playlist abspielst.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetStageVisual();
                setShowScreensaverMenu(false);
              }}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-[11px] font-bold transition"
              title="Aktives Visual deaktivieren und zur Standardansicht zurückkehren"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="px-5 pt-3 pb-2">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white/5 border border-white/10">
            <button
              type="button"
              onClick={() => setTab('worlds')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition ${
                tab === 'worlds'
                  ? 'bg-gradient-to-r from-purple-600/80 to-cyan-600/80 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Themenwelten (Ambiente)</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('visualizer')}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition ${
                tab === 'visualizer'
                  ? 'bg-gradient-to-r from-pink-600/80 to-cyan-600/80 text-white shadow-md'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>3D-Visualizer (Musik-Show)</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 pb-5 pt-2">
          {tab === 'worlds' ? (
            <div className="space-y-3">
              {/* Quick start current app theme */}
              <button
                type="button"
                onClick={() => openZenScreensaver(null)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-purple-500/20 via-indigo-500/20 to-cyan-500/20 border border-cyan-400/40 hover:border-cyan-300 transition text-left group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-2xl">{currentSkinMeta?.emoji || '✨'}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      Aktuelle Welt starten: {currentSkinMeta?.label || activeAppSkin}
                    </p>
                    <p className="text-[11px] text-cyan-200/80 truncate">
                      Vollbild-Schoner mit schwebendem Mini-Player · ESC oder Doppelklick beendet
                    </p>
                  </div>
                </div>
                <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-200 text-xs font-bold group-hover:bg-cyan-500/30 shrink-0">
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Starten
                </span>
              </button>

              {/* Choose any unlocked world just for the screensaver (keeps app skin untouched) */}
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-2 px-1">
                  Oder direkt eine Themenwelt als Schoner starten (App-Design bleibt unverändert)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {SCENIC_WORLD_SKINS.map((world) => {
                    const unlocked = isSkinUnlocked(world.id);
                    const isActive = zenMode && activeWorldId === world.id;
                    return (
                      <button
                        key={world.id}
                        type="button"
                        disabled={!unlocked}
                        onClick={() => openZenScreensaver(world.id)}
                        className={`relative flex items-center gap-2.5 p-2.5 rounded-2xl border text-left transition ${
                          isActive
                            ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_16px_rgba(34,211,238,0.25)]'
                            : unlocked
                              ? 'border-white/10 bg-white/[0.03] hover:bg-white/10 hover:border-white/25'
                              : 'border-white/5 bg-white/[0.015] opacity-45 cursor-not-allowed'
                        }`}
                      >
                        <span
                          className="w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 border"
                          style={{
                            background: world.previewBg,
                            borderColor: world.previewBorder,
                          }}
                        >
                          {unlocked ? world.emoji : <Lock className="w-3.5 h-3.5 text-slate-400" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-bold text-slate-100 truncate">
                            {world.label}
                          </p>
                          <p className="text-[9px] text-slate-400 truncate">
                            {unlocked ? world.tagline : 'Noch gesperrt'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {VISUALIZER_PRESETS.map((item) => {
                const isSelected = showVisualizer3D && visualizerPreset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openVisualizer3D(item.id)}
                    className={`flex items-center justify-between gap-3 p-3 rounded-2xl bg-gradient-to-br border text-left transition hover:scale-[1.01] ${item.accent} ${
                      isSelected ? 'ring-2 ring-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.3)]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        {getPresetLabel(item.id)}
                      </p>
                      <p className="text-[10px] text-slate-300/90 mt-0.5 leading-snug">
                        {item.subtitle}
                      </p>
                    </div>
                    <Play className="w-4 h-4 text-white/80 shrink-0 fill-current" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
