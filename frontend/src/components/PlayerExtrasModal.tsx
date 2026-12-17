'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Bot, Tv, Mic, Sparkles, X, SlidersHorizontal, Sliders, ListMusic, Disc3, Radio, Wifi } from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';

interface PlayerExtrasModalProps {
  isOpen: boolean;
  onClose: () => void;
  track?: Track | null;
  isRadio?: boolean;
  isMissingMetadata?: boolean;
  isDjEnabled?: boolean;
  onOpenBookmark?: () => void;
  onOpenDj?: () => void;
  onOpen3D?: () => void;
  onOpenLyrics?: () => void;
  onOpenIdentify?: () => void;
  onOpenEqualizer?: () => void;
  onOpenQueue?: () => void;
  onOpenTogether?: () => void;
}

function checkMissingMetadata(t?: Partial<Track> | null): boolean {
  if (!t) return false;
  const title = (t.title || '').toLowerCase().trim();
  const artist = (t.artist || '').toLowerCase().trim();

  if (artist === 'unknown artist' || artist === '' || artist === 'unbekannter künstler') return true;
  if (title === 'unknown title' || title === '' || title === 'unbekannter titel') return true;

  if (/^[0-9a-f]{20,}/.test(title)) return true;
  if (/^(\d+\s+)?(titel|track|neue aufnahme)\b/i.test(title)) return true;

  return false;
}

