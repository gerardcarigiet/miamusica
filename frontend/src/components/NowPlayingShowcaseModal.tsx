'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Mic,
  Tv,
  Disc3,
  ListMusic,
  ListPlus,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Track } from '@/types';

interface NowPlayingShowcaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  upcomingTrack?: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isShuffle: boolean;
  repeatMode: 'off' | 'one' | 'all';
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onOpenLyrics: () => void;
  onOpen3D: () => void;
  onOpenJukebox: () => void;
  onOpenQueue: () => void;
  onOpenExtras: () => void;
  onAddToPlaylist?: () => void;
}

const SPECTRUM_BARS = [
  { dur: 0.62, delay: 0.02, h: 52 },
  { dur: 0.78, delay: 0.14, h: 74 },
  { dur: 0.54, delay: 0.25, h: 90 },
  { dur: 0.86, delay: 0.08, h: 66 },
  { dur: 0.64, delay: 0.31, h: 96 },
  { dur: 0.72, delay: 0.18, h: 80 },
  { dur: 0.58, delay: 0.05, h: 100 },
  { dur: 0.82, delay: 0.22, h: 88 },
  { dur: 0.66, delay: 0.35, h: 72 },
  { dur: 0.52, delay: 0.11, h: 95 },
  { dur: 0.76, delay: 0.28, h: 84 },
  { dur: 0.61, delay: 0.04, h: 100 },
  { dur: 0.88, delay: 0.19, h: 78 },
  { dur: 0.57, delay: 0.33, h: 92 },
  { dur: 0.74, delay: 0.09, h: 68 },
  { dur: 0.63, delay: 0.24, h: 86 },
  { dur: 0.79, delay: 0.15, h: 64 },
  { dur: 0.55, delay: 0.29, h: 78 },
  { dur: 0.71, delay: 0.07, h: 56 },
  { dur: 0.68, delay: 0.21, h: 46 },
];

