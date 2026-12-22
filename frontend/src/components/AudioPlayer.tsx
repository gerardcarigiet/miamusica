'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import axios from 'axios';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Shuffle, Repeat, Repeat1, Infinity as InfinityIcon, Mic, Sparkles, Bookmark, Tv, Bot, Sliders, Users, Disc3, ListMusic, ListPlus, Compass, Wand2, Moon, Radio, Wifi, Minimize2, X, MoreHorizontal, ChevronDown, ChevronUp, Airplay, Heart, ThumbsUp } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import { useAudioEngine } from '@/hooks/useAudioEngine';
import AudioVisualizer from './AudioVisualizer';
import LyricsModal from './LyricsModal';
import TrackIdentifyModal from './TrackIdentifyModal';
import { RadioBookmarkModal } from './RadioBookmarkModal';
import dynamic from 'next/dynamic';
const Visualizer3DModal = dynamic(() => import('./Visualizer3DModal'), { ssr: false });
import DjSettingsModal from './DjSettingsModal';
import PlayerExtrasModal from './PlayerExtrasModal';
import EqualizerModal from './EqualizerModal';
import QueueDrawer from './QueueDrawer';
import MoodRadarModal from './MoodRadarModal';
import ListenTogetherModal from './ListenTogetherModal';
import NowPlayingShowcaseModal from '@/components/NowPlayingShowcaseModal';
import AddToPlaylistModal from '@/components/AddToPlaylistModal';

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function isMissingMetadata(track: { title: string; artist: string }): boolean {
  if (!track) return false;
  const t = (track.title || '').toLowerCase().trim();
  const a = (track.artist || '').toLowerCase().trim();

  if (a === 'unknown artist' || a === '' || a === 'unbekannter künstler') return true;
  if (t === 'unknown title' || t === '' || t === 'unbekannter titel') return true;

  if (/^[0-9a-f]{20,}/.test(t)) return true;
  if (/^(\d+\s+)?(titel|track|neue aufnahme)\b/i.test(t)) return true;

  return false;
}

