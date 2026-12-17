'use client';

import React, { useEffect, useState } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { createPortal } from 'react-dom';
import { Car, Heart, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, X } from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';

interface DriveModeModalProps {
  isOpen: boolean;
  onClose: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: (trackId: number) => void;
}

export default function DriveModeModal({
  isOpen,
  onClose,
  isFavorite = false,
  onToggleFavorite,
}: DriveModeModalProps) {
  const { currentTrack, isPlaying, togglePlay, playNext, playPrevious, volume, setVolume } = usePlayerStore();
  useEscapeClose(isOpen, onClose);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="drive-mode-overlay fixed inset-0 z-[240] bg-black/40 backdrop-blur-md text-white flex flex-col justify-between p-5 sm:p-8 select-none">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="scratchy-glass-card px-4 py-2.5 rounded-2xl flex items-center gap-2 text-cyan-400 font-black uppercase tracking-widest text-sm">
          <Car className="w-6 h-6" />
          <span>Auto / Drive Mode</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="scratchy-glass-card px-4 py-3 rounded-2xl font-black text-sm flex items-center gap-2 active:scale-95 transition"
        >
          <X className="w-5 h-5" />
          <span>Beenden</span>
        </button>
      </div>

      {/* Giant Track Info */}
      <div className="scratchy-glass-card max-w-3xl w-full mx-auto rounded-3xl p-6 sm:p-8 text-center space-y-2 my-4">
        <h1 className="text-3xl sm:text-5xl font-black leading-tight line-clamp-2">
          {currentTrack?.title || 'Kein Song aktiv'}
        </h1>
        <p className="text-xl sm:text-2xl font-bold text-pink-400 truncate">
          {currentTrack?.artist || 'Starte einen Song in MiaMusica'}
        </p>
      </div>

      {/* Giant Blind-Tap Controls */}
      <div className="space-y-4 max-w-2xl w-full mx-auto">
        <div className="grid grid-cols-3 gap-4">
          <button
            type="button"
            onClick={playPrevious}
            className="scratchy-glass-card min-h-[110px] sm:min-h-[130px] rounded-3xl active:scale-95 flex flex-col items-center justify-center gap-2 transition"
          >
            <SkipBack className="w-10 h-10 text-cyan-400" />
            <span className="text-sm font-black uppercase">Zurück</span>
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="min-h-[110px] sm:min-h-[130px] rounded-3xl bg-gradient-to-br from-pink-600 to-cyan-600 border-2 border-white/40 active:scale-95 flex flex-col items-center justify-center gap-2 shadow-2xl transition"
          >
            {isPlaying ? <Pause className="w-14 h-14 fill-current" /> : <Play className="w-14 h-14 fill-current" />}
            <span className="text-sm font-black uppercase">{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={playNext}
            className="scratchy-glass-card min-h-[110px] sm:min-h-[130px] rounded-3xl active:scale-95 flex flex-col items-center justify-center gap-2 transition"
          >
            <SkipForward className="w-10 h-10 text-cyan-400" />
            <span className="text-sm font-black uppercase">Weiter</span>
          </button>
        </div>

        {/* Secondary Giant Row: Volume & Favorite */}
        <div className="grid grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setVolume(Math.max(0, Number((volume - 0.15).toFixed(2))))}
            className="scratchy-glass-card min-h-[76px] rounded-2xl active:scale-95 flex items-center justify-center gap-2 font-black text-lg transition"
          >
            <Volume1 className="w-7 h-7 text-cyan-400" />
            <span>Leiser</span>
          </button>

          <button
            type="button"
            onClick={() => currentTrack && onToggleFavorite?.(currentTrack.id)}
            className={`scratchy-glass-card min-h-[76px] rounded-2xl active:scale-95 flex items-center justify-center gap-2 font-black text-lg transition ${
              isFavorite ? 'ring-2 ring-pink-400 text-pink-300' : ''
            }`}
          >
            <Heart className={`w-7 h-7 ${isFavorite ? 'fill-pink-500 text-pink-500' : ''}`} />
            <span>Favorit</span>
          </button>

          <button
            type="button"
            onClick={() => setVolume(Math.min(1, Number((volume + 0.15).toFixed(2))))}
            className="scratchy-glass-card min-h-[76px] rounded-2xl active:scale-95 flex items-center justify-center gap-2 font-black text-lg transition"
          >
            <Volume2 className="w-7 h-7 text-cyan-400" />
            <span>Lauter</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