export default function PlayerExtrasModal({
  isOpen,
  onClose,
  track,
  isRadio,
  isMissingMetadata,
  isDjEnabled,
  onOpenBookmark,
  onOpenDj,
  onOpen3D,
  onOpenLyrics,
  onOpenIdentify,
  onOpenEqualizer,
  onOpenQueue,
  onOpenTogether,
}: PlayerExtrasModalProps) {
  const store = usePlayerStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  const activeTrack = track ?? store.currentTrack ?? { id: 0, title: 'MiaMusica Player', artist: 'Extras & Tools', album: '' };
  const radioActive = isRadio ?? (activeTrack.album === 'Web Radio' || activeTrack.id >= 999000);
  const missingMeta = isMissingMetadata ?? checkMissingMetadata(activeTrack);
  const djActive = isDjEnabled ?? store.isDjEnabled;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl animate-fade-in font-mono">
      <div className="relative w-full max-w-lg max-h-[85vh] bg-[#0e071b]/95 border border-pink-500/50 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden flex flex-col">
        {/* Header - Aligned 1:1 with TrackIdentifyModal */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300 flex items-center gap-1.5">
                <span>Player Extras & Tools</span>
                <Sparkles className="w-4 h-4 text-pink-400 animate-pulse" />
              </h2>
              <p className="text-[10px] text-slate-400 truncate max-w-[200px] sm:max-w-[280px]">
                {activeTrack.title} • {activeTrack.artist}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feature Cards Grid (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            {/* Quick Mobile Essentials: Queue & Jukebox & Listen Together & Data Saver */}
            {onOpenQueue && (
              <button
                onClick={() => {
                  onClose();
                  onOpenQueue();
                }}
                className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-cyan-400/50 transition text-left space-y-1.5 group shadow-lg"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                    <ListMusic className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-bold text-cyan-300 bg-cyan-950/80 px-2 py-0.5 rounded-full border border-cyan-500/30">
                    {store.queue.length} Titel
                  </span>
                </div>
                <div>
                  <p className="font-bold text-xs text-slate-100">Warteschlange</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Nächste Titel ansehen & sortieren</p>
                </div>
              </button>
            )}

            <button
              onClick={() => {
                onClose();
                useNavStore.getState().setShowJukebox(true);
              }}
              className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-950/50 to-pink-950/30 border border-amber-500/40 hover:border-amber-400 transition text-left space-y-1.5 group shadow-lg"
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  <Disc3 className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-bold text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded-full border border-amber-500/30">
                  Retro
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100">Wurlitzer Jukebox</p>
                <p className="text-[10px] text-slate-400 mt-0.5">Vollbild Mini-LP-Wechsler</p>
              </div>
            </button>

            {onOpenTogether && (
              <button
                onClick={() => {
                  onClose();
                  onOpenTogether();
                }}
                className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-emerald-400/50 transition text-left space-y-1.5 group shadow-lg"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    <Radio className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    Sync
                  </span>
                </div>
                <div>
                  <p className="font-bold text-xs text-slate-100">Listen Together</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Synchron mit der Familie hören</p>
                </div>
              </button>
            )}

            <button
              onClick={() => store.toggleDataSaver()}
              className={`p-3.5 rounded-2xl border transition text-left space-y-1.5 group shadow-lg ${
                store.dataSaver
                  ? 'bg-emerald-950/50 border-emerald-400/60'
                  : 'bg-slate-900/60 border-slate-800 hover:border-emerald-400/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  <Wifi className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {store.dataSaver ? 'Aktiv (128k)' : 'Aus'}
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100">Daten-Sparmodus</p>
                <p className="text-[10px] text-slate-400 mt-0.5">Sparsamer 128 kbps Mobilfunk-Stream</p>
              </div>
            </button>

            {/* Card 1: Radio Merkzettel & Historie */}
            {radioActive && (
              <button
                onClick={() => {
                  onClose();
                  onOpenBookmark?.();
                }}
                className="p-4 rounded-2xl bg-gradient-to-br from-purple-950/60 to-pink-950/40 border border-purple-500/40 hover:border-pink-400 transition text-left space-y-2 group shadow-lg"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-pink-500/20 text-pink-300 border border-pink-500/40 group-hover:scale-110 transition-transform">
                    <Bookmark className="w-5 h-5 fill-current" />
                  </div>
                  <span className="text-[10px] font-bold text-cyan-400 bg-cyan-950/80 px-2 py-0.5 rounded-full border border-cyan-500/30">
                    Radio
                  </span>
                </div>
                <div>
                  <p className="font-bold text-xs text-slate-100 group-hover:text-cyan-300 transition">
                    Radio Merkzettel & Historie
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Song speichern & letzte 10 gelaufene Titel anzeigen
                  </p>
                </div>
              </button>
            )}

            {/* Card 2: DJ & Beat-Crossfade */}
            <button
              onClick={() => {
                onClose();
                onOpenDj?.();
              }}
              className={`p-4 rounded-2xl border transition text-left space-y-2 group shadow-lg ${
                djActive || store.crossfadeDuration > 0
                  ? 'bg-gradient-to-br from-purple-950/80 to-cyan-950/50 border-cyan-400/60'
                  : 'bg-slate-900/60 border-slate-800 hover:border-cyan-500/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 group-hover:scale-110 transition-transform">
                  <Bot className="w-5 h-5 animate-pulse" />
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    djActive
                      ? 'bg-pink-500/30 text-pink-300 border-pink-400/50'
                      : store.crossfadeDuration > 0
                      ? 'bg-cyan-500/30 text-cyan-300 border-cyan-400/50'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  {djActive
                    ? `Mit Stimme (${store.crossfadeDuration}s)`
                    : store.crossfadeDuration > 0
                    ? `Ohne Stimme (${store.crossfadeDuration}s)`
                    : 'Inaktiv'}
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100 group-hover:text-cyan-300 transition">
                  DJ & Beat-Crossfade
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {djActive
                    ? 'Radio-Moderator Sprachdurchsagen & Beat-Überblendung'
                    : store.crossfadeDuration > 0
                    ? 'Nur Beat-Überblendung (ohne Sprachdurchsage)'
                    : 'Automatische Song-Überblendung & Moderator'}
                </p>
              </div>
            </button>

            {/* Card 3: 3D Cyberpunk Visualizer */}
            <button
              onClick={() => {
                onClose();
                if (onOpen3D) {
                  onOpen3D();
                } else {
                  store.setShowVisualizer3D(true);
                }
              }}
              className="p-4 rounded-2xl bg-gradient-to-br from-pink-950/60 to-purple-950/40 border border-pink-500/40 hover:border-cyan-400 transition text-left space-y-2 group shadow-lg"
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-pink-500/20 text-pink-400 border border-pink-500/40 group-hover:scale-110 transition-transform">
                  <Tv className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold text-pink-300 bg-pink-950/80 px-2 py-0.5 rounded-full border border-pink-500/30">
                  Fullscreen
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100 group-hover:text-cyan-300 transition">
                  3D Cyberpunk Visualizer
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Vollbild 3D-Tunnel & Partikel-Explosionen zur Musik
                </p>
              </div>
            </button>

            {/* Card 4: Songtext (Lyrics) */}
            <button
              onClick={() => {
                onClose();
                onOpenLyrics?.();
              }}
              className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 hover:border-pink-500/50 transition text-left space-y-2 group shadow-lg"
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/40 group-hover:scale-110 transition-transform">
                  <Mic className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold text-purple-300 bg-purple-950/80 px-2 py-0.5 rounded-full border border-purple-500/30">
                  Text
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100 group-hover:text-cyan-300 transition">
                  Songtext (Lyrics)
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Liedtext in Echtzeit anzeigen & mitsingen
                </p>
              </div>
            </button>

            {/* Card 5: Equalizer & ReplayGain */}
            <button
              onClick={() => {
                onClose();
                if (onOpenEqualizer) {
                  onOpenEqualizer();
                } else {
                  store.setShowEqualizerModal(true);
                }
              }}
              className={`p-4 rounded-2xl border transition text-left space-y-2 group shadow-lg ${
                store.eqEnabled || store.normalizeVolume
                  ? 'bg-gradient-to-br from-cyan-950/70 to-emerald-950/40 border-cyan-400/50'
                  : 'bg-slate-900/60 border-slate-800 hover:border-cyan-500/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 group-hover:scale-110 transition-transform">
                  <Sliders className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {store.eqEnabled ? `EQ: ${store.eqPreset}` : store.normalizeVolume ? 'ReplayGain' : 'Aus'}
                </span>
              </div>
              <div>
                <p className="font-bold text-xs text-slate-100 group-hover:text-cyan-300 transition">
                  Equalizer & ReplayGain
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  5-Band Klangregelung & automatische Lautstärke-Angleichung
                </p>
              </div>
            </button>

            {/* Card 6: Metadaten Erkennen */}
            {missingMeta && (
              <button
                onClick={() => {
                  onClose();
                  onOpenIdentify?.();
                }}
                className="p-4 rounded-2xl bg-gradient-to-br from-pink-600/30 to-purple-600/30 border border-pink-400 hover:border-cyan-300 transition text-left space-y-2 group shadow-lg col-span-1 sm:col-span-2 animate-pulse"
              >
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-pink-500/20 text-cyan-300 border border-pink-500/40 group-hover:scale-110 transition-transform">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-bold text-pink-300 bg-pink-950/80 px-2 py-0.5 rounded-full border border-pink-500/30">
                    Empfohlen
                  </span>
                </div>
                <div>
                  <p className="font-bold text-xs text-cyan-300">
                    Metadaten automatisch erkennen
                  </p>
                  <p className="text-[10px] text-slate-300 mt-0.5">
                    Fehlenden Titel & Künstler per Shazam Audio-Spektrogramm identifizieren
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