function formatTime(sec: number) {
  if (!sec || !isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export default function NowPlayingShowcaseModal({
  isOpen,
  onClose,
  track,
  upcomingTrack,
  isPlaying,
  currentTime,
  duration,
  isShuffle,
  repeatMode,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onToggleRepeat,
  onOpenLyrics,
  onOpen3D,
  onOpenJukebox,
  onOpenQueue,
  onOpenExtras,
  onAddToPlaylist,
}: NowPlayingShowcaseModalProps) {
  const [mounted, setMounted] = useState(false);
  const [visualStyle, setVisualStyle] = useState<'vinyl' | 'cover'>('cover');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !mounted || !track) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const specParts: string[] = [];
  if (track.file_format) specParts.push(track.file_format.toUpperCase());
  if (track.bpm) specParts.push(`${Math.round(track.bpm)} BPM`);
  if (track.musical_key) specParts.push(track.musical_key);
  if (typeof track.loudness_lufs === 'number' && isFinite(track.loudness_lufs)) {
    specParts.push(`${track.loudness_lufs.toFixed(1)} LUFS`);
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Jetzt läuft"
      className="fixed inset-0 z-[210] flex flex-col justify-between text-[#F4F3EF] font-sans overflow-hidden select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      style={{
        background:
          'radial-gradient(ellipse 95% 50% at 50% 8%, rgba(232, 74, 39, 0.12), #0B0B0C 62%, #070708 100%)',
      }}
    >
      {/* Subtle Cover Color Aura Backdrop */}
      {track.cover_path && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden opacity-20" aria-hidden="true">
          <img
            src={track.cover_path}
            alt=""
            className="w-full h-full object-cover scale-125"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-[#06030c]/75 to-black" />
        </div>
      )}

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-full bg-white/10 border border-white/15 text-white active:scale-90 transition"
          aria-label="Minimieren"
        >
          <ChevronDown className="w-5 h-5" />
        </button>

        <div className="text-center min-w-0 px-2">
          <p className="text-[10px] uppercase tracking-[0.22em] text-white/60 font-semibold">
            Jetzt läuft · Hi-Fi Studio
          </p>
          <p className="text-xs text-white/90 font-medium truncate max-w-[200px]">
            {track.album || 'MiaMusica'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setVisualStyle((v) => (v === 'vinyl' ? 'cover' : 'vinyl'))}
          className="px-2.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-white/90 flex items-center gap-1 active:scale-95 transition"
          title="Ansicht wechseln (Vinyl / Cover)"
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--cover-secondary, #00f0ff)' }} />
          <span>{visualStyle === 'vinyl' ? 'Vinyl' : 'Cover'}</span>
        </button>
      </div>

      {/* Center Visual Stage: Spinning Hi-Fi Vinyl + Floating Album Art */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 gap-6 min-h-0">
        {visualStyle === 'vinyl' ? (
          <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72">
            {/* Ambient Glow Halo behind Vinyl */}
            <div
              className="absolute inset-2 rounded-full opacity-55 transition-colors duration-700"
              style={{
                background:
                  'radial-gradient(circle, var(--cover-primary, #ff007f) 0%, transparent 70%)',
              }}
            />

            {/* Glossy Spinning Vinyl Disc */}
            <div
              className={`relative w-60 h-60 sm:w-68 sm:h-68 rounded-full vinyl-grooves border-2 border-white/20 shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex items-center justify-center ${
                isPlaying ? 'animate-[spin_7s_linear_infinite]' : ''
              }`}
            >
              {/* Glossy light reflection across grooves */}
              <div
                className="absolute inset-0 rounded-full pointer-events-none"
                style={{
                  background:
                    'conic-gradient(from 45deg, transparent 0deg, rgba(255,255,255,0.14) 24deg, transparent 55deg, transparent 180deg, rgba(255,255,255,0.10) 210deg, transparent 245deg)',
                }}
              />

              {/* Center Album Cover Label */}
              <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-full overflow-hidden border-[3px] border-white/30 shadow-[0_0_25px_rgba(0,0,0,0.8)] flex items-center justify-center bg-slate-900">
                {track.cover_path ? (
                  <img
                    src={track.cover_path}
                    alt={track.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Disc3 className="w-12 h-12 text-white/60" />
                )}
                {/* Spindle Hole */}
                <div className="absolute w-4 h-4 rounded-full bg-black border-2 border-white/40 shadow-inner" />
              </div>
            </div>
          </div>
        ) : (
          <div className="relative w-64 h-64 sm:w-72 sm:h-72">
            <div
              className="absolute -inset-4 rounded-[2.2rem] opacity-55"
              style={{
                background:
                  'radial-gradient(circle, var(--cover-primary, #ff007f) 0%, transparent 72%)',
              }}
            />
            {track.cover_path ? (
              <img
                key={`np-cover-${track.id}`}
                src={track.cover_path}
                alt={track.title}
                className={`relative w-full h-full rounded-3xl object-cover border border-white/20 shadow-[0_24px_60px_rgba(0,0,0,0.8)] transition-transform duration-500 track-cross-dissolve ${
                  isPlaying ? 'scale-100' : 'scale-95 opacity-85'
                }`}
              />
            ) : (
              <div className="relative w-full h-full rounded-3xl bg-white/10 border border-white/15 flex items-center justify-center">
                <Disc3 className="w-20 h-20 text-white/50" />
              </div>
            )}
          </div>
        )}

        {/* Authentic Swiss Hi-Fi Signal-Path Spec Strip (no fake animated bars) */}
        <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] font-mono tabular-nums text-[11px] tracking-[0.08em] text-[#A3A19C]">
          <span
            className={`w-2 h-2 rounded-full ${isPlaying ? 'bg-[#E84A27]' : 'bg-white/25'}`}
            aria-hidden="true"
          />
          <span>{isPlaying ? 'SIGNAL LIVE' : 'PAUSIERT'}</span>
          {specParts.length > 0 && (
            <>
              <span className="text-white/20">·</span>
              <span className="text-[#F4F3EF]/90">{specParts.join(' · ')}</span>
            </>
          )}
        </div>
      </div>

      {/* Bottom Controls & Visual Feature Bar */}
      <div className="relative z-10 px-6 pb-6 space-y-5">
        {/* Track Title & Artist + Quick Add-to-Playlist */}
        <div className="flex items-center justify-between gap-3">
          <div key={`np-meta-${track.id}`} className="min-w-0 flex-1 text-center track-cross-dissolve">
            <h2 className="text-xl font-bold text-white truncate leading-tight">
              {track.title}
            </h2>
            <p
              className="text-sm font-medium truncate mt-0.5"
              style={{ color: 'var(--cover-secondary, #67e8f9)' }}
            >
              {track.artist}
            </p>
          </div>
          {onAddToPlaylist && track.album !== 'Web Radio' && track.id < 999000 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onAddToPlaylist();
              }}
              className="flex-shrink-0 px-3 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
              title="In Playlist speichern"
            >
              <ListPlus className="w-4 h-4" />
              <span>Playlist</span>
            </button>
          )}
        </div>

        {/* Interactive Scrubber */}
        <div className="space-y-1.5">
          <div className="relative h-5 flex items-center">
            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${progressPct}%`,
                  background:
                    'linear-gradient(to right, var(--cover-primary, #ff007f), var(--cover-secondary, #00f0ff))',
                }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
              aria-label="Wiedergabeposition"
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/60 tabular-nums">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        {/* Main Playback Controls */}
        <div className="flex items-center justify-between max-w-xs mx-auto">
          <button
            type="button"
            onClick={onToggleShuffle}
            className={`p-2.5 rounded-full transition ${
              isShuffle ? 'text-white bg-white/15' : 'text-white/50'
            }`}
            aria-label="Zufallswiedergabe"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onPrev}
            className="p-3 text-white active:scale-90 transition"
            aria-label="Vorheriger Titel"
          >
            <SkipBack className="w-6 h-6 fill-current" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="w-16 h-16 rounded-full text-white flex items-center justify-center active:scale-95 transition shadow-[0_0_30px_var(--cover-glow-bg,rgba(255,0,127,0.5))]"
            style={{
              background:
                'linear-gradient(135deg, var(--cover-primary, #ff007f), var(--cover-secondary, #00f0ff))',
            }}
            aria-label={isPlaying ? 'Pause' : 'Abspielen'}
          >
            {isPlaying ? (
              <Pause className="w-7 h-7 fill-current" />
            ) : (
              <Play className="w-7 h-7 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onNext}
            className="p-3 text-white active:scale-90 transition"
            aria-label="Nächster Titel"
          >
            <SkipForward className="w-6 h-6 fill-current" />
          </button>
          <button
            type="button"
            onClick={onToggleRepeat}
            className={`p-2.5 rounded-full transition ${
              repeatMode !== 'off' ? 'text-white bg-white/15' : 'text-white/50'
            }`}
            aria-label="Wiederholen"
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        {/* Feste "Als Nächstes"-Vorschau im Now-Playing-View */}
        {upcomingTrack && upcomingTrack.id !== track.id && (
          <div className="max-w-sm mx-auto flex items-center gap-2.5 px-2.5 py-2 rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQueue();
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left active:opacity-80 transition"
              title="Warteschlange öffnen"
            >
              {upcomingTrack.cover_path ? (
                <img
                  src={upcomingTrack.cover_path}
                  alt={upcomingTrack.title}
                  className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                  <Disc3 className="w-4 h-4 text-cyan-300" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[9px] uppercase tracking-[0.18em] text-cyan-300/90 font-semibold">
                  Als Nächstes{isShuffle ? ' · Shuffle' : ''}
                </p>
                <p className="text-xs font-semibold text-white truncate leading-tight">
                  {upcomingTrack.title}
                </p>
                <p className="text-[10px] text-white/60 truncate leading-tight">
                  {upcomingTrack.artist}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={onNext}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white active:scale-90 transition shrink-0"
              title="Jetzt abspielen"
              aria-label="Nächsten Titel jetzt abspielen"
            >
              <SkipForward className="w-3.5 h-3.5 fill-current" />
            </button>
          </div>
        )}

        {/* 1-Tap Visual & Studio Shortcuts */}
        <div className="grid grid-cols-5 gap-1.5 pt-1 max-w-sm mx-auto">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLyrics();
            }}
            className="flex flex-col items-center gap-1 py-2 rounded-2xl bg-white/[0.07] border border-white/10 text-[10px] font-medium text-white/85 active:scale-95 transition"
          >
            <Mic className="w-4 h-4 text-pink-300" />
            <span>Text</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpen3D();
            }}
            className="flex flex-col items-center gap-1 py-2 rounded-2xl bg-white/[0.07] border border-white/10 text-[10px] font-medium text-white/85 active:scale-95 transition"
          >
            <Tv className="w-4 h-4 text-cyan-300" />
            <span>3D</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenJukebox();
            }}
            className="flex flex-col items-center gap-1 py-2 rounded-2xl bg-white/[0.07] border border-white/10 text-[10px] font-medium text-white/85 active:scale-95 transition"
          >
            <Disc3 className="w-4 h-4 text-amber-300" />
            <span>Jukebox</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQueue();
            }}
            className="flex flex-col items-center gap-1 py-2 rounded-2xl bg-white/[0.07] border border-white/10 text-[10px] font-medium text-white/85 active:scale-95 transition"
          >
            <ListMusic className="w-4 h-4 text-purple-300" />
            <span>Queue</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenExtras();
            }}
            className="flex flex-col items-center gap-1 py-2 rounded-2xl bg-white/[0.07] border border-white/10 text-[10px] font-medium text-white/85 active:scale-95 transition"
          >
            <SlidersHorizontal className="w-4 h-4 text-emerald-300" />
            <span>Extras</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
