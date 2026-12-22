'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Music,
  Sparkles,
  Heart,
  ThumbsUp,
  RotateCcw,
} from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import { usePlayerStore } from '@/store/usePlayerStore';

const POS_STORAGE_KEY = 'miamusica_zen_pos_v1';
const AUTO_HIDE_MS = 6000;

type TvControlKey = 'prev' | 'play' | 'next' | 'menu' | 'back' | 'reset';
const TV_CONTROL_ORDER: TvControlKey[] = ['prev', 'play', 'next', 'menu', 'back', 'reset'];

export default function ZenScreensaverOverlay() {
  const {
    zenMode,
    setZenMode,
    showScreensaverMenu,
    setShowScreensaverMenu,
    initStageVisual,
    resetStageVisual,
    activateStageVisualIfArmed,
  } = useNavStore();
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
  const isLiked = Boolean(
    canRate && currentTrack && (isFavorited || likedTrackIds.includes(currentTrack.id))
  );

  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [tvFocusIdx, setTvFocusIdx] = useState<number | null>(null);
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

  // Hydrate armed stage visual once and auto-enter fullscreen when playback starts while armed
  useEffect(() => {
    initStageVisual();
    const onPlaybackStarted = () => {
      activateStageVisualIfArmed();
    };
    window.addEventListener('miamusica:playback-started', onPlaybackStarted);
    return () => {
      window.removeEventListener('miamusica:playback-started', onPlaybackStarted);
    };
  }, [initStageVisual, activateStageVisualIfArmed]);

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, AUTO_HIDE_MS);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (zenMode) {
      document.documentElement.setAttribute('data-zen-mode', 'true');
      setControlsVisible(true);
      setTvFocusIdx(null);
      scheduleAutoHide();
    } else {
      document.documentElement.removeAttribute('data-zen-mode');
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    }
    return () => {
      document.documentElement.removeAttribute('data-zen-mode');
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [zenMode, scheduleAutoHide]);

  // Keep controls visible while screensaver menu is open or dragging
  useEffect(() => {
    if (!zenMode) return;
    if (showScreensaverMenu || dragging) {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setControlsVisible(true);
    } else {
      scheduleAutoHide();
    }
  }, [zenMode, showScreensaverMenu, dragging, scheduleAutoHide]);

  const triggerTvAction = useCallback(
    (action: TvControlKey) => {
      switch (action) {
        case 'prev':
          playPrevious();
          break;
        case 'play':
          togglePlay();
          break;
        case 'next':
          playNext();
          break;
        case 'menu':
          setShowScreensaverMenu(true);
          break;
        case 'back':
          setZenMode(false);
          break;
        case 'reset':
          resetStageVisual();
          break;
      }
    },
    [playPrevious, togglePlay, playNext, setShowScreensaverMenu, setZenMode, resetStageVisual]
  );

  // TV Remote (D-Pad, OK/Enter, Back, Media Keys) & Keyboard support
  useEffect(() => {
    if (!zenMode || showScreensaverMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      if (key === 'Escape' || key === 'Backspace' || key === 'BrowserBack') {
        e.preventDefault();
        setZenMode(false);
        return;
      }
      if (key === 'MediaPlayPause') {
        e.preventDefault();
        wakeControls();
        togglePlay();
        return;
      }
      if (key === 'MediaTrackNext') {
        e.preventDefault();
        wakeControls();
        playNext();
        return;
      }
      if (key === 'MediaTrackPrevious') {
        e.preventDefault();
        wakeControls();
        playPrevious();
        return;
      }
      if (key === 'ArrowRight') {
        e.preventDefault();
        wakeControls();
        setTvFocusIdx((prev) =>
          prev === null ? 1 : (prev + 1) % TV_CONTROL_ORDER.length
        );
        return;
      }
      if (key === 'ArrowLeft') {
        e.preventDefault();
        wakeControls();
        setTvFocusIdx((prev) =>
          prev === null
            ? 1
            : (prev - 1 + TV_CONTROL_ORDER.length) % TV_CONTROL_ORDER.length
        );
        return;
      }
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        e.preventDefault();
        wakeControls();
        setTvFocusIdx((prev) => (prev === null ? 1 : prev));
        return;
      }
      if (key === 'Enter' || key === ' ' || key === 'OK') {
        e.preventDefault();
        if (!controlsVisible) {
          wakeControls();
          setTvFocusIdx(1);
          return;
        }
        wakeControls();
        const activeKey = tvFocusIdx !== null ? TV_CONTROL_ORDER[tvFocusIdx] : 'play';
        triggerTvAction(activeKey);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    zenMode,
    showScreensaverMenu,
    controlsVisible,
    tvFocusIdx,
    setZenMode,
    wakeControls,
    togglePlay,
    playNext,
    playPrevious,
    triggerTvAction,
  ]);

  useEffect(() => {
    if (!zenMode || !pos) return;
    const clamp = () => {
      const rect = cardRef.current?.getBoundingClientRect();
      const w = rect?.width || 440;
      const h = rect?.height || 64;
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

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    wakeControls();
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

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const rect = cardRef.current?.getBoundingClientRect();
    const w = rect?.width || 440;
    const h = rect?.height || 64;
    const nextX = Math.max(
      10,
      Math.min(
        window.innerWidth - w - 10,
        dragRef.current.origX + (e.clientX - dragRef.current.startClientX)
      )
    );
    const nextY = Math.max(
      10,
      Math.min(
        window.innerHeight - h - 10,
        dragRef.current.origY + (e.clientY - dragRef.current.startClientY)
      )
    );
    setPos({ x: nextX, y: nextY });
  };

  const handleCardPointerUp = () => {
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

  // Backdrop touch tap (toggle controls) & swipe left/right (next/prev song)
  const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-zen-player="true"]')) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const handleBackdropPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    const dt = Date.now() - swipeStartRef.current.time;
    swipeStartRef.current = null;

    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 700) {
      wakeControls();
      if (dx < 0) {
        playNext();
      } else {
        playPrevious();
      }
      return;
    }

    // Single tap toggles/wakes controls cleanly on touch & mouse
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      if (controlsVisible) {
        setControlsVisible(false);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      } else {
        wakeControls();
      }
    }
  };

  if (!zenMode) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const focusRing = (key: TvControlKey) =>
    tvFocusIdx !== null && TV_CONTROL_ORDER[tvFocusIdx] === key
      ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#0c0618] scale-105'
      : '';

  return (
    <div
      onMouseMove={wakeControls}
      onPointerDown={handleBackdropPointerDown}
      onPointerUp={handleBackdropPointerUp}
      onDoubleClick={() => setZenMode(false)}
      className="fixed inset-0 z-[120] pointer-events-auto select-none"
      title="Tippen/Bewegen für Mini-Player · Doppelklick oder ESC für Mediathek"
    >
      {/* Floating Fullscreen Stage Mini-Player (TV, Touch & Desktop friendly) */}
      <div
        ref={cardRef}
        data-zen-player="true"
        onPointerDown={handleCardPointerDown}
        onPointerMove={handleCardPointerMove}
        onPointerUp={handleCardPointerUp}
        onPointerCancel={handleCardPointerUp}
        onDoubleClick={(e) => e.stopPropagation()}
        style={
          pos
            ? {
                position: 'fixed',
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                borderColor: 'var(--cover-primary, rgba(34, 211, 238, 0.4))',
              }
            : {
                position: 'fixed',
                left: '50%',
                bottom: '28px',
                transform: 'translateX(-50%)',
                borderColor: 'var(--cover-primary, rgba(34, 211, 238, 0.4))',
              }
        }
        className={`w-[calc(100vw-24px)] max-w-[520px] rounded-3xl bg-[#0c0618]/80 backdrop-blur-xl border shadow-[0_16px_48px_rgba(0,0,0,0.68)] overflow-hidden font-sans sm:font-mono touch-none transition-all duration-500 ${
          dragging ? 'cursor-grabbing scale-[1.02]' : 'cursor-grab'
        } ${
          controlsVisible
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 px-3.5 py-2.5">
          {/* Spinning Cover */}
          <div className="relative flex items-center justify-center flex-shrink-0">
            <div
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full vinyl-grooves border border-cyan-400/60 flex items-center justify-center ${
                isPlaying ? 'animate-[spin_3.5s_linear_infinite]' : ''
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-pink-500" />
            </div>
            {currentTrack?.cover_path ? (
              <img
                src={currentTrack.cover_path}
                alt={currentTrack.title}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover absolute border border-purple-500/60"
              />
            ) : (
              <Music className="w-4 h-4 text-cyan-300 absolute" />
            )}
          </div>

          {/* Song Info (readable from TV distance) */}
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-bold text-cyan-100 truncate leading-tight">
              {currentTrack ? currentTrack.title : 'MiaMusica'}
            </p>
            <p className="text-[11px] sm:text-xs text-pink-300/90 truncate leading-tight mt-0.5">
              {currentTrack ? currentTrack.artist : 'Vollbild-Bühne'}
            </p>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-1 flex-shrink-0">
            {canRate && (
              <div className="hidden sm:flex items-center gap-0.5 mr-0.5">
                <button
                  type="button"
                  onClick={() => {
                    wakeControls();
                    toggleLikeCurrentTrack();
                  }}
                  className={`p-1.5 rounded-full transition ${
                    isLiked ? 'text-cyan-300' : 'text-slate-400 hover:text-cyan-300'
                  }`}
                  title={isLiked ? 'Like entfernen' : 'Song liken'}
                >
                  <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    wakeControls();
                    toggleFavoriteCurrentTrack();
                  }}
                  className={`p-1.5 rounded-full transition ${
                    isFavorited ? 'text-pink-400' : 'text-slate-400 hover:text-pink-400'
                  }`}
                  title={isFavorited ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                >
                  <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                wakeControls();
                playPrevious();
              }}
              disabled={!currentTrack}
              className={`p-2 rounded-full text-slate-200 hover:text-cyan-300 hover:bg-white/10 disabled:opacity-30 transition ${focusRing('prev')}`}
              title="Vorheriger Song"
              aria-label="Vorheriger Song"
            >
              <SkipBack className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                wakeControls();
                togglePlay();
              }}
              disabled={!currentTrack}
              className={`p-2.5 rounded-full bg-gradient-to-r from-pink-600 to-cyan-500 text-white disabled:opacity-30 shadow-md transition ${focusRing('play')}`}
              title={isPlaying ? 'Pause' : 'Play'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              ) : (
                <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                wakeControls();
                playNext();
              }}
              disabled={!currentTrack}
              className={`p-2 rounded-full text-slate-200 hover:text-cyan-300 hover:bg-white/10 disabled:opacity-30 transition ${focusRing('next')}`}
              title="Nächster Song"
              aria-label="Nächster Song"
            >
              <SkipForward className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                wakeControls();
                setShowScreensaverMenu(true);
              }}
              className={`p-2 ml-0.5 rounded-full text-purple-300 hover:bg-purple-500/20 hover:text-cyan-200 transition ${focusRing('menu')}`}
              title="Visual / Themenwelt wechseln"
              aria-label="Visual wechseln"
            >
              <Sparkles className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setZenMode(false)}
              className={`p-2 rounded-full text-cyan-300 hover:bg-cyan-500/20 transition ${focusRing('back')}`}
              title="Zurück zur Mediathek (Visual bleibt aktiv)"
              aria-label="Zurück zur Mediathek"
            >
              <Maximize2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => resetStageVisual()}
              className={`p-2 rounded-full text-rose-300 hover:bg-rose-500/20 transition ${focusRing('reset')}`}
              title="Reset: Standardansicht wiederherstellen (Visual aus)"
              aria-label="Reset auf Standardansicht"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hairline bottom progress bar */}
        <div className="h-[2.5px] w-full bg-slate-800/70">
          <div
            className="h-full bg-gradient-to-r from-pink-500 via-purple-400 to-cyan-400 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