export default function AudioPlayer() {
  const pathname = usePathname();
  const zenMode = useNavStore((state) => state.zenMode);
  const flightMode = useNavStore((state) => state.flightMode);
  const showJukebox = useNavStore((state) => state.showJukebox);
  const showDriveMode = useNavStore((state) => state.showDriveMode);
  const showTvKiosk = useNavStore((state) => state.showTvKiosk);
  const deckPlayerVisible = useNavStore((state) => state.deckPlayerVisible);
  const navShowVisualizer3D = useNavStore((state) => state.showVisualizer3D);
  const setNavShowVisualizer3D = useNavStore((state) => state.setShowVisualizer3D);
  const [deckBarOverride, setDeckBarOverride] = useState(false);

  // Reset temporary bar reveal whenever the user scrolls away from the deck or leaves Discover
  useEffect(() => {
    if (!deckPlayerVisible) {
      setDeckBarOverride(false);
    }
  }, [deckPlayerVisible]);

  // Pure Presentation UI Modal States
  const [showLyrics, setShowLyrics] = useState(false);
  const [showIdentifyModal, setShowIdentifyModal] = useState(false);
  const [showBookmarkModal, setShowBookmarkModal] = useState(false);
  const [showDjModal, setShowDjModal] = useState(false);
  const [showExtrasModal, setShowExtrasModal] = useState(false);
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [showMoodRadar, setShowMoodRadar] = useState(false);
  const [showNowPlaying, setShowNowPlaying] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showSleepInMore, setShowSleepInMore] = useState(false);
  const [showTogetherModal, setShowTogetherModal] = useState(false);
  const [showAddToPlaylist, setShowAddToPlaylist] = useState(false);

  const likedTrackIds = usePlayerStore((state) => state.likedTrackIds);
  const favoriteTrackIds = usePlayerStore((state) => state.favoriteTrackIds);
  const toggleLikeCurrentTrack = usePlayerStore((state) => state.toggleLikeCurrentTrack);
  const toggleFavoriteCurrentTrack = usePlayerStore((state) => state.toggleFavoriteCurrentTrack);
  const touchStartXRef = useRef<number | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const sleepMenuRef = useRef<HTMLDivElement | null>(null);

  // Process Layer: Audio Playback Engine (Dual-Deck A/B Equal-Power Crossfade + Fallback)
  const {
    audioRef,
    setDeckARef,
    setDeckBRef,
    preloadSrc,
    upcomingTrack,
    sleepMode,
    setSleepMode,
    setSleepEndTime,
    sleepRemainingSec,
    cancelSleepTimer,
    togetherSession,
    setTogetherSession,
    handleTrackEnded,
    handleDeckTimeUpdate,
    handleDeckLoadedMetadata,
    handleDeckEnded,
    handleDeckPause,
    handleDeckPlaying,
    handleDeckStalled,
    handleDeckError,
    handleSeek,
    seekTo,
  } = useAudioEngine();

  const {
    currentTrack,
    isPlaying,
    volume,
    currentTime,
    duration,
    isShuffle,
    repeatMode,
    autoplay,
    isDjEnabled,
    showVisualizer3D,
    setShowVisualizer3D,
    showEqualizerModal,
    setShowEqualizerModal,
    eqEnabled,
    dataSaver,
    toggleDataSaver,
    togglePlay,
    playNext,
    playPrevious,
    setVolume,
    setCurrentTime,
    toggleShuffle,
    toggleRepeat,
    toggleAutoplay,
    updateCurrentTrack,
    clearPlayer,
  } = usePlayerStore();

  const prevVolumeRef = useRef<number>(0.8);

  const [canAirPlay, setCanAirPlay] = useState(false);

  useEffect(() => {
    const audio = audioRef.current as any;
    if (!audio || typeof audio.webkitShowPlaybackTargetPicker !== 'function') return;
    setCanAirPlay(true);
    const onAvail = (e: any) => {
      if (e?.availability === 'available') setCanAirPlay(true);
    };
    audio.addEventListener?.('webkitplaybacktargetavailabilitychanged', onAvail);
    return () => {
      audio.removeEventListener?.('webkitplaybacktargetavailabilitychanged', onAvail);
    };
  }, [audioRef]);

  const handleOpenAirPlay = () => {
    const audio = audioRef.current as any;
    if (audio && typeof audio.webkitShowPlaybackTargetPicker === 'function') {
      try {
        audio.webkitShowPlaybackTargetPicker();
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    if (!showMoreMenu && !showSleepMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (showMoreMenu && moreMenuRef.current && target && !moreMenuRef.current.contains(target)) {
        setShowMoreMenu(false);
        setShowSleepInMore(false);
      }
      if (showSleepMenu && sleepMenuRef.current && target && !sleepMenuRef.current.contains(target)) {
        setShowSleepMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMoreMenu(false);
        setShowSleepInMore(false);
        setShowSleepMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [showMoreMenu, showSleepMenu]);

  useEffect(() => {
    const onOpenLyrics = () => {
      if (currentTrack && currentTrack.album !== 'Web Radio' && currentTrack.id < 998000) {
        setShowLyrics(true);
      }
    };
    window.addEventListener('miamusica:open-lyrics', onOpenLyrics);
    return () => window.removeEventListener('miamusica:open-lyrics', onOpenLyrics);
  }, [currentTrack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentTrack || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.code === 'Space') {
        if (tag === 'button' || tag === 'a' || target?.closest('button, a, [role="button"]')) {
          return;
        }
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) {
          handleTrackEnded();
        } else {
          const st = usePlayerStore.getState();
          if (st.duration > 0) {
            seekTo(Math.min(st.duration, st.currentTime + 10));
          }
        }
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) {
          playPrevious();
        } else {
          const st = usePlayerStore.getState();
          seekTo(Math.max(0, st.currentTime - 10));
        }
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        const curVol = usePlayerStore.getState().volume;
        setVolume(Math.min(1, Math.round((curVol + 0.05) * 100) / 100));
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        const curVol = usePlayerStore.getState().volume;
        setVolume(Math.max(0, Math.round((curVol - 0.05) * 100) / 100));
      } else if (e.key === 'l' || e.key === 'L') {
        if (currentTrack && currentTrack.album !== 'Web Radio' && currentTrack.id < 998000) {
          e.preventDefault();
          setShowLyrics((v) => !v);
        }
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const curVol = usePlayerStore.getState().volume;
        if (curVol > 0) {
          prevVolumeRef.current = curVol;
          setVolume(0);
        } else {
          setVolume(prevVolumeRef.current || 0.8);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTrack, togglePlay, handleTrackEnded, playPrevious, seekTo, setVolume]);

  const handleClosePlayer = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    clearPlayer();
  };

  const handleTrackIdentified = async () => {
    if (!currentTrack) return;
    try {
      const res = await axios.get(`/api/tracks/${currentTrack.id}`, { withCredentials: true });
      if (res.data) {
        updateCurrentTrack(res.data);
      }
    } catch (e) {
      console.error('Failed to update current track:', e);
    }
  };

  const isRateableTrack = Boolean(
    currentTrack && !(currentTrack.album === 'Web Radio' || currentTrack.id >= 998000)
  );
  const isCurrentFavorited = Boolean(isRateableTrack && currentTrack && favoriteTrackIds.includes(currentTrack.id));
  const isCurrentLiked = Boolean(
    isRateableTrack && currentTrack && (isCurrentFavorited || likedTrackIds.includes(currentTrack.id))
  );

  // Expose live state for Electron Desktop Mini-Player & listen for its rating commands
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).__miamusicaMiniState = {
      trackId: currentTrack?.id ?? null,
      title: currentTrack?.title || '',
      artist: currentTrack?.artist || '',
      isPlaying,
      isLiked: isCurrentLiked,
      isFavorite: isCurrentFavorited,
      canRate: isRateableTrack,
    };
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, isPlaying, isCurrentLiked, isCurrentFavorited, isRateableTrack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMiniLike = () => {
      toggleLikeCurrentTrack();
    };
    const onMiniFav = () => {
      toggleFavoriteCurrentTrack();
    };
    window.addEventListener('miamusica:mini-toggle-like', onMiniLike);
    window.addEventListener('miamusica:mini-toggle-favorite', onMiniFav);
    return () => {
      window.removeEventListener('miamusica:mini-toggle-like', onMiniLike);
      window.removeEventListener('miamusica:mini-toggle-favorite', onMiniFav);
    };
  }, [toggleLikeCurrentTrack, toggleFavoriteCurrentTrack]);

  if (pathname === '/login' || pathname === '/signup' || pathname === '/invite' || !currentTrack) {
    return null;
  }

  const isRadio = currentTrack.album === 'Web Radio' || currentTrack.id >= 999000;
  const activeMoreCount =
    (eqEnabled ? 1 : 0) +
    (isDjEnabled ? 1 : 0) +
    (dataSaver ? 1 : 0) +
    (autoplay ? 1 : 0) +
    (sleepMode !== 'off' ? 1 : 0) +
    (togetherSession ? 1 : 0);

  const hiddenByFullscreenTool =
    zenMode || flightMode || showJukebox || showDriveMode || showTvKiosk || navShowVisualizer3D;
  const hiddenByDeck = deckPlayerVisible && !deckBarOverride;
  const hideBottomBar = hiddenByFullscreenTool || hiddenByDeck;

  return (
    <>
    {hiddenByDeck && !hiddenByFullscreenTool && (
      <button
        type="button"
        onClick={() => setDeckBarOverride(true)}
        className="fixed bottom-[calc(4.1rem+env(safe-area-inset-bottom))] md:bottom-3 right-3 z-50 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#100a1a]/85 hover:bg-[#19102a] backdrop-blur-xl border border-white/15 hover:border-cyan-400/50 text-[11px] font-mono font-bold text-slate-200 hover:text-cyan-200 shadow-[0_8px_24px_rgba(0,0,0,0.55)] transition"
        title="Studio-Player-Leiste (EQ, Queue, Songtext, Lautstärke) einblenden"
      >
        <ChevronUp className="w-3.5 h-3.5 text-cyan-300" />
        <span>Player-Leiste</span>
      </button>
    )}
    <div
      onTouchStart={(e) => {
        touchStartXRef.current = e.changedTouches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartXRef.current === null) return;
        const deltaX = (e.changedTouches[0]?.clientX ?? touchStartXRef.current) - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(deltaX) > 65) {
          if (deltaX < 0) {
            handleTrackEnded();
          } else {
            playPrevious();
          }
        }
      }}
      className={`fixed bottom-[calc(3.75rem+env(safe-area-inset-bottom))] md:bottom-0 left-2 right-2 md:left-0 md:right-0 rounded-2xl md:rounded-none bg-[#100a1a]/95 md:bg-[#0a0512]/95 md:backdrop-blur-xl border border-white/15 md:border-0 md:border-t text-slate-100 md:p-2.5 z-50 transition-all duration-300 overflow-hidden md:overflow-visible ${
        hideBottomBar ? 'opacity-0 pointer-events-none translate-y-4' : 'opacity-100'
      }`}
      style={{
        boxShadow: '0 8px 30px -6px var(--cover-glow-bg, rgba(255, 0, 127, 0.35))',
      }}
    >
      {deckPlayerVisible && deckBarOverride && !hiddenByFullscreenTool && (
        <button
          type="button"
          onClick={() => setDeckBarOverride(false)}
          className="hidden md:inline-flex items-center gap-1 absolute -top-7 right-3 px-2.5 py-1 rounded-t-xl bg-[#0a0512]/95 border border-b-0 border-white/15 text-[10px] font-mono font-bold text-slate-300 hover:text-cyan-200 transition"
          title="Player-Leiste wieder ausblenden (Deck im Fokus)"
        >
          <ChevronDown className="w-3 h-3 text-cyan-300" />
          <span>Ausblenden</span>
        </button>
      )}
      <audio
        ref={setDeckARef}
        crossOrigin="anonymous"
        preload="auto"
        playsInline
        onTimeUpdate={() => handleDeckTimeUpdate('A')}
        onLoadedMetadata={() => handleDeckLoadedMetadata('A')}
        onEnded={() => handleDeckEnded('A')}
        onPause={() => handleDeckPause('A')}
        onPlaying={() => handleDeckPlaying('A')}
        onStalled={() => handleDeckStalled('A')}
        onError={(e) => {
          console.warn('HTML5 audio Deck A error:', e);
          handleDeckError('A');
        }}
      />
      <audio
        ref={setDeckBRef}
        crossOrigin="anonymous"
        preload="auto"
        playsInline
        onTimeUpdate={() => handleDeckTimeUpdate('B')}
        onLoadedMetadata={() => handleDeckLoadedMetadata('B')}
        onEnded={() => handleDeckEnded('B')}
        onPause={() => handleDeckPause('B')}
        onPlaying={() => handleDeckPlaying('B')}
        onStalled={() => handleDeckStalled('B')}
        onError={(e) => {
          console.warn('HTML5 audio Deck B error:', e);
          handleDeckError('B');
        }}
      />
      {preloadSrc && <audio src={preloadSrc} preload="auto" className="hidden" aria-hidden="true" />}

      {/* "Als Nächstes"-Pill in den letzten ~18 Sekunden vor Song-Ende */}
      {(() => {
        const remainingSec = duration > 0 && isFinite(duration) ? duration - currentTime : Infinity;
        const showUpNextPill = Boolean(
          upcomingTrack &&
            upcomingTrack.id !== currentTrack.id &&
            isPlaying &&
            duration > 20 &&
            remainingSec <= 18 &&
            remainingSec > 0 &&
            !showNowPlaying &&
            !zenMode &&
            !flightMode
        );
        if (!upcomingTrack || upcomingTrack.id === currentTrack.id) return null;
        return (
          <div
            className={`fixed bottom-[calc(8.1rem+env(safe-area-inset-bottom))] md:bottom-[4.85rem] right-3 md:right-6 z-[60] max-w-[calc(100vw-1.5rem)] sm:max-w-xs transition-all duration-500 ease-out ${
              showUpNextPill
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
            aria-hidden={!showUpNextPill}
          >
            <div className="flex items-center gap-2.5 pl-2 pr-2 py-1.5 rounded-2xl bg-[#120b20]/95 backdrop-blur-xl border border-cyan-400/35 shadow-[0_10px_30px_rgba(0,0,0,0.65)]">
              <button
                type="button"
                onClick={handleTrackEnded}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
                title="Jetzt direkt zu diesem Titel springen"
              >
                {upcomingTrack.cover_path ? (
                  <img
                    src={upcomingTrack.cover_path}
                    alt={upcomingTrack.title}
                    className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-pink-500/20 border border-pink-400/30 flex items-center justify-center shrink-0">
                    <Disc3 className="w-4 h-4 text-cyan-300" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-mono uppercase tracking-wider text-cyan-300/90 flex items-center gap-1">
                    <span>Als Nächstes</span>
                    <span className="text-slate-400">· {Math.max(1, Math.ceil(remainingSec))}s</span>
                  </p>
                  <p className="text-xs font-semibold text-white truncate group-hover:text-cyan-200 transition">
                    {upcomingTrack.title}
                  </p>
                  <p className="text-[10px] text-slate-400 truncate">{upcomingTrack.artist}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setShowQueueDrawer(true)}
                className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-cyan-300 transition shrink-0"
                title="Warteschlange öffnen"
                aria-label="Warteschlange öffnen"
              >
                <ListMusic className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Mobile Floating Apple-Music / Spotify Mini-Player Card */}
      <div className="md:hidden font-sans">
        <div className="flex items-center justify-between gap-2.5 px-3 py-2">
          <div
            key={`mobile-track-${currentTrack.id}`}
            onClick={() => setShowNowPlaying(true)}
            className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer active:opacity-80 track-cross-dissolve"
          >
            {currentTrack.cover_path ? (
              <img
                src={currentTrack.cover_path}
                alt={currentTrack.title}
                className="w-10 h-10 rounded-xl object-cover flex-shrink-0 border border-white/10 shadow-sm"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0 border border-white/10">
                <Disc3 className="w-5 h-5 text-cyan-300" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[13px] text-slate-100 truncate leading-tight">
                {currentTrack.title}
              </p>
              <p className="text-[11px] text-slate-400 truncate leading-tight mt-0.5">
                {currentTrack.artist}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 flex-shrink-0">
            {isRateableTrack && (
              <>
                <button
                  type="button"
                  onClick={() => toggleLikeCurrentTrack()}
                  className={`p-2 min-w-[38px] min-h-[38px] flex items-center justify-center active:scale-90 transition ${
                    isCurrentLiked ? 'text-cyan-300' : 'text-slate-400 hover:text-cyan-300'
                  }`}
                  title={isCurrentLiked ? 'Like entfernen' : 'Song liken'}
                  aria-label={isCurrentLiked ? 'Like entfernen' : 'Song liken'}
                >
                  <ThumbsUp className={`w-4 h-4 ${isCurrentLiked ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavoriteCurrentTrack()}
                  className={`p-2 min-w-[38px] min-h-[38px] flex items-center justify-center active:scale-90 transition ${
                    isCurrentFavorited ? 'text-pink-400' : 'text-slate-400 hover:text-pink-400'
                  }`}
                  title={isCurrentFavorited ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                  aria-label={isCurrentFavorited ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                >
                  <Heart className={`w-4 h-4 ${isCurrentFavorited ? 'fill-current' : ''}`} />
                </button>
              </>
            )}
            <button
              onClick={togglePlay}
              className="p-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-white active:scale-90 transition"
              aria-label={isPlaying ? 'Pausieren' : 'Abspielen'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>
            {!(currentTrack.album === 'Web Radio' || currentTrack.id >= 999000) && (
              <button
                onClick={handleTrackEnded}
                className="p-2 min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-300 active:text-white active:scale-90 transition"
                aria-label="Nächster Titel"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
            )}
            <button
              onClick={handleClosePlayer}
              className="ml-1 pl-2 border-l border-white/10 p-2 min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-rose-400 active:scale-90 transition"
              title="Stoppen & Player schliessen"
              aria-label="Stoppen & Player schliessen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {/* Subtle bottom hairline progress bar */}
        <div className="h-[2px] w-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-pink-500 to-cyan-400 transition-all duration-300"
            style={{ width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
          />
        </div>
      </div>

      {/* Desktop & Tablet Full Studio Player Bar */}
      <div className="hidden md:flex max-w-7xl mx-auto flex-row items-center justify-between gap-2 px-1">
        {/* Track Info with Spinning Vinyl Disc */}
        <div className="flex items-center gap-2 sm:gap-2.5 w-full md:w-1/4 min-w-0 overflow-hidden">
          <div
            onClick={() => setShowVisualizer3D(true)}
            className="relative flex items-center flex-shrink-0 cursor-pointer group"
            title="Klick für 3D Cyberpunk Visualizer"
          >
            <div
              className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full vinyl-grooves border border-cyan-400/60 flex items-center justify-center shadow-[0_0_12px_rgba(0,240,255,0.6)] group-hover:scale-105 transition-transform ${
                isPlaying ? 'animate-[spin_3s_linear_infinite]' : ''
              }`}
            >
              <div className="w-3.5 h-3.5 rounded-full bg-pink-500 border border-zinc-950 flex items-center justify-center shadow-[0_0_8px_#ff007f]">
                <div className="w-1 h-1 rounded-full bg-cyan-300"></div>
              </div>
            </div>

            {currentTrack.cover_path && (
              <img
                key={`desktop-cover-${currentTrack.id}`}
                src={currentTrack.cover_path}
                alt={currentTrack.title}
                className="w-6 h-6 sm:w-7 sm:h-7 rounded-full object-cover shadow-md absolute top-1.5 left-1.5 border border-purple-500/50 group-hover:scale-105 transition-transform track-cross-dissolve"
              />
            )}
          </div>

          <div
            key={`desktop-meta-${currentTrack.id}`}
            onClick={() => setShowVisualizer3D(true)}
            className="truncate min-w-0 flex-1 cursor-pointer hover:opacity-90 transition track-cross-dissolve"
            title="Klick für 3D Cyberpunk Visualizer"
          >
            <p className="font-bold text-xs text-cyan-300 truncate tracking-wide">
              {currentTrack.title}
            </p>
            <p className="text-[10px] font-mono text-pink-400 truncate">{currentTrack.artist}</p>
          </div>
        </div>

        {/* Player Controls & Scrubber */}
        <div className="flex flex-col items-center gap-0.5 w-full md:w-2/4 max-w-md mx-auto min-w-0">
          <div className="flex items-center gap-3">
            <button
              onClick={toggleShuffle}
              className={`p-1.5 transition ${isShuffle ? 'text-cyan-400 font-bold shadow-[0_0_8px_rgba(0,240,255,0.5)]' : 'text-slate-500 hover:text-slate-200'}`}
              title={isShuffle ? 'Zufallswiedergabe deaktivieren' : 'Zufallswiedergabe aktivieren'}
              aria-label={isShuffle ? 'Zufallswiedergabe deaktivieren' : 'Zufallswiedergabe aktivieren'}
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={playPrevious}
              data-player-action="prev"
              className="p-1.5 text-slate-300 hover:text-cyan-400 transition"
              title="Vorheriger Titel"
              aria-label="Vorheriger Titel"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              onClick={togglePlay}
              data-player-action="toggle"
              className="p-2.5 bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 hover:from-pink-500 hover:to-cyan-400 rounded-full text-slate-950 transition shadow-[0_0_15px_rgba(255,0,127,0.5)] font-bold"
              title={isPlaying ? 'Pausieren' : 'Abspielen'}
              aria-label={isPlaying ? 'Pausieren' : 'Abspielen'}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current text-white" /> : <Play className="w-4 h-4 fill-current text-white" />}
            </button>

            <button
              onClick={handleTrackEnded}
              data-player-action="next"
              className="p-1.5 text-slate-300 hover:text-cyan-400 transition"
              title="Nächster Titel"
              aria-label="Nächster Titel"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              onClick={toggleRepeat}
              className={`p-1.5 transition ${repeatMode !== 'off' ? 'text-cyan-400 font-bold shadow-[0_0_8px_rgba(0,240,255,0.5)]' : 'text-slate-500 hover:text-slate-200'}`}
              title={repeatMode === 'off' ? 'Wiederholen: Aus' : repeatMode === 'all' ? 'Wiederholen: Alle' : 'Wiederholen: Titel'}
              aria-label={repeatMode === 'off' ? 'Wiederholen: Aus' : repeatMode === 'all' ? 'Wiederholen: Alle' : 'Wiederholen: Titel'}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center gap-2 w-full text-[10px] font-mono text-slate-400">
            <span className="shrink-0">{formatTime(currentTime)}</span>
            {(() => {
              let bars: number[] | null = null;
              if (currentTrack.waveform_json) {
                try {
                  const parsed = JSON.parse(currentTrack.waveform_json);
                  if (Array.isArray(parsed) && parsed.length > 10) bars = parsed;
                } catch {
                  bars = null;
                }
              }
              if (bars) {
                const progressRatio = duration > 0 ? currentTime / duration : 0;
                return (
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      seekTo(ratio * (duration || 0));
                    }}
                    className="flex items-end gap-[1.5px] h-5 w-full cursor-pointer min-w-0 group"
                    title="In die Wellenform klicken zum Springen"
                  >
                    {bars.map((val, idx) => {
                      const played = idx / bars!.length <= progressRatio;
                      return (
                        <span
                          key={idx}
                          className={`flex-1 rounded-full transition-colors ${
                            played
                              ? 'bg-gradient-to-t from-pink-500 to-cyan-300'
                              : 'bg-slate-700/80 group-hover:bg-slate-500/80'
                          }`}
                          style={{ height: `${Math.max(18, Math.min(100, val))}%` }}
                        />
                      );
                    })}
                  </div>
                );
              }
              return (
                <input
                  type="range"
                  min="0"
                  max={duration || 100}
                  value={currentTime}
                  onChange={handleSeek}
                  className="w-full accent-cyan-400 h-1 bg-slate-800 rounded-lg cursor-pointer min-w-0"
                />
              );
            })()}
            <span className="shrink-0">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Volume & Clean Everyday Controls + More Popover */}
        <div className="flex items-center justify-end gap-1 sm:gap-1.5 w-full md:w-1/4 min-w-0 shrink-0">
          {/* Contextual: Radio Merkzettel only when Web Radio is playing */}
          {isRadio && (
            <button
              onClick={() => setShowBookmarkModal(true)}
              className="p-1 px-2 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white rounded-xl transition flex items-center gap-1 text-[10px] font-mono shadow-[0_0_10px_rgba(255,0,127,0.4)] shrink-0 font-bold"
              title="Merkzettel & Song-Historie öffnen"
            >
              <Bookmark className="w-3.5 h-3.5 text-cyan-300 fill-current shrink-0" />
              <span className="hidden xl:inline">Merkzettel</span>
            </button>
          )}

          {/* Contextual: Shazam Identify when metadata is missing */}
          {isMissingMetadata(currentTrack) && (
            <button
              onClick={() => setShowIdentifyModal(true)}
              className="p-1.5 rounded-xl bg-pink-500/25 border border-pink-400 text-cyan-300 animate-pulse shrink-0"
              title="Metadaten per Shazam erkennen"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Contextual: Active Sleep Timer status pill */}
          {sleepMode !== 'off' && (
            <div ref={sleepMenuRef} className="relative shrink-0">
              <button
                onClick={() => setShowSleepMenu((v) => !v)}
                className="p-1.5 rounded-xl border transition flex items-center gap-1 bg-indigo-500/25 border-indigo-400/70 text-indigo-200 shadow-[0_0_10px_rgba(129,140,248,0.35)]"
                title="Aktiver Schlaf-Timer (klicken zum Anpassen oder Ausschalten)"
              >
                <Moon className="w-3.5 h-3.5" />
                {sleepMode === 'minutes' && sleepRemainingSec > 0 && (
                  <span className="text-[9px] font-mono font-bold">
                    {Math.floor(sleepRemainingSec / 60)}:{String(sleepRemainingSec % 60).padStart(2, '0')}
                  </span>
                )}
                {sleepMode === 'track' && <span className="text-[9px] font-mono font-bold">1×</span>}
                {sleepMode === 'album' && <span className="text-[9px] font-mono font-bold">LP</span>}
              </button>

              {showSleepMenu && (
                <div className="absolute bottom-11 right-0 w-48 bg-[#0e071b]/95 border border-indigo-500/40 rounded-2xl p-2 shadow-2xl backdrop-blur-xl z-50 space-y-1 text-xs font-mono">
                  <p className="px-2 py-1 text-[10px] uppercase tracking-wider text-indigo-300 font-bold">
                    🌙 Schlaf-Timer (Fade-out)
                  </p>
                  {[15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        setSleepMode('minutes');
                        setSleepEndTime(Date.now() + mins * 60 * 1000);
                        setShowSleepMenu(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-indigo-500/20 text-slate-200 transition"
                    >
                      {mins} Minuten
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSleepMode('track');
                      setSleepEndTime(null);
                      setShowSleepMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-indigo-500/20 text-slate-200 transition"
                  >
                    Nach diesem Titel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSleepMode('album');
                      setSleepEndTime(null);
                      setShowSleepMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-indigo-500/20 text-slate-200 transition"
                  >
                    Nach diesem Album
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      cancelSleepTimer();
                      setShowSleepMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-rose-500/20 text-rose-300 font-bold transition border-t border-slate-800 mt-1 pt-1.5"
                  >
                    Timer ausschalten
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Contextual: Active Listen Together status pill */}
          {togetherSession && (
            <button
              onClick={() => setShowTogetherModal(true)}
              className="p-1.5 rounded-xl border transition shrink-0 relative bg-emerald-500/25 border-emerald-400/70 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.4)]"
              title="Listen Together aktiv (klicken zum Öffnen)"
            >
              <Radio className="w-3.5 h-3.5" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            </button>
          )}

          {/* Permanent 1-Click: In Playlist speichern */}
          {!isRadio && (
            <button
              onClick={() => setShowAddToPlaylist(true)}
              className="p-1.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-emerald-400/60 text-slate-300 hover:text-emerald-300 transition shrink-0"
              title="In Playlist speichern"
              aria-label="In Playlist speichern"
            >
              <ListPlus className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Permanent 1-Click: Warteschlange */}
          <button
            onClick={() => setShowQueueDrawer(true)}
            className="p-1.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-cyan-400/60 text-slate-300 hover:text-cyan-300 transition shrink-0"
            title="Warteschlange (Drag & Drop)"
            aria-label="Warteschlange"
          >
            <ListMusic className="w-3.5 h-3.5" />
          </button>

          {/* Permanent 1-Click: Wurlitzer Jukebox */}
          <button
            onClick={() => useNavStore.getState().setShowJukebox(true)}
            className="p-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 hover:border-cyan-400 text-amber-300 transition shrink-0"
            title="Wurlitzer Jukebox-Modus (Vollbild)"
            aria-label="Wurlitzer Jukebox"
          >
            <Disc3 className="w-3.5 h-3.5" />
          </button>

          {/* Permanent 1-Click: Compact Desktop "Mehr" Popover */}
          <div ref={moreMenuRef} className="relative shrink-0">
            <button
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowSleepMenu(false);
              }}
              className={`p-1.5 rounded-xl border transition shrink-0 relative ${
                showMoreMenu
                  ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 shadow-[0_0_10px_rgba(0,240,255,0.3)]'
                  : 'bg-slate-900/80 border-slate-800 hover:border-cyan-400/60 text-slate-300 hover:text-cyan-300'
              }`}
              title="Weitere Player-Funktionen"
              aria-label="Weitere Player-Funktionen"
              aria-expanded={showMoreMenu}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              {activeMoreCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(0,240,255,0.9)]" />
              )}
            </button>

            {showMoreMenu && (
              <div className="absolute bottom-12 right-0 w-72 max-h-[75vh] overflow-y-auto bg-[#0e071b]/95 border border-white/15 rounded-2xl p-2 shadow-[0_12px_40px_rgba(0,0,0,0.75)] backdrop-blur-xl z-50 font-mono text-xs custom-scrollbar">
                {/* Group 1: Ansichten & Modi */}
                <p className="px-2.5 pt-1 pb-1 text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Ansichten & Modi
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowLyrics(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Mic className="w-3.5 h-3.5 text-pink-300 shrink-0" />
                      <span className="truncate">Songtext (Karaoke)</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      useNavStore.getState().setShowScreensaverMenu(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Tv className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="truncate">Bildschirmschoner &amp; Visuals</span>
                    </span>
                  </button>
                </div>

                <div className="my-1.5 border-t border-white/10" />

                {/* Group 2: Klang & DJ */}
                <p className="px-2.5 pt-1 pb-1 text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Klang & DJ
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowEqualizerModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Sliders className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="truncate">Equalizer & ReplayGain</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${eqEnabled ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-slate-500'}`}>
                      {eqEnabled ? 'AN' : 'Aus'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowDjModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Bot className="w-3.5 h-3.5 text-pink-300 shrink-0" />
                      <span className="truncate">DJFantastix & Crossfade</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${isDjEnabled ? 'bg-pink-500/20 text-pink-300 font-bold' : 'text-slate-500'}`}>
                      {isDjEnabled ? 'AN' : 'Aus'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleAutoplay}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <InfinityIcon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="truncate">Smart Autoplay</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${autoplay ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-slate-500'}`}>
                      {autoplay ? 'AN' : 'Aus'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowMoodRadar(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Compass className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="truncate">Stimmungs-Radar & DNA</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleDataSaver}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <span className="truncate">Daten-Sparmodus</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${dataSaver ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'text-slate-500'}`}>
                      {dataSaver ? '128k' : 'Aus'}
                    </span>
                  </button>
                </div>

                <div className="my-1.5 border-t border-white/10" />

                {/* Group 3: Familie & Extras */}
                <p className="px-2.5 pt-1 pb-1 text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Familie & Extras
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setShowSleepInMore((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Moon className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                      <span className="truncate">Schlaf-Timer (Fade-out)</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${sleepMode !== 'off' ? 'bg-indigo-500/25 text-indigo-200 font-bold' : 'text-slate-500'}`}>
                        {sleepMode === 'minutes' && sleepRemainingSec > 0
                          ? `${Math.floor(sleepRemainingSec / 60)}:${String(sleepRemainingSec % 60).padStart(2, '0')}`
                          : sleepMode === 'track'
                          ? '1×'
                          : sleepMode === 'album'
                          ? 'LP'
                          : 'Aus'}
                      </span>
                      <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${showSleepInMore ? 'rotate-180' : ''}`} />
                    </span>
                  </button>

                  {showSleepInMore && (
                    <div className="mx-2 mb-1 p-1.5 rounded-xl bg-white/5 border border-indigo-500/25 grid grid-cols-2 gap-1">
                      {[15, 30, 45, 60].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => {
                            setSleepMode('minutes');
                            setSleepEndTime(Date.now() + mins * 60 * 1000);
                            setShowSleepInMore(false);
                            setShowMoreMenu(false);
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-indigo-500/25 text-slate-200 text-[11px] transition text-left"
                        >
                          {mins} Min
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setSleepMode('track');
                          setSleepEndTime(null);
                          setShowSleepInMore(false);
                          setShowMoreMenu(false);
                        }}
                        className="px-2 py-1 rounded-lg hover:bg-indigo-500/25 text-slate-200 text-[11px] transition text-left"
                      >
                        Nach Titel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSleepMode('album');
                          setSleepEndTime(null);
                          setShowSleepInMore(false);
                          setShowMoreMenu(false);
                        }}
                        className="px-2 py-1 rounded-lg hover:bg-indigo-500/25 text-slate-200 text-[11px] transition text-left"
                      >
                        Nach Album
                      </button>
                      {sleepMode !== 'off' && (
                        <button
                          type="button"
                          onClick={() => {
                            cancelSleepTimer();
                            setShowSleepInMore(false);
                            setShowMoreMenu(false);
                          }}
                          className="col-span-2 px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-bold text-[11px] transition text-center"
                        >
                          Timer ausschalten
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowTogetherModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Radio className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <span className="truncate">Listen Together</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${togetherSession ? 'bg-emerald-500/25 text-emerald-300 font-bold' : 'text-slate-500'}`}>
                      {togetherSession ? 'Live' : 'Aus'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      useNavStore.getState().openHubModal('party');
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Users className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span className="truncate">Familien-Party-Queue</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowBookmarkModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-white/10 text-slate-200 transition text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Bookmark className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                      <span className="truncate">Merkzettel & Song-Historie</span>
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {canAirPlay && (
            <button
              type="button"
              onClick={handleOpenAirPlay}
              className="p-1.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-cyan-400/60 text-slate-300 hover:text-cyan-300 transition shrink-0"
              title="AirPlay 2 Lautsprecher wählen"
              aria-label="AirPlay Lautsprecher wählen"
            >
              <Airplay className="w-4 h-4" />
            </button>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setVolume(volume > 0 ? 0 : 0.8)}
              className="text-slate-400 hover:text-cyan-400 transition p-1 shrink-0"
              title={volume === 0 ? 'Stummschaltung aufheben' : 'Stumm schalten'}
              aria-label={volume === 0 ? 'Stummschaltung aufheben' : 'Stumm schalten'}
            >
              {volume === 0 ? <VolumeX className="w-4 h-4 text-pink-500" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
              aria-label="Lautstärke"
              className="w-12 sm:w-16 lg:w-20 accent-cyan-400 h-1 bg-slate-800 rounded-lg cursor-pointer hidden sm:block shrink-0"
            />
          </div>

          <button
            onClick={handleClosePlayer}
            className="p-1.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-rose-400/60 text-slate-400 hover:text-rose-300 transition shrink-0"
            title="Stoppen & Player schliessen"
            aria-label="Stoppen & Player schliessen"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showExtrasModal && currentTrack && (
        <PlayerExtrasModal
          isOpen={showExtrasModal}
          onClose={() => setShowExtrasModal(false)}
          track={currentTrack}
          isRadio={currentTrack.album === 'Web Radio' || currentTrack.id >= 999000}
          isMissingMetadata={isMissingMetadata(currentTrack)}
          isDjEnabled={isDjEnabled}
          onOpenBookmark={() => setShowBookmarkModal(true)}
          onOpenDj={() => setShowDjModal(true)}
          onOpen3D={() => setShowVisualizer3D(true)}
          onOpenLyrics={() => setShowLyrics(true)}
          onOpenIdentify={() => setShowIdentifyModal(true)}
          onOpenEqualizer={() => setShowEqualizerModal(true)}
          onOpenQueue={() => setShowQueueDrawer(true)}
          onOpenTogether={() => setShowTogetherModal(true)}
        />
      )}

      {showLyrics && currentTrack && (
        <LyricsModal track={currentTrack} onClose={() => setShowLyrics(false)} />
      )}

      {showIdentifyModal && currentTrack && (
        <TrackIdentifyModal
          track={currentTrack}
          isOpen={showIdentifyModal}
          onClose={() => setShowIdentifyModal(false)}
          onAccepted={handleTrackIdentified}
        />
      )}

      {showBookmarkModal && currentTrack && (
        <RadioBookmarkModal
          isOpen={showBookmarkModal}
          onClose={() => setShowBookmarkModal(false)}
          stationName={currentTrack.album || 'Web Radio'}
          initialTitle={currentTrack.title}
          initialArtist={currentTrack.artist}
        />
      )}

      {(showVisualizer3D || navShowVisualizer3D) && !zenMode && (
        <Visualizer3DModal
          isOpen={showVisualizer3D || navShowVisualizer3D}
          onClose={() => {
            setShowVisualizer3D(false);
            setNavShowVisualizer3D(false);
          }}
          audioRef={audioRef}
        />
      )}

      {showDjModal && (
        <DjSettingsModal
          isOpen={showDjModal}
          onClose={() => setShowDjModal(false)}
        />
      )}

      {showEqualizerModal && (
        <EqualizerModal
          isOpen={showEqualizerModal}
          onClose={() => setShowEqualizerModal(false)}
        />
      )}

      {showQueueDrawer && (
        <QueueDrawer
          isOpen={showQueueDrawer}
          onClose={() => setShowQueueDrawer(false)}
        />
      )}

      {showMoodRadar && (
        <MoodRadarModal
          isOpen={showMoodRadar}
          onClose={() => setShowMoodRadar(false)}
        />
      )}

      {showTogetherModal && (
        <ListenTogetherModal
          isOpen={showTogetherModal}
          onClose={() => setShowTogetherModal(false)}
          activeSession={togetherSession}
          onSessionChange={setTogetherSession}
        />
      )}

      <NowPlayingShowcaseModal
        isOpen={showNowPlaying}
        onClose={() => setShowNowPlaying(false)}
        track={currentTrack}
        upcomingTrack={upcomingTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        isShuffle={isShuffle}
        repeatMode={repeatMode}
        onTogglePlay={togglePlay}
        onPrev={playPrevious}
        onNext={handleTrackEnded}
        onSeek={seekTo}
        onToggleShuffle={toggleShuffle}
        onToggleRepeat={toggleRepeat}
        onOpenLyrics={() => setShowLyrics(true)}
        onOpen3D={() => setShowVisualizer3D(true)}
        onOpenJukebox={() => useNavStore.getState().setShowJukebox(true)}
        onOpenQueue={() => setShowQueueDrawer(true)}
        onOpenExtras={() => setShowExtrasModal(true)}
        onAddToPlaylist={() => setShowAddToPlaylist(true)}
      />

      <AddToPlaylistModal
        isOpen={showAddToPlaylist}
        onClose={() => setShowAddToPlaylist(false)}
        track={currentTrack}
      />
    </div>
    </>
  );
}
