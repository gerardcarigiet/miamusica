'use client';

import React, { useEffect, useState } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { createPortal } from 'react-dom';
import { Disc3, Maximize2, Pause, Play, SkipBack, SkipForward, Tv, X } from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';

interface TvKioskModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function TvKioskModal({ isOpen, onClose }: TvKioskModalProps) {
  useEscapeClose(isOpen, onClose);
  const { currentTrack, isPlaying, togglePlay, playNext, playPrevious } = usePlayerStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  const enterFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const coverSrc = currentTrack?.cover_path
    ? currentTrack.cover_path.startsWith('http') || currentTrack.cover_path.startsWith('/api/covers/')
      ? currentTrack.cover_path
      : `/api/covers/${currentTrack.cover_path}`
    : null;

  return createPortal(
    <div className="fixed inset-0 z-[240] bg-[#070310] text-white flex flex-col justify-between p-6 sm:p-10 overflow-hidden">
      {/* Ambient Cover Backdrop */}
      {coverSrc && (
        <div
          className="absolute inset-0 bg-cover bg-center opacity-20 blur-3xl scale-110 pointer-events-none"
          style={{ backgroundImage: `url(${coverSrc})` }}
        />
      )}

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Tv className="w-6 h-6 text-cyan-400" />
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-cyan-300">
              MiaMusica · Wohnzimmer TV-Kiosk
            </p>
            <p className="text-[11px] text-slate-400">
              Vom Sofa steuern: Öffne MiaMusica auf dem Handy → Listen Together / Connect
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={enterFullscreen}
            className="px-3.5 py-2 rounded-xl bg-slate-900/80 border border-cyan-500/40 text-cyan-200 hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5"
          >
            <Maximize2 className="w-4 h-4" />
            <span>Vollbild</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-900/80 border border-slate-700 text-slate-200 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Living-Room Stage */}
      <div className="relative z-10 flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 my-auto max-w-6xl w-full mx-auto">
        {/* Giant Cover / Spinning LP */}
        <div className="w-64 h-64 sm:w-80 sm:h-80 lg:w-96 lg:h-96 rounded-3xl overflow-hidden border-2 border-pink-500/50 shadow-[0_0_60px_rgba(236,72,153,0.35)] bg-slate-900 flex items-center justify-center flex-shrink-0">
          {coverSrc ? (
            <img src={coverSrc} alt={currentTrack?.title || 'Cover'} className="w-full h-full object-cover" />
          ) : (
            <Disc3 className={`w-32 h-32 text-cyan-400 ${isPlaying ? 'animate-spin' : ''}`} />
          )}
        </div>

        {/* Giant Title, Artist & Lyrics Preview */}
        <div className="space-y-4 text-center lg:text-left min-w-0 flex-1 max-w-2xl">
          <p className="text-xs sm:text-sm uppercase tracking-widest text-cyan-400 font-bold">
            {currentTrack?.album || 'MiaMusica Hi-Fi Studio'}
            {currentTrack?.release_year ? ` · ${currentTrack.release_year}` : ''}
          </p>
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-white leading-tight">
            {currentTrack?.title || 'Bereit für eure Musik'}
          </h1>
          <p className="text-xl sm:text-3xl font-bold text-pink-400">
            {currentTrack?.artist || 'Wähle einen Song oder eine Playlist'}
          </p>

          {currentTrack?.lyrics && (
            <div className="mt-4 p-4 rounded-2xl bg-black/45 border border-white/10 max-h-40 overflow-y-auto text-sm sm:text-base text-slate-200 whitespace-pre-line leading-relaxed">
              {currentTrack.lyrics}
            </div>
          )}

          {/* Subtle Living-Room Controls */}
          <div className="flex items-center justify-center lg:justify-start gap-4 pt-3">
            <button
              type="button"
              onClick={playPrevious}
              className="p-3.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
            >
              <SkipBack className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="p-5 rounded-full bg-gradient-to-r from-pink-600 to-cyan-600 text-white shadow-xl hover:opacity-95 transition"
            >
              {isPlaying ? <Pause className="w-8 h-8 fill-current" /> : <Play className="w-8 h-8 fill-current" />}
            </button>
            <button
              type="button"
              onClick={playNext}
              className="p-3.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
            >
              <SkipForward className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Status */}
      <div className="relative z-10 text-center text-xs text-slate-500 font-mono">
        MiaMusica · Wohnzimmer-Anzeige {currentTrack?.bpm ? `· ${Math.round(currentTrack.bpm)} BPM` : ''}{' '}
        {currentTrack?.mood_label ? `· ${currentTrack.mood_label}` : ''}
      </div>
    </div>,
    document.body
  );
}
