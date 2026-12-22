'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Disc,
  Disc2,
  Disc3,
  FastForward,
  Flame,
  Heart,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Rewind,
  SkipBack,
  SkipForward,
  Smartphone,
  Speaker,
  Sparkles,
} from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import {
  playCassetteSeekSound,
  playCdSeekSound,
  playMechanicalClick,
  playVinylDropSound,
} from '@/lib/retroDeckSfx';
import RetroBonusDecks, { type BonusDeckMode } from './RetroBonusDecks';

export type DiscoverViewMode =
  | 'atelier'
  | 'coverflow'
  | 'vinyl'
  | 'minidisc'
  | 'cassette'
  | 'cd'
  | BonusDeckMode;

const ALL_DISCOVER_MODES: ReadonlyArray<DiscoverViewMode> = [
  'atelier',
  'coverflow',
  'vinyl',
  'minidisc',
  'cassette',
  'cd',
  'reel',
  'tube',
  'ipod',
  'boombox',
  'carradio',
  'jukebox',
];

function isBonusDeckMode(mode: DiscoverViewMode): mode is BonusDeckMode {
  return (
    mode === 'reel' ||
    mode === 'tube' ||
    mode === 'ipod' ||
    mode === 'boombox' ||
    mode === 'carradio' ||
    mode === 'jukebox'
  );
}

export interface DiscoverFeedItem {
  track: Track;
  badge: string;
}

interface DiscoverStageProps {
  items: DiscoverFeedItem[];
  heading: string;
  subtitle?: string;
  currentTrackId?: number | null;
  isPlaying: boolean;
  favoritesSet: Set<number>;
  refreshing?: boolean;
  isMixSelected?: boolean;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onTogglePlay: () => void;
  onToggleFavorite: (trackId: number) => void;
  onRefresh: () => void;
  onClearMix?: () => void;
  onOpenLibrary?: () => void;
  totalTrackCount?: number;
}

const VIEW_STORAGE_KEY = 'miamusica_discover_view_v2';

function normalizeCoverUrl(coverPath?: string | null, thumb = false): string | null {
  if (!coverPath) return null;
  const base =
    coverPath.startsWith('/api/covers/') || coverPath.startsWith('http')
      ? coverPath
      : `/api/covers/${coverPath}`;
  if (!thumb) return base;
  return `${base}${base.includes('?') ? '&' : '?'}thumb=1`;
}

function formatDeckTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function DiscoverStage({
  items,
  heading,
  subtitle,
  currentTrackId,
  isPlaying,
  favoritesSet,
  refreshing = false,
  isMixSelected = false,
  onPlayTrack,
  onTogglePlay,
  onToggleFavorite,
  onRefresh,
  onClearMix,
  onOpenLibrary,
  totalTrackCount,
}: DiscoverStageProps) {
  const [viewMode, setViewMode] = useState<DiscoverViewMode>('atelier');
  const [showRetroDeckBar, setShowRetroDeckBar] = useState<boolean>(false);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [tapeWindDir, setTapeWindDir] = useState<'ff' | 'rew' | null>(null);
  const [cdLaserSeeking, setCdLaserSeeking] = useState<boolean>(false);
  const swipeStartXRef = useRef<number | null>(null);
  const windTimerRef = useRef<number | null>(null);
  const cdSeekTimerRef = useRef<number | null>(null);
  const lastSyncedTrackIdRef = useRef<number | null>(null);

  const playerCurrentTime = usePlayerStore((s) => s.currentTime);
  const playerDuration = usePlayerStore((s) => s.duration);
  const requestSeek = usePlayerStore((s) => s.requestSeek);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem(VIEW_STORAGE_KEY) as DiscoverViewMode | null;
    if (saved && ALL_DISCOVER_MODES.includes(saved)) {
      setViewMode(saved);
    }
    const onViewSynced = (e: Event) => {
      const next = (e as CustomEvent<string>).detail as DiscoverViewMode;
      if (next && ALL_DISCOVER_MODES.includes(next)) {
        setViewMode(next);
      }
    };
    window.addEventListener('miamusica:discover-view-synced', onViewSynced);
    return () => window.removeEventListener('miamusica:discover-view-synced', onViewSynced);
  }, []);

  useEffect(() => {
    setActiveIdx(0);
  }, [items.length, heading]);

  // Keep the deck & Cover-Flow display synced ONLY when currentTrackId actually changes (e.g. automatic next song),
  // never on parent re-renders that recreate the `items` array reference.
  useEffect(() => {
    if (!currentTrackId || !items.length) return;
    if (lastSyncedTrackIdRef.current === currentTrackId) return;
    lastSyncedTrackIdRef.current = currentTrackId;
    const playingIdx = items.findIndex((item) => item.track.id === currentTrackId);
    if (playingIdx !== -1) {
      setActiveIdx(playingIdx);
    }
  }, [currentTrackId, items]);

  // ESC key exits Fullscreen Deck mode + lock body scroll & match background while fullscreen
  useEffect(() => {
    if (!isFullscreen || typeof window === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.backgroundColor = '#06040b';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.backgroundColor = prevHtmlBg;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    return () => {
      if (windTimerRef.current !== null) window.clearTimeout(windTimerRef.current);
      if (cdSeekTimerRef.current !== null) window.clearTimeout(cdSeekTimerRef.current);
    };
  }, []);

  const toggleFullscreen = () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      return;
    }
    setIsFullscreen(true);
    if (typeof document !== 'undefined' && document.documentElement?.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {
        // iOS Safari falls back gracefully to fixed inset-0 overlay
      });
    }
  };

  const triggerTapeWind = (dir: 'ff' | 'rew', durationMs = 460) => {
    playCassetteSeekSound(dir, durationMs);
    setTapeWindDir(dir);
    if (windTimerRef.current !== null) window.clearTimeout(windTimerRef.current);
    windTimerRef.current = window.setTimeout(() => {
      setTapeWindDir(null);
      windTimerRef.current = null;
    }, durationMs);
  };

  const triggerCdSeek = () => {
    playCdSeekSound();
    setCdLaserSeeking(true);
    if (cdSeekTimerRef.current !== null) window.clearTimeout(cdSeekTimerRef.current);
    cdSeekTimerRef.current = window.setTimeout(() => {
      setCdLaserSeeking(false);
      cdSeekTimerRef.current = null;
    }, 360);
  };

  const selectViewMode = (mode: DiscoverViewMode) => {
    setViewMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem(VIEW_STORAGE_KEY, mode);
      fetch('/api/extras/audio-prefs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ discover_view: mode }),
      }).catch(() => {});
    }
  };

  if (!items || items.length === 0) return null;

  const safeIdx = Math.min(activeIdx, items.length - 1);
  const allTracks = items.map((i) => i.track);
  const featured = items[safeIdx];
  const featuredTrack = featured.track;
  const featuredCover = normalizeCoverUrl(featuredTrack.cover_path, false);
  const isFeaturedCurrent = currentTrackId === featuredTrack.id;
  const isFeaturedPlaying = isFeaturedCurrent && isPlaying;
  const isFeaturedFav = favoritesSet.has(featuredTrack.id);
  const liveDuration = isFeaturedCurrent && playerDuration > 0 ? playerDuration : featuredTrack.duration || 0;
  const livePosition = isFeaturedCurrent ? Math.min(liveDuration || playerCurrentTime, playerCurrentTime) : 0;
  const liveProgressPct = liveDuration > 0 ? Math.min(100, Math.max(0, (livePosition / liveDuration) * 100)) : 0;

  const handlePlayItem = (track: Track) => {
    if (viewMode === 'cassette') {
      playMechanicalClick(true);
    } else if (viewMode === 'cd') {
      triggerCdSeek();
    } else if (viewMode === 'vinyl') {
      playVinylDropSound();
    }
    if (currentTrackId === track.id) {
      onTogglePlay();
      return;
    }
    const idx = allTracks.findIndex((t) => t.id === track.id);
    const orderedQueue =
      idx > 0 ? [track, ...allTracks.slice(idx + 1), ...allTracks.slice(0, idx)] : allTracks;
    onPlayTrack(track, orderedQueue);
  };

  const handleCassetteScrub = (deltaSec: number) => {
    const dir: 'ff' | 'rew' = deltaSec >= 0 ? 'ff' : 'rew';
    triggerTapeWind(dir, 460);
    if (!isFeaturedCurrent) {
      handlePlayItem(featuredTrack);
      return;
    }
    const maxDur = liveDuration > 0 ? liveDuration : 240;
    const nextPos = Math.max(0, Math.min(maxDur - 1, livePosition + deltaSec));
    requestSeek(nextPos);
  };

  const stepActive = (delta: number) => {
    const nextIdx = (activeIdx + delta + items.length) % items.length;
    setActiveIdx(nextIdx);
    if (viewMode === 'cassette' || viewMode === 'reel') {
      triggerTapeWind(delta >= 0 ? 'ff' : 'rew', 420);
    } else if (viewMode === 'cd') {
      triggerCdSeek();
    } else if (viewMode === 'vinyl') {
      playVinylDropSound();
    }
    // When playing on any Hi-Fi deck (or in Fullscreen), stepping immediately switches & plays the next/prev song
    const shouldAutoPlayStep =
      isFullscreen || (viewMode !== 'coverflow' && viewMode !== 'atelier' && isPlaying);
    if (shouldAutoPlayStep && items[nextIdx]?.track) {
      const target = items[nextIdx].track;
      lastSyncedTrackIdRef.current = target.id;
      const orderedQueue =
        nextIdx > 0 ? [target, ...allTracks.slice(nextIdx + 1), ...allTracks.slice(0, nextIdx)] : allTracks;
      onPlayTrack(target, orderedQueue);
    }
  };

  const fsShell =
    'min-h-full w-full flex-1 flex flex-col pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] pt-[max(2.75rem,calc(env(safe-area-inset-top)+2rem))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 md:px-12 [@media(orientation:landscape)_and_(max-height:520px)]:pt-[max(0.5rem,env(safe-area-inset-top))] [@media(orientation:landscape)_and_(max-height:520px)]:pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(orientation:landscape)_and_(max-height:520px)]:pl-[max(1rem,env(safe-area-inset-left))] [@media(orientation:landscape)_and_(max-height:520px)]:pr-[max(1rem,env(safe-area-inset-right))]';

  const stageContent = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[999] bg-[#06040b] overflow-y-auto overflow-x-hidden overscroll-contain flex flex-col'
          : 'space-y-3.5'
      }
    >
      {isFullscreen && featuredCover && (
        <div
          className="fixed inset-0 bg-cover bg-center blur-3xl opacity-30 scale-110 pointer-events-none"
          style={{ backgroundImage: `url(${featuredCover})` }}
        />
      )}

      {/* Discreet floating minimize button in Fullscreen mode */}
      {isFullscreen && (
        <button
          type="button"
          onClick={toggleFullscreen}
          className="fixed top-[max(0.5rem,env(safe-area-inset-top))] right-[max(0.65rem,env(safe-area-inset-right))] z-[1000] w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white/90 hover:text-white flex items-center justify-center shadow-lg transition active:scale-95"
          title="Vollbild verkleinern (ESC)"
          aria-label="Vollbild verkleinern"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
      )}

      <div className={isFullscreen ? 'relative z-10 w-full flex-1 flex flex-col' : 'space-y-3.5'}>
      {/* Stage Header + Calm Atelier / Retro-Decks Switcher (hidden in true Fullscreen) */}
      {!isFullscreen && (
      <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold tracking-tight text-[#F5F2EB] truncate">
            {heading}
          </h2>
          {subtitle && (
            <p className="text-xs text-[#A8A196] truncate mt-0.5">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Calm 2-option primary switcher: Editorial Atelier vs. 11 Retro Decks */}
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#171512] border border-white/[0.09] text-xs">
            <button
              type="button"
              onClick={() => {
                selectViewMode('atelier');
                setShowRetroDeckBar(false);
              }}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                viewMode === 'atelier'
                  ? 'bg-[#C9A96E] text-[#14120E]'
                  : 'text-[#A8A196] hover:text-[#F5F2EB]'
              }`}
            >
              Atelier
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'atelier') {
                  setShowRetroDeckBar((v) => !v);
                } else {
                  setShowRetroDeckBar(true);
                }
              }}
              className={`px-2.5 py-1 rounded-md font-medium transition ${
                viewMode !== 'atelier' || showRetroDeckBar
                  ? 'bg-white/10 text-[#F5F2EB]'
                  : 'text-[#A8A196] hover:text-[#F5F2EB]'
              }`}
            >
              Retro-Decks ({ALL_DISCOVER_MODES.length - 1})
            </button>
          </div>

          {viewMode !== 'atelier' && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="px-2.5 py-1.5 rounded-lg bg-[#171512] hover:bg-[#201D19] border border-white/10 text-[#F5F2EB] text-xs font-medium flex items-center gap-1 transition"
              title={isFullscreen ? 'Vollbild beenden (ESC)' : 'Deck im Vollbild starten'}
              aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbild starten'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isFullscreen ? 'Schliessen' : 'Vollbild'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="px-2.5 py-1.5 rounded-lg bg-[#171512] hover:bg-[#201D19] border border-white/10 text-[#A8A196] hover:text-[#F5F2EB] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 transition"
            title="Neue Auswahl kuratieren"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#C9A96E]' : ''}`} strokeWidth={1.5} />
            <span className="hidden sm:inline">Neu entdecken</span>
          </button>

          {isMixSelected && onClearMix ? (
            <button
              type="button"
              onClick={onClearMix}
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[#A8A196] hover:text-[#F5F2EB] text-xs font-medium transition"
            >
              ✕ Mix schliessen
            </button>
          ) : (
            onOpenLibrary && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="text-xs font-medium text-[#C9A96E] hover:text-[#DEC088] transition px-1"
              >
                Mediathek{typeof totalTrackCount === 'number' ? ` (${totalTrackCount})` : ''} →
              </button>
            )
          )}
        </div>
      </div>

      {/* Expandable 11 Retro-Decks Bar (always 1 click away, never cluttering the Atelier default) */}
      {(showRetroDeckBar || viewMode !== 'atelier') && (
          <div
            className="inline-flex items-center flex-wrap gap-0.5 p-1 rounded-xl bg-[#171512] border border-white/[0.08] text-[11px]"
            role="tablist"
            aria-label="Retro-Deck wählen"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'coverflow'}
              onClick={() => selectViewMode('coverflow')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'coverflow'
                  ? 'bg-gradient-to-r from-cyan-600/80 to-purple-600/80 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="3D Cover-Flow / Plattenkiste"
            >
              <Disc3 className="w-3 h-3" />
              <span className="hidden sm:inline">Cover-Flow</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'vinyl'}
              onClick={() => selectViewMode('vinyl')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'vinyl'
                  ? 'bg-gradient-to-r from-pink-600/85 to-amber-500/85 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Langspielplatte / Vinyl-Plattenspieler (33⅓ RPM)"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" strokeOpacity="0.45" />
                <circle cx="12" cy="12" r="2" fill="currentColor" />
              </svg>
              <span className="hidden sm:inline">Vinyl LP</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'minidisc'}
              onClick={() => selectViewMode('minidisc')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'minidisc'
                  ? 'bg-gradient-to-r from-sky-500/85 to-indigo-600/85 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="MiniDisc Hi-MD Deck (90er/2000er)"
            >
              <Disc className="w-3 h-3" />
              <span className="hidden sm:inline">MiniDisc</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'cassette'}
              onClick={() => selectViewMode('cassette')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'cassette'
                  ? 'bg-gradient-to-r from-amber-600/85 to-rose-600/85 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Kassetten-Deck (Walkman / Chrome SA-90)"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <circle cx="8" cy="12" r="2" />
                <circle cx="16" cy="12" r="2" />
                <path d="M8 14h8" />
              </svg>
              <span className="hidden sm:inline">Kassette</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'cd'}
              onClick={() => selectViewMode('cd')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'cd'
                  ? 'bg-gradient-to-r from-emerald-500/85 to-cyan-500/85 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="CD-Player (Discman / Hi-Fi CD-Deck)"
            >
              <Disc2 className="w-3 h-3" />
              <span className="hidden sm:inline">CD-Player</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'reel'}
              onClick={() => selectViewMode('reel')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'reel'
                  ? 'bg-gradient-to-r from-slate-500 to-amber-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Tonbandgerät (Revox B77 Reel-to-Reel)"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="7.5" cy="9.5" r="4.5" />
                <circle cx="16.5" cy="9.5" r="4.5" />
                <rect x="3" y="16" width="18" height="4" rx="1" />
              </svg>
              <span className="hidden sm:inline">Tonband</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'tube'}
              onClick={() => selectViewMode('tube')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'tube'
                  ? 'bg-gradient-to-r from-orange-500 to-sky-500 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Röhrenverstärker (Tube Amp · McIntosh)"
            >
              <Flame className="w-3 h-3" />
              <span className="hidden sm:inline">Röhren</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'ipod'}
              onClick={() => selectViewMode('ipod')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'ipod'
                  ? 'bg-gradient-to-r from-slate-300 to-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="iPod Classic mit Click-Wheel"
            >
              <Smartphone className="w-3 h-3" />
              <span className="hidden sm:inline">iPod</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'boombox'}
              onClick={() => selectViewMode('boombox')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'boombox'
                  ? 'bg-gradient-to-r from-pink-600 to-amber-500 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="80er Boombox / Ghettoblaster"
            >
              <Speaker className="w-3 h-3" />
              <span className="hidden sm:inline">Boombox</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'carradio'}
              onClick={() => selectViewMode('carradio')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'carradio'
                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Retro-Autoradio (Night Drive)"
            >
              <Radio className="w-3 h-3" />
              <span className="hidden sm:inline">Autoradio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'jukebox'}
              onClick={() => selectViewMode('jukebox')}
              className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                viewMode === 'jukebox'
                  ? 'bg-gradient-to-r from-rose-600 to-amber-500 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Wurlitzer Jukebox-Titelstreifen"
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden sm:inline">Jukebox</span>
            </button>
          </div>
      )}
      </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 0: EDITORIAL HI-FI ATELIER (FLAGSHIP DEFAULT)                    */}
      {/* ===================================================================== */}
      {viewMode === 'atelier' && (() => {
        const specItems = [
          featuredTrack.file_format ? featuredTrack.file_format.toUpperCase() : null,
          featuredTrack.bpm ? `${Math.round(featuredTrack.bpm)} BPM` : null,
          featuredTrack.musical_key || null,
          typeof featuredTrack.loudness_lufs === 'number' && isFinite(featuredTrack.loudness_lufs)
            ? `${featuredTrack.loudness_lufs.toFixed(1)} LUFS`
            : null,
          liveDuration > 0 ? formatDeckTime(liveDuration) : null,
        ].filter(Boolean) as string[];

        return (
          <div className="space-y-6 select-none">
            {/* Editorial Hero Spotlight — Warm Rauchschwarz & Brushed Champagner-Messing */}
            <div className="relative overflow-hidden rounded-2xl bg-[#171512] border border-white/[0.08] p-5 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.5)]">
              {/* Ultra-subtle warm cover wash (capped at 12% opacity so artwork breathes) */}
              {featuredCover && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-cover bg-center blur-3xl opacity-[0.12] scale-110 transition-all duration-700"
                  style={{ backgroundImage: `url(${featuredCover})` }}
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#171512]/90 via-[#171512]/75 to-[#0F0E0C]/90"
              />

              <div className="relative z-10 flex flex-col md:flex-row items-center md:items-center gap-7 md:gap-10">
                {/* Left: Sacred Gallery Cover Sleeve + Sliding Black Vinyl Disc with Brass Label */}
                <div className="relative flex-shrink-0 w-52 h-52 sm:w-64 sm:h-64 pr-7 group">
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-[6%] right-0 w-[86%] aspect-square rounded-full vinyl-grooves border border-white/10 shadow-[0_14px_34px_rgba(0,0,0,0.75)] flex items-center justify-center transition-transform duration-500 ease-out ${
                      isFeaturedPlaying
                        ? 'translate-x-2 animate-[spin_9s_linear_infinite]'
                        : '-translate-x-2 group-hover:translate-x-2'
                    }`}
                  >
                    <div className="w-[34%] h-[34%] rounded-full bg-[#C9A96E] border-2 border-[#0F0E0C] flex items-center justify-center shadow-inner">
                      <div className="w-2 h-2 rounded-full bg-[#0F0E0C]" />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePlayItem(featuredTrack)}
                    className="relative z-10 w-full aspect-square rounded-[8px] overflow-hidden bg-[#201D19] border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.65)] block text-left"
                    aria-label={isFeaturedPlaying ? 'Pausieren' : `${featuredTrack.title} abspielen`}
                  >
                    {featuredCover ? (
                      <img
                        src={featuredCover}
                        alt={featuredTrack.title}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full p-5 flex flex-col justify-between bg-[#1D2226]">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#C9A96E]" />
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.14em] text-white/55 truncate">
                            {featuredTrack.artist}
                          </p>
                          <p className="text-lg font-semibold text-[#F5F2EB] line-clamp-2 mt-0.5">
                            {featuredTrack.title}
                          </p>
                        </div>
                      </div>
                    )}
                  </button>
                </div>

                {/* Right: Editorial Typography, Signal Spec & Tactile Controls */}
                <div className="flex-1 min-w-0 text-center md:text-left space-y-4">
                  <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#C9A96E]">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${isFeaturedPlaying ? 'bg-[#C9A96E]' : 'bg-[#C9A96E]/55'}`}
                      aria-hidden="true"
                    />
                    <span>{isFeaturedPlaying ? 'Läuft im Atelier' : 'Kuratiert für dich'}</span>
                    {featured.badge && (
                      <>
                        <span className="text-white/20">·</span>
                        <span className="text-[#A8A196] normal-case font-sans tracking-normal">
                          {featured.badge.replace(/^[^A-Za-zÀ-ÖØ-öø-ÿ0-9]+/, '')}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-2xl sm:text-4xl font-semibold tracking-tight text-[#F5F2EB] leading-tight line-clamp-2">
                      {featuredTrack.title}
                    </h3>
                    <p className="text-sm sm:text-base text-[#A8A196] truncate">
                      {featuredTrack.artist}
                      {featuredTrack.album ? ` — ${featuredTrack.album}` : ''}
                    </p>
                  </div>

                  {specItems.length > 0 && (
                    <div className="inline-flex flex-wrap items-center justify-center md:justify-start gap-2 px-3 py-1 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono tabular-nums text-[11px] tracking-[0.08em] text-[#C9A96E]">
                      {specItems.join(' · ')}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handlePlayItem(featuredTrack)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C9A96E] hover:bg-[#DEC088] text-[#14120E] text-sm font-semibold shadow-[0_8px_24px_rgba(201,169,110,0.25)] transition active:scale-[0.98]"
                    >
                      {isFeaturedPlaying ? (
                        <>
                          <Pause className="w-4 h-4 fill-current" />
                          <span>Pausieren</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                          <span>Abspielen</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(featuredTrack.id)}
                      className={`w-10 h-10 rounded-full border flex items-center justify-center transition ${
                        isFeaturedFav
                          ? 'bg-[#C9A96E]/15 border-[#C9A96E]/50 text-[#C9A96E]'
                          : 'bg-white/[0.04] border-white/10 text-[#A8A196] hover:text-[#F5F2EB] hover:border-white/25'
                      }`}
                      title={isFeaturedFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                      aria-label={isFeaturedFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                    >
                      <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} strokeWidth={1.5} />
                    </button>

                    <div className="inline-flex items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={() => stepActive(-1)}
                        className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[#A8A196] hover:text-[#F5F2EB] flex items-center justify-center transition"
                        aria-label="Vorheriger Vorschlag"
                      >
                        <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepActive(1)}
                        className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[#A8A196] hover:text-[#F5F2EB] flex items-center justify-center transition"
                        aria-label="Nächster Vorschlag"
                      >
                        <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Calm Editorial Vinyl Shelf — Next Curated Picks */}
            {items.length > 1 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {items.slice(0, 6).map((item, idx) => {
                  const cov = normalizeCoverUrl(item.track.cover_path, true);
                  const selected = idx === safeIdx;
                  const playingHere = currentTrackId === item.track.id && isPlaying;
                  return (
                    <button
                      key={`atelier-shelf-${item.track.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        setActiveIdx(idx);
                        if (selected) handlePlayItem(item.track);
                      }}
                      className={`group text-left rounded-xl p-2 transition border ${
                        selected
                          ? 'bg-[#201D19] border-[#C9A96E]/45'
                          : 'bg-[#171512] border-white/[0.06] hover:border-white/[0.16] hover:bg-[#1C1A16]'
                      }`}
                    >
                      <div className="relative aspect-square rounded-[6px] overflow-hidden bg-[#0F0E0C] border border-white/[0.07] mb-2">
                        {cov ? (
                          <img
                            src={cov}
                            alt={item.track.title}
                            width={220}
                            height={220}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#756E64]">
                            <Disc3 className="w-7 h-7" strokeWidth={1.25} />
                          </div>
                        )}
                        {playingHere && (
                          <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#C9A96E] ring-2 ring-[#0F0E0C]" />
                        )}
                      </div>
                      <p className="text-[12px] font-semibold text-[#F5F2EB] truncate leading-snug">
                        {item.track.title}
                      </p>
                      <p className="text-[11px] text-[#A8A196] truncate mt-0.5">
                        {item.track.artist}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* VIEW 1: 3D COVER-FLOW / PLATTENKISTE                                  */}
      {/* ===================================================================== */}
      {viewMode === 'coverflow' && (
        <div
          className={`relative bg-gradient-to-b from-[#130826]/95 via-[#0a0514]/95 to-[#060913]/95 overflow-hidden select-none ${
            isFullscreen
              ? `${fsShell} justify-center`
              : 'rounded-3xl border border-cyan-500/30 p-4 sm:p-6'
          }`}
          onTouchStart={(e) => {
            swipeStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (swipeStartXRef.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
            const dx = endX - swipeStartXRef.current;
            swipeStartXRef.current = null;
            if (Math.abs(dx) > 40) {
              stepActive(dx < 0 ? 1 : -1);
            }
          }}
        >
          {/* Ambient glow */}
          {featuredCover && (
            <div
              className="absolute inset-0 bg-cover bg-center blur-3xl opacity-25 pointer-events-none transition-all duration-500"
              style={{ backgroundImage: `url(${featuredCover})` }}
            />
          )}

          {/* 3D Carousel Stage */}
          <div
            className={`relative flex items-center justify-center ${
              isFullscreen ? 'h-72 sm:h-96' : 'h-56 sm:h-64'
            }`}
            style={{ perspective: '1100px' }}
          >
            <button
              type="button"
              onClick={() => stepActive(-1)}
              aria-label="Vorheriges Cover"
              className="absolute left-1 sm:left-3 z-30 w-9 h-9 rounded-full bg-black/70 hover:bg-pink-600/80 border border-white/20 text-white flex items-center justify-center transition shadow-lg"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div
              className="relative w-full h-full flex items-center justify-center"
              style={{ transformStyle: 'preserve-3d' }}
            >
              {items.map((item, idx) => {
                // Compute shortest circular offset from safeIdx
                let offset = idx - safeIdx;
                if (offset > items.length / 2) offset -= items.length;
                if (offset < -items.length / 2) offset += items.length;
                if (Math.abs(offset) > 2) return null;

                const isCenter = offset === 0;
                const cov = normalizeCoverUrl(item.track.cover_path, !isCenter);
                const translateX = offset * 125;
                const translateZ = isCenter ? 70 : -Math.abs(offset) * 75;
                const rotateY = offset === 0 ? 0 : offset < 0 ? 38 : -38;
                const scale = isCenter ? 1 : Math.abs(offset) === 1 ? 0.82 : 0.68;
                const opacity = isCenter ? 1 : Math.abs(offset) === 1 ? 0.72 : 0.38;

                return (
                  <button
                    key={`${item.track.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (isCenter) {
                        handlePlayItem(item.track);
                      } else {
                        setActiveIdx(idx);
                      }
                    }}
                    style={{
                      transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                      opacity,
                      zIndex: 20 - Math.abs(offset) * 5,
                    }}
                    className={`absolute w-44 h-44 sm:w-52 sm:h-52 rounded-2xl overflow-hidden transition-all duration-500 ease-out border ${
                      isCenter
                        ? 'border-cyan-400/90 shadow-[0_20px_50px_rgba(0,240,255,0.35)]'
                        : 'border-white/15 shadow-xl'
                    }`}
                    aria-label={isCenter ? `${item.track.title} abspielen` : `${item.track.title} auswählen`}
                  >
                    {cov ? (
                      <img src={cov} alt={item.track.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-pink-900/70 via-purple-950 to-cyan-950 flex items-center justify-center">
                        <Music className="w-12 h-12 text-pink-300/80" />
                      </div>
                    )}
                    {isCenter && (
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent flex items-end justify-between p-3">
                        <span className="px-2 py-0.5 rounded-full bg-black/75 border border-pink-400/50 text-[10px] font-bold text-pink-200 truncate max-w-[75%]">
                          {item.badge}
                        </span>
                        <span className="w-9 h-9 rounded-full bg-gradient-to-r from-pink-500 to-cyan-400 text-slate-950 flex items-center justify-center shadow-lg">
                          {isFeaturedPlaying ? (
                            <Pause className="w-4 h-4 fill-current" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => stepActive(1)}
              aria-label="Nächstes Cover"
              className="absolute right-1 sm:right-3 z-30 w-9 h-9 rounded-full bg-black/70 hover:bg-cyan-600/80 border border-white/20 text-white flex items-center justify-center transition shadow-lg"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Center Track Caption & Play CTA */}
          <div className="relative z-10 text-center space-y-2 pt-3">
            <h3 className="text-base sm:text-lg font-black text-white truncate px-4">
              {featuredTrack.title}
            </h3>
            <p className="text-xs text-cyan-300 truncate px-4">
              {featuredTrack.artist}
              {featuredTrack.album ? ` · ${featuredTrack.album}` : ''}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handlePlayItem(featuredTrack)}
                className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-500 text-white text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 shadow-lg"
              >
                {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span>{isFeaturedPlaying ? 'Pause' : 'Abspielen'}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(featuredTrack.id)}
                className={`p-1.5 rounded-xl border transition ${
                  isFeaturedFav
                    ? 'bg-pink-500/25 border-pink-400/70 text-pink-300'
                    : 'bg-white/5 border-white/15 text-slate-300 hover:text-pink-300'
                }`}
                aria-label="Favorit umschalten"
              >
                <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
              </button>
            </div>
            <p className="text-[10px] text-slate-500">
              {safeIdx + 1} / {items.length} · Tippen oder wischen zum Blättern
            </p>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: LANGSPIELPLATTE / VINYL-PLATTENSPIELER (33⅓ RPM Hi-Fi Deck)   */}
      {/* ===================================================================== */}
      {viewMode === 'vinyl' && (
        <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
          <div
            className={`relative overflow-hidden bg-gradient-to-br from-[#21140d] via-[#130b14] to-[#0a0710] ${
              isFullscreen
                ? fsShell
                : 'rounded-3xl border border-amber-400/35 p-4 sm:p-6 shadow-[0_18px_50px_rgba(0,0,0,0.7)]'
            }`}
          >
            {featuredCover && (
              <div
                className="absolute inset-0 bg-cover bg-center blur-3xl opacity-20 pointer-events-none"
                style={{ backgroundImage: `url(${featuredCover})` }}
              />
            )}

            <div className={`relative z-10 flex flex-col md:flex-row items-center gap-4 sm:gap-10 ${isFullscreen ? 'max-w-5xl w-full mx-auto my-auto' : ''}`}>
              {/* Turntable Platter + Spinning 12" LP + Pivoting Tonearm */}
              <div
                className={`relative flex-shrink-0 flex items-center justify-center ${
                  isFullscreen ? 'w-[min(64vw,34dvh,280px)] h-[min(64vw,34dvh,280px)] sm:w-80 sm:h-80 lg:w-96 lg:h-96 [@media(orientation:landscape)_and_(max-height:520px)]:w-[min(36vw,70dvh)] [@media(orientation:landscape)_and_(max-height:520px)]:h-[min(36vw,70dvh)]' : 'w-52 h-52 sm:w-56 sm:h-56'
                }`}
              >
                {/* Brushed Metal Strobe Platter Rim */}
                <button
                  type="button"
                  onClick={() => handlePlayItem(featuredTrack)}
                  aria-label={`Langspielplatte ${featuredTrack.title} abspielen`}
                  className="relative w-full h-full rounded-full p-2 bg-gradient-to-br from-stone-600 via-stone-800 to-stone-950 border-2 border-amber-300/35 shadow-[0_20px_50px_rgba(0,0,0,0.75),inset_0_1px_2px_rgba(255,255,255,0.2)] group hover:scale-[1.01] transition-transform"
                >
                  {/* 12" Black Vinyl LP with Grooves & Rotating Cover Center Label */}
                  <div
                    className={`relative w-full h-full rounded-full vinyl-grooves border border-white/10 shadow-inner flex items-center justify-center overflow-hidden ${
                      isFeaturedPlaying ? 'animate-spin' : ''
                    }`}
                    style={isFeaturedPlaying ? { animationDuration: '5.5s' } : undefined}
                  >
                    {/* Subtle glossy vinyl light reflection */}
                    <div
                      className="absolute inset-0 pointer-events-none opacity-30"
                      style={{
                        background:
                          'conic-gradient(from 25deg, transparent 0deg, rgba(255,255,255,0.45) 28deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.35) 208deg, transparent 240deg)',
                      }}
                    />

                    {/* Center Printed LP Label with Cover Art */}
                    <div className="relative z-10 w-[40%] h-[40%] rounded-full overflow-hidden border-2 border-amber-200/70 shadow-lg bg-slate-900 flex items-center justify-center">
                      {featuredCover ? (
                        <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-pink-700 via-amber-700 to-purple-900 flex items-center justify-center">
                          <Music className="w-6 h-6 text-amber-100" />
                        </div>
                      )}
                      {/* Center Spindle Hole */}
                      <span className="absolute w-3 h-3 rounded-full bg-[#09070c] border border-slate-300/80 shadow-inner" />
                    </div>
                  </div>

                  {/* Hover Play/Pause Overlay */}
                  <div className="absolute inset-2 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center z-10">
                    <span className="w-12 h-12 rounded-full bg-gradient-to-r from-pink-500 to-amber-400 text-slate-950 flex items-center justify-center shadow-xl">
                      {isFeaturedPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                    </span>
                  </div>
                </button>

                {/* Pivoting Metallic Tonearm (drops onto LP when playing, rests on stand when paused) */}
                <div
                  className="absolute -top-1 -right-2 z-20 pointer-events-none origin-[72%_18%] transition-transform duration-700 ease-out"
                  style={{
                    transform: isFeaturedPlaying ? 'rotate(24deg)' : 'rotate(2deg)',
                  }}
                >
                  <div className="relative w-12 h-36 sm:h-40">
                    {/* Gimbal Pivot Base */}
                    <div className="absolute top-1 right-1 w-8 h-8 rounded-full bg-gradient-to-br from-slate-300 via-slate-500 to-slate-800 border border-white/40 shadow-lg flex items-center justify-center">
                      <span className="w-3 h-3 rounded-full bg-amber-300/80 border border-black/60" />
                    </div>
                    {/* S-Shaped Tonearm Rod */}
                    <div className="absolute top-7 right-4 w-1.5 h-24 sm:h-28 rounded-full bg-gradient-to-b from-slate-200 via-slate-400 to-slate-600 shadow-md rotate-[10deg]" />
                    {/* Headshell & Stylus Cartridge */}
                    <div className="absolute bottom-2 left-1.5 w-4 h-7 rounded-sm bg-gradient-to-b from-amber-300 to-amber-600 border border-black/60 shadow-lg rotate-[22deg]" />
                  </div>
                </div>

                {/* Warm Strobe Pitch LED */}
                <span
                  className={`absolute bottom-2 left-2 z-20 px-2 py-0.5 rounded-full text-[8px] font-mono font-bold border ${
                    isFeaturedPlaying
                      ? 'bg-amber-500/25 border-amber-400/70 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.5)]'
                      : 'bg-black/60 border-white/15 text-slate-400'
                  }`}
                >
                  33⅓ RPM
                </span>
              </div>

              {/* Right: Sleeve Info + Analog Controls */}
              <div className="flex-1 w-full min-w-0 space-y-3 text-center md:text-left">
                <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-pink-500/20 border border-pink-400/50 text-pink-200">
                    {featured.badge}
                  </span>
                  <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 border border-amber-400/35 text-amber-200">
                    12&quot; LP · DIRECT DRIVE
                  </span>
                  {featuredTrack.release_year && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/5 border border-white/10 text-slate-300">
                      {featuredTrack.release_year}
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="text-lg sm:text-2xl font-black text-amber-50 leading-tight truncate">
                    {featuredTrack.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-amber-300/85 font-semibold truncate mt-0.5">
                    {featuredTrack.artist}
                    {featuredTrack.album ? ` · ${featuredTrack.album}` : ''}
                  </p>
                </div>

                {/* Interactive LP Groove Progress Bar */}
                {isFeaturedCurrent && liveDuration > 0 && (
                  <div className="space-y-1">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Nadel-Position auf der Platte wählen"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(liveDuration)}
                      aria-valuenow={Math.round(livePosition)}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        playVinylDropSound();
                        requestSeek(ratio * liveDuration);
                      }}
                      className="h-2 rounded-full bg-stone-900 border border-amber-400/30 overflow-hidden cursor-pointer"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-pink-500 to-amber-400 transition-all duration-200"
                        style={{ width: `${liveProgressPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-amber-300/75">
                      <span>{formatDeckTime(livePosition)}</span>
                      <span>{formatDeckTime(liveDuration)}</span>
                    </div>
                  </div>
                )}

                {/* Turntable Hardware Controls */}
                <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => stepActive(-1)}
                    className="px-3 py-2 rounded-xl bg-stone-800/90 hover:bg-stone-700 border border-white/15 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Vorherige Platte"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                    <span>PREV LP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlayItem(featuredTrack)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-amber-500 hover:from-pink-400 hover:to-amber-400 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_20px_rgba(245,158,11,0.3)] transition active:scale-95"
                  >
                    {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isFeaturedPlaying ? 'PAUSE' : 'PLAY LP'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => stepActive(1)}
                    className="px-3 py-2 rounded-xl bg-stone-800/90 hover:bg-stone-700 border border-white/15 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Nächste Platte"
                  >
                    <span>NEXT LP</span>
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(featuredTrack.id)}
                    className={`p-2 rounded-xl border transition ${
                      isFeaturedFav
                        ? 'bg-pink-500/25 border-pink-400/70 text-pink-300'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-pink-300'
                    }`}
                    aria-label="Favorit umschalten"
                  >
                    <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Vinyl Record Crate (Plattenkiste) */}
          {!isFullscreen && items.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {items.map((item, idx) => {
                const tr = item.track;
                const cov = normalizeCoverUrl(tr.cover_path, true);
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={`${tr.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      handlePlayItem(tr);
                    }}
                    className={`snap-start w-32 flex-shrink-0 rounded-xl p-1.5 text-left transition border ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_14px_rgba(245,158,11,0.3)]'
                        : 'bg-stone-900/70 hover:bg-stone-800/80 border-amber-500/20'
                    }`}
                  >
                    <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-900 mb-1.5">
                      {cov ? (
                        <img src={cov} alt={tr.title} loading="lazy" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-amber-950/60">
                          <Disc3 className="w-6 h-6 text-amber-300/70" />
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] font-bold text-amber-50 truncate">{tr.title}</p>
                    <p className="text-[9px] text-amber-300/80 truncate">{tr.artist}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: MINIDISC HI-MD DECK (90s/2000s Sony MZ-R Aesthetic)           */}
      {/* ===================================================================== */}
      {viewMode === 'minidisc' && (
        <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
          <div
            className={`relative overflow-hidden bg-gradient-to-br from-[#0b1222] via-[#0a0c18] to-[#071524] ${
              isFullscreen
                ? fsShell
                : 'rounded-3xl border border-sky-400/35 p-4 sm:p-6 shadow-[0_18px_50px_rgba(0,0,0,0.6)]'
            }`}
          >
            {featuredCover && (
              <div
                className="absolute inset-0 bg-cover bg-center blur-3xl opacity-20 pointer-events-none"
                style={{ backgroundImage: `url(${featuredCover})` }}
              />
            )}

            <div className={`relative z-10 flex flex-col md:flex-row items-center gap-4 sm:gap-10 ${isFullscreen ? 'max-w-5xl w-full mx-auto my-auto' : ''}`}>
              {/* Translucent Polycarbonate MiniDisc Cartridge */}
              <button
                type="button"
                onClick={() => handlePlayItem(featuredTrack)}
                className={`relative flex-shrink-0 rounded-2xl rounded-tr-[28px] bg-gradient-to-br from-sky-400/20 via-indigo-500/15 to-cyan-300/10 border-2 border-sky-300/40 backdrop-blur-md shadow-[0_14px_35px_rgba(14,165,233,0.28),inset_0_1px_1px_rgba(255,255,255,0.35)] p-2.5 flex items-center justify-between gap-2 group hover:scale-[1.02] transition-transform ${
                  isFullscreen ? 'w-[min(64vw,34dvh,256px)] h-[min(60vw,32dvh,240px)] sm:w-80 sm:h-72 [@media(orientation:landscape)_and_(max-height:520px)]:w-[min(38vw,72dvh)] [@media(orientation:landscape)_and_(max-height:520px)]:h-[min(35vw,66dvh)]' : 'w-48 h-44 sm:w-52 sm:h-48'
                }`}
                aria-label={`MiniDisc ${featuredTrack.title} abspielen`}
              >
                {/* Optical MiniDisc platter shimmer visible through smoky shell */}
                <div
                  className={`absolute inset-4 rounded-full border border-cyan-300/25 pointer-events-none ${
                    isFeaturedPlaying ? 'animate-spin' : ''
                  }`}
                  style={{
                    background:
                      'conic-gradient(from 0deg, rgba(56,189,248,0.25), rgba(168,85,247,0.18), rgba(34,211,238,0.35), rgba(236,72,153,0.18), rgba(56,189,248,0.25))',
                    animationDuration: '3.5s',
                  }}
                >
                  <div className="absolute inset-[36%] rounded-full bg-slate-900/90 border border-slate-400/50" />
                </div>

                {/* Left Printed Label with Cover Art */}
                <div className="relative z-10 w-[68%] h-full rounded-xl bg-slate-950/90 border border-white/20 p-1.5 flex flex-col justify-between overflow-hidden shadow-md">
                  <div className="relative flex-1 rounded-lg overflow-hidden bg-slate-900">
                    {featuredCover ? (
                      <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-sky-950 to-indigo-950 flex items-center justify-center">
                        <Disc className="w-8 h-8 text-sky-300/70" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                      <span className="w-10 h-10 rounded-full bg-sky-400 text-slate-950 flex items-center justify-center shadow-lg">
                        {isFeaturedPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1 flex items-center justify-between text-[8px] font-mono font-bold tracking-wider text-sky-300 uppercase">
                    <span>HI-MD · 74</span>
                    <span>ATRAC3+</span>
                  </div>
                </div>

                {/* Right Brushed Metal Sliding Shutter */}
                <div className="relative z-10 w-[26%] h-[86%] rounded-lg bg-gradient-to-b from-slate-300 via-slate-400 to-slate-500 border border-white/60 shadow-inner flex flex-col items-center justify-between py-2 text-slate-800">
                  <span className="text-[7px] font-mono font-black tracking-widest rotate-90 origin-center mt-2">
                    MD
                  </span>
                  <div className="w-3 h-8 rounded-sm bg-slate-800/35 border border-white/30" />
                  <span className="text-[7px] font-mono font-bold">◀</span>
                </div>
              </button>

              {/* Retro Dot-Matrix LCD Screen + Hardware Deck Controls */}
              <div className="flex-1 w-full min-w-0 space-y-3">
                {/* LCD Screen */}
                <div className="rounded-2xl bg-[#07191f] border-2 border-cyan-500/45 shadow-[inset_0_0_24px_rgba(6,182,212,0.18)] p-3.5 sm:p-4 font-mono space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-cyan-400/90 uppercase tracking-widest">
                    <span className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${isFeaturedPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-500/50'}`} />
                      <span>DISC {String(safeIdx + 1).padStart(2, '0')}/{String(items.length).padStart(2, '0')} · {isFeaturedPlaying ? 'PLAY' : 'READY'}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 font-bold truncate max-w-[55%]">
                      {featured.badge}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-base sm:text-xl font-black text-cyan-100 tracking-wide truncate">
                      {featuredTrack.title}
                    </h3>
                    <p className="text-xs text-cyan-300/80 truncate">
                      {featuredTrack.artist}
                      {featuredTrack.album ? ` — ${featuredTrack.album}` : ''}
                    </p>
                  </div>

                  {/* Mini LED Level Meter */}
                  <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-cyan-400/75">
                    <div className="flex items-end gap-0.5 h-3">
                      {[45, 80, 60, 95, 70, 85, 50, 75, 90, 65].map((h, i) => (
                        <span
                          key={i}
                          className={`w-1 rounded-sm transition-all ${
                            isFeaturedPlaying ? 'bg-cyan-400 animate-pulse' : 'bg-cyan-900'
                          }`}
                          style={{
                            height: isFeaturedPlaying ? `${h}%` : '25%',
                            animationDelay: `${i * 75}ms`,
                          }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {featuredTrack.bpm && <span>{Math.round(featuredTrack.bpm)} BPM</span>}
                      {featuredTrack.release_year && <span>{featuredTrack.release_year}</span>}
                      <span>SP STEREO</span>
                    </div>
                  </div>
                </div>

                {/* Brushed Hardware Controls */}
                <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => stepActive(-1)}
                    className="px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/15 text-slate-200 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Vorherige MiniDisc"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                    <span>PREV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlayItem(featuredTrack)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:from-sky-400 hover:to-cyan-300 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_20px_rgba(56,189,248,0.35)] transition active:scale-95"
                  >
                    {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isFeaturedPlaying ? 'PAUSE' : 'PLAY MD'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => stepActive(1)}
                    className="px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/15 text-slate-200 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Nächste MiniDisc"
                  >
                    <span>NEXT DISC</span>
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(featuredTrack.id)}
                    className={`p-2 rounded-xl border transition ${
                      isFeaturedFav
                        ? 'bg-pink-500/25 border-pink-400/70 text-pink-300'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-pink-300'
                    }`}
                    aria-label="Favorit umschalten"
                  >
                    <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* MiniDisc Cartridge Tray */}
          {!isFullscreen && items.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {items.map((item, idx) => {
                const tr = item.track;
                const cov = normalizeCoverUrl(tr.cover_path, true);
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={`${tr.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      handlePlayItem(tr);
                    }}
                    className={`snap-start w-28 sm:w-32 flex-shrink-0 rounded-xl rounded-tr-[18px] p-1.5 text-left transition border ${
                      isSelected
                        ? 'bg-sky-500/20 border-cyan-400 shadow-[0_0_14px_rgba(56,189,248,0.3)]'
                        : 'bg-sky-950/35 hover:bg-sky-900/40 border-sky-400/25'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1.5">
                      <div className="w-full aspect-square rounded-lg overflow-hidden bg-slate-900 relative">
                        {cov ? (
                          <img src={cov} alt={tr.title} loading="lazy" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-sky-950">
                            <Disc className="w-6 h-6 text-sky-400/70" />
                          </div>
                        )}
                      </div>
                      <div className="w-3 self-stretch rounded-sm bg-gradient-to-b from-slate-300 to-slate-500 flex-shrink-0 opacity-85" />
                    </div>
                    <p className="text-[11px] font-bold text-slate-100 truncate">{tr.title}</p>
                    <p className="text-[9px] text-sky-300/80 truncate">{tr.artist}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 5: KASSETTEN-DECK (80s/90s Chrome SA-90 Walkman Aesthetic)       */}
      {/* ===================================================================== */}
      {viewMode === 'cassette' && (
        <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
          <div
            className={`relative overflow-hidden bg-gradient-to-br from-[#1b110c] via-[#120b16] to-[#0b0a14] ${
              isFullscreen
                ? fsShell
                : 'rounded-3xl border border-amber-500/35 p-4 sm:p-6 shadow-[0_18px_50px_rgba(0,0,0,0.65)]'
            }`}
          >
            {featuredCover && (
              <div
                className="absolute inset-0 bg-cover bg-center blur-3xl opacity-20 pointer-events-none"
                style={{ backgroundImage: `url(${featuredCover})` }}
              />
            )}

            <div className={`relative z-10 flex flex-col md:flex-row items-center gap-4 sm:gap-8 lg:gap-10 ${isFullscreen ? 'max-w-5xl w-full mx-auto my-auto' : ''}`}>
              {/* Authentic Audio Cassette Shell */}
              <div
                onClick={() => handlePlayItem(featuredTrack)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePlayItem(featuredTrack);
                  }
                }}
                aria-label={`Kassette ${featuredTrack.title} abspielen`}
                className={`relative w-full aspect-[1.58/1] flex-shrink-0 rounded-2xl bg-gradient-to-b from-[#2a2429] via-[#1c181d] to-[#131015] border-2 border-amber-300/35 shadow-[0_16px_40px_rgba(0,0,0,0.7),inset_0_1px_1px_rgba(255,255,255,0.2)] p-2.5 sm:p-4 flex flex-col justify-between cursor-pointer group hover:scale-[1.01] transition-transform ${
                  isFullscreen ? 'max-w-[min(92vw,420px)] lg:max-w-[520px] [@media(orientation:landscape)_and_(max-height:520px)]:max-w-[min(46vw,360px)]' : 'max-w-[330px]'
                }`}
              >
                {/* 4 Corner Screws */}
                <span className="absolute top-2 left-2 w-2 h-2 rounded-full bg-slate-500/70 border border-black/80" />
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-slate-500/70 border border-black/80" />
                <span className="absolute bottom-2 left-2 w-2 h-2 rounded-full bg-slate-500/70 border border-black/80" />
                <span className="absolute bottom-2 right-2 w-2 h-2 rounded-full bg-slate-500/70 border border-black/80" />

                {/* Top Paper Label Strip with Cover Art + Handwritten-Style Title */}
                <div className="mx-2 rounded-lg bg-gradient-to-r from-[#f8f1e1] via-[#f4e6cc] to-[#f8d7a8] text-slate-900 px-2.5 py-1.5 flex items-center gap-2.5 shadow-inner border border-amber-900/30">
                  <div className="w-9 h-9 rounded overflow-hidden bg-slate-900 flex-shrink-0 border border-amber-900/40">
                    {featuredCover ? (
                      <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-amber-950 text-amber-300">
                        <Music className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 text-[8px] font-mono font-bold uppercase text-amber-900/80 border-b border-amber-900/20 pb-0.5">
                      <span>SIDE A · CHROME SA-90</span>
                      <span>TAPE {String(safeIdx + 1).padStart(2, '0')}</span>
                    </div>
                    <p className="text-xs font-black text-slate-900 truncate leading-tight mt-0.5">
                      {featuredTrack.title}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-700 truncate">
                      {featuredTrack.artist}
                    </p>
                  </div>
                </div>

                {/* Center Transparent Tape Window with Dual Spinning Reels */}
                <div className="mx-6 my-1 rounded-xl bg-[#09070a]/95 border border-amber-200/25 px-4 py-2.5 flex items-center justify-between relative overflow-hidden shadow-inner">
                  {/* Visible brown magnetic tape bridge */}
                  <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-6 bg-gradient-to-r from-amber-950/90 via-[#3b2114]/90 to-amber-950/90 border-y border-amber-700/30 pointer-events-none" />

                  {/* Left Reel */}
                  <div
                    className={`relative z-10 w-11 h-11 rounded-full bg-slate-100 border-4 border-amber-900/80 flex items-center justify-center shadow ${
                      tapeWindDir || isFeaturedPlaying ? 'animate-spin' : ''
                    }`}
                    style={
                      tapeWindDir
                        ? {
                            animationDuration: '0.22s',
                            animationDirection: tapeWindDir === 'rew' ? 'reverse' : 'normal',
                          }
                        : isFeaturedPlaying
                          ? { animationDuration: '2.4s' }
                          : undefined
                    }
                  >
                    <div className="w-5 h-5 rounded-full bg-[#120d14] border-2 border-dashed border-slate-300" />
                  </div>

                  {/* Tape Window Scale */}
                  <div className="relative z-10 flex flex-col items-center text-[8px] font-mono text-amber-200/70 tracking-widest">
                    <span>{isFeaturedCurrent ? `${formatDeckTime(livePosition)} / ${formatDeckTime(liveDuration)}` : '100 · 50 · 0'}</span>
                    <span className={`mt-1 px-1.5 py-0.5 rounded font-bold text-[8px] ${
                      tapeWindDir
                        ? 'bg-rose-500/35 text-rose-100 animate-pulse'
                        : 'bg-amber-500/20 text-amber-200'
                    }`}>
                      {tapeWindDir === 'ff'
                        ? '⏩ FF >>'
                        : tapeWindDir === 'rew'
                          ? '⏪ << REW'
                          : isFeaturedPlaying
                            ? '▶ REC/PLAY'
                            : '❚❚ PAUSE'}
                    </span>
                  </div>

                  {/* Right Reel */}
                  <div
                    className={`relative z-10 w-11 h-11 rounded-full bg-slate-100 border-4 border-amber-900/80 flex items-center justify-center shadow ${
                      tapeWindDir || isFeaturedPlaying ? 'animate-spin' : ''
                    }`}
                    style={
                      tapeWindDir
                        ? {
                            animationDuration: '0.22s',
                            animationDirection: tapeWindDir === 'rew' ? 'reverse' : 'normal',
                          }
                        : isFeaturedPlaying
                          ? { animationDuration: '2.4s' }
                          : undefined
                    }
                  >
                    <div className="w-5 h-5 rounded-full bg-[#120d14] border-2 border-dashed border-slate-300" />
                  </div>
                </div>

                {/* Bottom Trapezoid Capstan Bridge */}
                <div className="mx-10 h-4 rounded-t-lg bg-gradient-to-b from-slate-700/70 to-slate-900 border-t border-x border-white/15 flex items-center justify-around px-4">
                  <span className="w-1.5 h-1.5 rounded-full bg-black/80" />
                  <span className="w-2.5 h-1.5 rounded-sm bg-black/80" />
                  <span className="w-1.5 h-1.5 rounded-full bg-black/80" />
                </div>
              </div>

              {/* Right: Warm Tape-Deck Console & Mechanical Keys */}
              <div className="flex-1 w-full min-w-0 space-y-3 text-center lg:text-left">
                <div className="flex items-center justify-center lg:justify-start gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 border border-amber-400/50 text-amber-200">
                    {featured.badge}
                  </span>
                  {featuredTrack.mood_label && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 border border-rose-400/35 text-rose-200">
                      {featuredTrack.mood_label}
                    </span>
                  )}
                  {featuredTrack.release_year && (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/5 border border-white/10 text-amber-200/80">
                      {featuredTrack.release_year}
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="text-lg sm:text-2xl font-black text-amber-50 leading-tight truncate">
                    {featuredTrack.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-amber-300/85 font-semibold truncate mt-0.5">
                    {featuredTrack.artist}
                    {featuredTrack.album ? ` · ${featuredTrack.album}` : ''}
                  </p>
                </div>

                {/* Warm Analog VU Bar */}
                <div className="rounded-xl bg-black/60 border border-amber-500/25 px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-mono text-amber-300/70">
                    <span>VU · DOLBY B NR</span>
                    <span>-20  -10  -5  0  +3 dB</span>
                  </div>
                  <div className="grid grid-cols-12 gap-1 h-2">
                    {Array.from({ length: 12 }).map((_, i) => (
                      <span
                        key={i}
                        className={`rounded-sm transition-opacity ${
                          i >= 9 ? 'bg-rose-500' : i >= 6 ? 'bg-amber-400' : 'bg-emerald-400'
                        } ${isFeaturedPlaying ? 'animate-pulse opacity-90' : 'opacity-20'}`}
                        style={{ animationDelay: `${i * 60}ms` }}
                      />
                    ))}
                  </div>
                </div>

                {/* Interactive Tape Counter & Scrub Bar */}
                {isFeaturedCurrent && liveDuration > 0 && (
                  <div className="space-y-1">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Kassette spulen"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(liveDuration)}
                      aria-valuenow={Math.round(livePosition)}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        const target = ratio * liveDuration;
                        triggerTapeWind(target >= livePosition ? 'ff' : 'rew', 400);
                        requestSeek(target);
                      }}
                      className="h-2 rounded-full bg-amber-950/80 border border-amber-500/30 overflow-hidden cursor-pointer"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-200"
                        style={{ width: `${liveProgressPct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-amber-300/75">
                      <span>{formatDeckTime(livePosition)}</span>
                      <span>-{formatDeckTime(Math.max(0, liveDuration - livePosition))}</span>
                    </div>
                  </div>
                )}

                {/* Mechanical Deck Keys */}
                <div className="flex items-center justify-center lg:justify-start gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => stepActive(-1)}
                    className="px-2.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border-b-2 border-stone-950 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
                    aria-label="Vorherige Kassette"
                    title="Vorheriger Titel"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCassetteScrub(-15)}
                    className="px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border-b-2 border-stone-950 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
                    aria-label="15 Sekunden zurückspulen"
                    title="15s zurückspulen (Kassetten-Spulsound)"
                  >
                    <Rewind className="w-3.5 h-3.5" />
                    <span>REW</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlayItem(featuredTrack)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 border-b-2 border-rose-900 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_20px_rgba(245,158,11,0.3)] transition active:translate-y-0.5"
                  >
                    {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isFeaturedPlaying ? 'PAUSE' : 'PLAY TAPE'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCassetteScrub(15)}
                    className="px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border-b-2 border-stone-950 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
                    aria-label="15 Sekunden vorspulen"
                    title="15s vorspulen (Kassetten-Spulsound)"
                  >
                    <span>FF</span>
                    <FastForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepActive(1)}
                    className="px-2.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border-b-2 border-stone-950 text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
                    aria-label="Nächste Kassette"
                    title="Nächster Titel"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(featuredTrack.id)}
                    className={`p-2 rounded-xl border transition ${
                      isFeaturedFav
                        ? 'bg-pink-500/25 border-pink-400/70 text-pink-300'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-pink-300'
                    }`}
                    aria-label="Favorit umschalten"
                  >
                    <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Kassetten-Box Shelf */}
          {!isFullscreen && items.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {items.map((item, idx) => {
                const tr = item.track;
                const cov = normalizeCoverUrl(tr.cover_path, true);
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={`${tr.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      handlePlayItem(tr);
                    }}
                    className={`snap-start w-40 flex-shrink-0 rounded-xl p-2 text-left transition border ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_14px_rgba(245,158,11,0.3)]'
                        : 'bg-stone-900/70 hover:bg-stone-800/80 border-amber-500/20'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-900 flex-shrink-0 border border-amber-400/25">
                        {cov ? (
                          <img src={cov} alt={tr.title} loading="lazy" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-amber-950/60">
                            <Music className="w-4 h-4 text-amber-300" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block text-[8px] font-mono uppercase text-amber-300/80">
                          TAPE {String(idx + 1).padStart(2, '0')} · SA-90
                        </span>
                        <p className="text-[11px] font-bold text-amber-50 truncate">{tr.title}</p>
                        <p className="text-[9px] text-slate-400 truncate">{tr.artist}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 6: CD-PLAYER (90s Discman / Hi-Fi Compact Disc Deck)             */}
      {/* ===================================================================== */}
      {viewMode === 'cd' && (
        <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
          <div
            className={`relative overflow-hidden bg-gradient-to-br from-[#0e1519] via-[#0b1017] to-[#08131a] ${
              isFullscreen
                ? fsShell
                : 'rounded-3xl border border-emerald-400/35 p-4 sm:p-6 shadow-[0_18px_50px_rgba(0,0,0,0.65)]'
            }`}
          >
            {featuredCover && (
              <div
                className="absolute inset-0 bg-cover bg-center blur-3xl opacity-20 pointer-events-none"
                style={{ backgroundImage: `url(${featuredCover})` }}
              />
            )}

            <div className={`relative z-10 flex flex-col md:flex-row items-center gap-4 sm:gap-10 ${isFullscreen ? 'max-w-5xl w-full mx-auto my-auto' : ''}`}>
              {/* Circular Brushed-Aluminum CD Lid Window with Spinning Compact Disc */}
              <button
                type="button"
                onClick={() => handlePlayItem(featuredTrack)}
                aria-label={`CD ${featuredTrack.title} abspielen`}
                className={`relative flex-shrink-0 rounded-full bg-gradient-to-br from-slate-700 via-slate-900 to-slate-950 p-3 border-2 border-slate-400/45 shadow-[0_18px_45px_rgba(16,185,129,0.22),inset_0_2px_6px_rgba(255,255,255,0.22)] group hover:scale-[1.02] transition-transform ${
                  isFullscreen ? 'w-[min(64vw,34dvh,264px)] h-[min(64vw,34dvh,264px)] sm:w-80 sm:h-80 lg:w-96 lg:h-96 [@media(orientation:landscape)_and_(max-height:520px)]:w-[min(36vw,70dvh)] [@media(orientation:landscape)_and_(max-height:520px)]:h-[min(36vw,70dvh)]' : 'w-48 h-48 sm:w-52 sm:h-52'
                }`}
              >
                {/* Optical Laser Pickup Rail underneath Disc */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/80 border border-emerald-400/40 text-[8px] font-mono text-emerald-300">
                  <span className={`w-1.5 h-1.5 rounded-full ${cdLaserSeeking ? 'bg-amber-400 animate-ping' : isFeaturedPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                  <span>{cdLaserSeeking ? 'SEEK' : 'LASER'}</span>
                </div>

                {/* Spinning Compact Disc with Prismatic Silver Sheen + Cover Label */}
                <div
                  className={`relative w-full h-full rounded-full overflow-hidden border border-white/40 shadow-inner ${
                    isFeaturedPlaying || cdLaserSeeking ? 'animate-spin' : ''
                  }`}
                  style={{
                    animationDuration: cdLaserSeeking ? '0.45s' : '2.8s',
                    background:
                      'conic-gradient(from 0deg, #e2e8f0, #67e8f9, #c084fc, #f472b6, #fde68a, #6ee7b7, #e2e8f0)',
                  }}
                >
                  {/* Printed Cover Art Label (inner 78% of disc so metallic CD rim shimmers around edge) */}
                  <div className="absolute inset-[7%] rounded-full overflow-hidden border border-white/40 shadow-md">
                    {featuredCover ? (
                      <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-emerald-900 via-slate-900 to-cyan-950 flex items-center justify-center">
                        <Disc2 className="w-12 h-12 text-emerald-300/80" />
                      </div>
                    )}
                    {/* Subtle prismatic sheen overlay */}
                    <div
                      className="absolute inset-0 opacity-25 mix-blend-screen pointer-events-none"
                      style={{
                        background:
                          'conic-gradient(from 45deg, transparent, rgba(255,255,255,0.75), transparent, rgba(56,189,248,0.6), transparent, rgba(16,185,129,0.6), transparent)',
                      }}
                    />
                  </div>

                  {/* Clear Polycarbonate Clamping Ring + Spindle Hole */}
                  <div className="absolute inset-[34%] rounded-full bg-slate-200/35 backdrop-blur-[2px] border-2 border-white/60 flex items-center justify-center shadow-inner">
                    <div className="w-7 h-7 rounded-full bg-[#090d12] border-2 border-slate-400/70 shadow-inner flex items-center justify-center">
                      <span className="w-2 h-2 rounded-full bg-slate-500/80" />
                    </div>
                  </div>
                </div>

                {/* Hover Play/Pause Overlay */}
                <div className="absolute inset-3 rounded-full bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center z-10">
                  <span className="w-12 h-12 rounded-full bg-emerald-400 text-slate-950 flex items-center justify-center shadow-xl">
                    {isFeaturedPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                  </span>
                </div>
              </button>

              {/* Right: Hi-Fi Digital CD-DA LCD + Transport Controls */}
              <div className="flex-1 w-full min-w-0 space-y-3">
                {/* Backlit Emerald Hi-Fi LCD */}
                <div className="rounded-2xl bg-[#051713] border-2 border-emerald-400/45 shadow-[inset_0_0_26px_rgba(16,185,129,0.18)] p-3.5 sm:p-4 font-mono space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-emerald-400/90 uppercase tracking-widest">
                    <span className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${isFeaturedPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-700'}`} />
                      <span>TRK {String(safeIdx + 1).padStart(2, '0')}/{String(items.length).padStart(2, '0')} · {isFeaturedPlaying ? 'PLAY' : 'STOP'}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-bold truncate max-w-[55%]">
                      {featured.badge}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base sm:text-xl font-black text-emerald-50 tracking-wide truncate">
                        {featuredTrack.title}
                      </h3>
                      <p className="text-xs text-emerald-300/80 truncate">
                        {featuredTrack.artist}
                        {featuredTrack.album ? ` — ${featuredTrack.album}` : ''}
                      </p>
                    </div>
                    <span className="text-lg sm:text-2xl font-black tabular-nums text-emerald-300 flex-shrink-0">
                      {formatDeckTime(livePosition)}
                    </span>
                  </div>

                  {/* Interactive CD Track Progress Bar */}
                  <div className="space-y-1">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="CD-Position wählen"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(liveDuration)}
                      aria-valuenow={Math.round(livePosition)}
                      onClick={(e) => {
                        if (!isFeaturedCurrent || liveDuration <= 0) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        triggerCdSeek();
                        requestSeek(ratio * liveDuration);
                      }}
                      className="h-1.5 rounded-full bg-emerald-950 border border-emerald-500/35 overflow-hidden cursor-pointer"
                    >
                      <div
                        className="h-full bg-gradient-to-r from-emerald-400 to-cyan-300 transition-all duration-200"
                        style={{ width: `${liveProgressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[9px] text-emerald-400/75">
                      <span>CD-DA · 16-BIT / 44.1 kHz · ESP 45s</span>
                      <span>{liveDuration > 0 ? `TOTAL ${formatDeckTime(liveDuration)}` : 'DIGITAL STEREO'}</span>
                    </div>
                  </div>
                </div>

                {/* Brushed CD-Player Transport Buttons */}
                <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => stepActive(-1)}
                    className="px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/15 text-slate-200 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Vorherige CD"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                    <span>PREV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlayItem(featuredTrack)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_20px_rgba(16,185,129,0.35)] transition active:scale-95"
                  >
                    {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isFeaturedPlaying ? 'PAUSE' : 'PLAY CD'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => stepActive(1)}
                    className="px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-white/15 text-slate-200 text-xs font-mono font-bold flex items-center gap-1 transition"
                    aria-label="Nächste CD"
                  >
                    <span>NEXT CD</span>
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(featuredTrack.id)}
                    className={`p-2 rounded-xl border transition ${
                      isFeaturedFav
                        ? 'bg-pink-500/25 border-pink-400/70 text-pink-300'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-pink-300'
                    }`}
                    aria-label="Favorit umschalten"
                  >
                    <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* CD Jewel-Case Shelf */}
          {!isFullscreen && items.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {items.map((item, idx) => {
                const tr = item.track;
                const cov = normalizeCoverUrl(tr.cover_path, true);
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={`${tr.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      handlePlayItem(tr);
                    }}
                    className={`snap-start w-32 flex-shrink-0 rounded-xl p-1.5 text-left transition border ${
                      isSelected
                        ? 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.3)]'
                        : 'bg-slate-900/70 hover:bg-slate-800/80 border-emerald-500/20'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1.5">
                      {/* Jewel-case spine */}
                      <div className="w-2 self-stretch rounded-sm bg-slate-700/90 border-r border-white/20 flex-shrink-0" />
                      <div className="w-full aspect-square rounded-md overflow-hidden bg-slate-900 relative">
                        {cov ? (
                          <img src={cov} alt={tr.title} loading="lazy" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-emerald-950">
                            <Disc2 className="w-6 h-6 text-emerald-400/70" />
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] font-bold text-slate-100 truncate">{tr.title}</p>
                    <p className="text-[9px] text-emerald-300/80 truncate">{tr.artist}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {isBonusDeckMode(viewMode) && (
        <RetroBonusDecks
          mode={viewMode}
          items={items}
          safeIdx={safeIdx}
          featured={featured}
          featuredTrack={featuredTrack}
          featuredCover={featuredCover}
          isFeaturedCurrent={isFeaturedCurrent}
          isFeaturedPlaying={isFeaturedPlaying}
          isFeaturedFav={isFeaturedFav}
          isFullscreen={isFullscreen}
          livePosition={livePosition}
          liveDuration={liveDuration}
          liveProgressPct={liveProgressPct}
          tapeWindDir={tapeWindDir}
          normalizeCoverUrl={normalizeCoverUrl}
          formatDeckTime={formatDeckTime}
          onPlayItem={handlePlayItem}
          onStepActive={stepActive}
          onSelectIndex={(idx, autoPlay) => {
            setActiveIdx(idx);
            if (autoPlay && items[idx]?.track) {
              handlePlayItem(items[idx].track);
            }
          }}
          onScrub={handleCassetteScrub}
          onSeekTo={requestSeek}
          onToggleFavorite={onToggleFavorite}
        />
      )}
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(stageContent, document.body);
  }
  return stageContent;
}
