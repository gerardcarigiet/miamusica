'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Play, Pause, SkipBack, SkipForward, Music, Sparkles, Heart, ThumbsUp } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import { usePlayerStore } from '@/store/usePlayerStore';

const POS_STORAGE_KEY = 'miamusica_zen_pos_v1';

export default function ZenScreensaverOverlay() {
  const { zenMode, setZenMode, showScreensaverMenu, setShowScreensaverMenu } = useNavStore();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    togglePlay,
    playNext,
    playPrevious,
    likedTrackIds,
    favoriteTrackIds,
    toggleLikeCurrentTrack,
    toggleFavoriteCurrentTrack,
  } = usePlayerStore();

  const canRate = Boolean(
    currentTrack && !(currentTrack.album === 'Web Radio' || currentTrack.id >= 998000)
  );
  const isFavorited = Boolean(canRate && currentTrack && favoriteTrackIds.includes(currentTrack.id));
  const isLiked = Boolean(canRate && currentTrack && (isFavorited || likedTrackIds.includes(currentTrack.id)));

  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(POS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
            return { x: parsed.x, y: parsed.y };
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (zenMode) {
      document.documentElement.setAttribute('data-zen-mode', 'true');
    } else {
      document.documentElement.removeAttribute('data-zen-mode');
    }
    return () => {
      document.documentElement.removeAttribute('data-zen-mode');
    };
  }, [zenMode]);

  useEffect(() => {
    if (!zenMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showScreensaverMenu) {
        setZenMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zenMode, showScreensaverMenu, setZenMode]);

  useEffect(() => {
    if (!zenMode || !pos) return;
    const clamp = () => {
      const rect = cardRef.current?.getBoundingClientRect();
      const w = rect?.width || 300;
      const h = rect?.height || 52;
      setPos((prev) => {
        if (!prev) return prev;
        return {
          x: Math.max(10, Math.min(window.innerWidth - w - 10, prev.x)),
          y: Math.max(10, Math.min(window.innerHeight - h - 10, prev.y)),
        };
      });
    };
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [zenMode, pos !== null]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const rect = cardRef.current?.getBoundingClientRect();
    const w = rect?.width || 300;
    const h = rect?.height || 52;
    const nextX = Math.max(
      10,
      Math.min(window.innerWidth - w - 10, dragRef.current.origX + (e.clientX - dragRef.current.startClientX))
    );
    const nextY = Math.max(
      10,
      Math.min(window.innerHeight - h - 10, dragRef.current.origY + (e.clientY - dragRef.current.startClientY))
    );
    setPos({ x: nextX, y: nextY });
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    if (pos) {
      try {
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
      } catch {
        // ignore
      }
    }
  };

  if (!zenMode) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      onDoubleClick={() => setZenMode(false)}
      className="fixed inset-0 z-[120] pointer-events-auto select-none"
      title="Doppelklick oder ESC zum Zurückkehren"
    >
      {/* Ultra-Compact Draggable Mini-Player Pill */}
      <div
        ref={cardRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={(e) => e.stopPropagation()}
        style={
          pos
            ? {
                position: 'fixed',
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                borderColor: 'var(--cover-primary, rgba(34, 211, 238, 0.35))',
              }
            : {
                position: 'fixed',
                left: '50%',
                bottom: '28px',
                transform: 'translateX(-50%)',
                borderColor: 'var(--cover-primary, rgba(34, 211, 238, 0.35))',
              }
        }
        className={`w-[320px] sm:w-[360px] rounded-full bg-[#0c0618]/75 backdrop-blur-xl border shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden font-mono touch-none ${
          dragging ? 'cursor-grabbing scale-[1.02]' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-2.5 px-2.5 py-1.5">
          {/* Compact Spinning Cover */}
          <div className="relative flex items-center justify-center flex-shrink-0">
            <div
              className={`w-8 h-8 rounded-full vinyl-grooves border border-cyan-400/60 flex items-center justify-center ${
                isPlaying ? 'animate-[spin_3.5s_linear_infinite]' : ''
              }`}
            >
              <div className="w-2.5 h-2.5 rounded-full bg-pink-500" />
            </div>
            {currentTrack?.cover_path ? (
              <img
                src={currentTrack.cover_path}
                alt={currentTrack.title}
                className="w-6 h-6 rounded-full object-cover absolute border border-purple-500/60"
              />
            ) : (
              <Music className="w-3 h-3 text-cyan-300 absolute" />
            )}
          </div>

          {/* Compact Title & Artist */}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold text-cyan-200 truncate leading-tight">
              {currentTrack ? currentTrack.title : 'MiaMusica'}
            </p>
            <p className="text-[9px] text-pink-400/90 truncate leading-tight">
              {currentTrack ? currentTrack.artist : 'Bildschirmschoner'}
            </p>
          </div>

          {/* Minimal Controls */}
          <div className="flex items-center gap-0.5 flex-shrink-0">
            {canRate && (
              <>
                <button
                  type="button"
                  onClick={() => toggleLikeCurrentTrack()}
                  className={`p-1.5 rounded-full transition ${
                    isLiked ? 'text-cyan-300' : 'text-slate-400 hover:text-cyan-300'
                  }`}
                  title={isLiked ? 'Like entfernen' : 'Song liken'}
                >
                  <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavoriteCurrentTrack()}
                  className={`p-1.5 rounded-full transition ${
                    isFavorited ? 'text-pink-400' : 'text-slate-400 hover:text-pink-400'
                  }`}
                  title={isFavorited ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                >
                  <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={playPrevious}
              disabled={!currentTrack}
              className="p-1.5 rounded-full text-slate-300 hover:text-cyan-300 disabled:opacity-30 transition"
              title="Zurück"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              disabled={!currentTrack}
              className="p-1.5 rounded-full bg-gradient-to-r from-pink-600 to-cyan-500 text-white disabled:opacity-30 transition"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={playNext}
              disabled={!currentTrack}
              className="p-1.5 rounded-full text-slate-300 hover:text-cyan-300 disabled:opacity-30 transition"
              title="Weiter"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowScreensaverMenu(true)}
              className="p-1.5 ml-0.5 rounded-full text-purple-300 hover:bg-purple-500/20 hover:text-cyan-200 transition"
              title="Schoner & 3D-Visualizer wechseln"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZenMode(false)}
              className="p-1.5 rounded-full text-cyan-300 hover:bg-cyan-500/20 transition"
              title="Zurück zu den Inhalten (oder ESC)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Hairline bottom progress bar */}
        <div className="h-[2px] w-full bg-slate-800/70">
          <div
            className="h-full bg-gradient-to-r from-pink-500 via-purple-400 to-cyan-400 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
