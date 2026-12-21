'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Coins,
  Volume2,
  VolumeX,
  Users,
  Sparkles,
  Disc3,
  LayoutGrid,
  Heart,
  Download,
  Check,
  Loader2,
} from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import {
  getOfflineMetadataList,
  saveTrackOffline,
  removeTrackOffline,
} from '@/utils/offlineStorage';

interface PartyItem {
  id: number;
  track_id: number;
  added_by: string;
  track: Track;
}

interface JukeboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: Track[];
}

const STRIP_CODES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'];
const PAGE_SIZE = 8;
const MINI_LP_PAGE_SIZE = 12;

type ChangerPhase = 'rack' | 'fetching' | 'loading' | 'fullscreen';

function playRetroSound(type: 'coin' | 'clack' | 'crackle' | 'motor') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (type === 'coin') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(987.77, now);
      osc1.frequency.setValueAtTime(1318.51, now + 0.08);
      osc2.frequency.setValueAtTime(1975.53, now);
      osc2.frequency.setValueAtTime(2637.02, now + 0.08);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.45);
      osc2.stop(now + 0.45);
    } else if (type === 'clack') {
      const bufferSize = Math.floor(ctx.sampleRate * 0.035);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
    } else if (type === 'motor') {
      // Soft mechanical vinyl changer arm hum
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.linearRampToValueAtTime(135, now + 0.35);
      osc.frequency.linearRampToValueAtTime(85, now + 0.65);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.7);
    } else if (type === 'crackle') {
      const bufferSize = Math.floor(ctx.sampleRate * 0.45);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const pop = Math.random() > 0.992 ? (Math.random() * 2 - 1) * 0.7 : (Math.random() * 2 - 1) * 0.04;
        data[i] = pop * (1 - i / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, now);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}

export default function JukeboxModal({ isOpen, onClose, tracks }: JukeboxModalProps) {
  useEscapeClose(isOpen, onClose);
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlay,
    playNext,
    playPrevious,
    addToQueue,
  } = usePlayerStore();

  const [mounted, setMounted] = useState(false);
  const [viewMode, setViewMode] = useState<'strips' | 'changer'>('strips');
  const [changerPhase, setChangerPhase] = useState<ChangerPhase>('rack');
  const [pendingMiniLp, setPendingMiniLp] = useState<{ track: Track; slot: string } | null>(null);
  const [miniLpPage, setMiniLpPage] = useState(0);

  const [page, setPage] = useState(0);
  const [selectMode, setSelectMode] = useState<'play' | 'party'>('play');
  const [vinylSoundOn, setVinylSoundOn] = useState(true);
  const [credits, setCredits] = useState(5);
  const [coinFlash, setCoinFlash] = useState<string | null>(null);
  const [partyQueue, setPartyQueue] = useState<PartyItem[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [offlineIds, setOfflineIds] = useState<number[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<number[]>([]);
  const [vuLeft, setVuLeft] = useState(20);
  const [vuRight, setVuRight] = useState(24);
  const lastTrackIdRef = useRef<number | null>(null);
  const changerTimersRef = useRef<number[]>([]);

  useEffect(() => {
    setMounted(true);
    return () => {
      changerTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const loadPartyQueue = useCallback(async () => {
    try {
      const res = await axios.get('/api/extras/party-queue', { withCredentials: true });
      setPartyQueue(res.data?.items || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadPartyQueue();
    // Load favorites & offline status
    axios
      .get('/api/favorites', { withCredentials: true })
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        setFavoriteIds(list.map((t: any) => t.id));
      })
      .catch(() => {});
    setOfflineIds(getOfflineMetadataList().map((t) => t.id));

    const pollQueue = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadPartyQueue();
    };
    const onVisibility = () => {
      if (!document.hidden) loadPartyQueue();
    };
    const interval = setInterval(pollQueue, 5000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isOpen, loadPartyQueue]);

  const handleToggleFavorite = async (e: React.MouseEvent, track: Track) => {
    e.stopPropagation();
    try {
      const res = await axios.post(`/api/favorites/${track.id}`, {}, { withCredentials: true });
      if (res.data?.is_favorite) {
        setFavoriteIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
        setCoinFlash(`❤️ „${track.title}“ zu Favoriten hinzugefügt!`);
      } else {
        setFavoriteIds((prev) => prev.filter((id) => id !== track.id));
        setCoinFlash(`„${track.title}“ aus Favoriten entfernt.`);
      }
      setTimeout(() => setCoinFlash(null), 2500);
    } catch {
      // ignore
    }
  };

  const handleToggleOffline = async (e: React.MouseEvent, track: Track) => {
    e.stopPropagation();
    if (downloadingIds.includes(track.id)) return;
    const isOff = offlineIds.includes(track.id);
    if (isOff) {
      await removeTrackOffline(track.id);
      setOfflineIds((prev) => prev.filter((id) => id !== track.id));
      setCoinFlash(`Offline-Kopie von „${track.title}“ entfernt.`);
      setTimeout(() => setCoinFlash(null), 2500);
      return;
    }
    setDownloadingIds((prev) => [...prev, track.id]);
    try {
      const ok = await saveTrackOffline(track);
      if (ok) {
        setOfflineIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
        setCoinFlash(`⬇️ „${track.title}“ offline gespeichert!`);
        setTimeout(() => setCoinFlash(null), 2500);
      }
    } finally {
      setDownloadingIds((prev) => prev.filter((id) => id !== track.id));
    }
  };

  useEffect(() => {
    if (!isOpen || !currentTrack) return;
    if (lastTrackIdRef.current !== null && lastTrackIdRef.current !== currentTrack.id && vinylSoundOn) {
      playRetroSound('crackle');
    }
    lastTrackIdRef.current = currentTrack.id;
  }, [isOpen, currentTrack, vinylSoundOn]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isPlaying) {
      setVuLeft(8);
      setVuRight(8);
      return;
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer !== null || (typeof document !== 'undefined' && document.hidden)) return;
      timer = setInterval(() => {
        const base = 42 + Math.sin(Date.now() / 220) * 18;
        setVuLeft(Math.min(95, Math.max(15, Math.round(base + (Math.random() * 28 - 10)))));
        setVuRight(Math.min(95, Math.max(15, Math.round(base + (Math.random() * 28 - 10)))));
      }, 120);
    };
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [isOpen, isPlaying]);

  if (!isOpen || !mounted) return null;

  const totalPages = Math.max(1, Math.ceil(tracks.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageTracks = tracks.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const totalMiniLpPages = Math.max(1, Math.ceil(tracks.length / MINI_LP_PAGE_SIZE));
  const safeMiniLpPage = Math.min(miniLpPage, totalMiniLpPages - 1);
  const miniLpTracks = tracks.slice(
    safeMiniLpPage * MINI_LP_PAGE_SIZE,
    safeMiniLpPage * MINI_LP_PAGE_SIZE + MINI_LP_PAGE_SIZE
  );

  const clearChangerTimers = () => {
    changerTimersRef.current.forEach((t) => window.clearTimeout(t));
    changerTimersRef.current = [];
  };

  const triggerMiniLpLoad = (track: Track, slotLabel: string) => {
    clearChangerTimers();
    setPendingMiniLp({ track, slot: slotLabel });
    setChangerPhase('fetching');
    setCoinFlash(`🦾 Greifarm holt Mini-LP ${slotLabel}: ${track.artist} – ${track.title}`);
    if (vinylSoundOn) {
      playRetroSound('clack');
      playRetroSound('motor');
    }

    const t1 = window.setTimeout(() => {
      setChangerPhase('loading');
      setCoinFlash(`💿 Mini-LP ${slotLabel} wird aufgelegt…`);
      if (vinylSoundOn) playRetroSound('clack');
    }, 750);

    const t2 = window.setTimeout(() => {
      playTrack(track, tracks);
      setChangerPhase('fullscreen');
      setCoinFlash(null);
    }, 1450);

    changerTimersRef.current = [t1, t2];
  };

  const handleFlipPage = (delta: number) => {
    const next = (safePage + delta + totalPages) % totalPages;
    if (vinylSoundOn) playRetroSound('clack');
    setPage(next);
  };

  const handleSelectStrip = async (track: Track, code: string) => {
    if (vinylSoundOn) playRetroSound('clack');

    if (selectMode === 'party') {
      try {
        await axios.post('/api/extras/party-queue', { track_id: track.id }, { withCredentials: true });
        addToQueue(track);
        setCoinFlash(`🎉 ${code} (${track.title}) in Party-Queue eingereiht!`);
        loadPartyQueue();
      } catch {
        setCoinFlash(`Konnte ${track.title} nicht einreihen.`);
      }
    } else {
      playTrack(track, tracks);
      setCoinFlash(`💿 Lädt Platte ${code}: ${track.artist} – ${track.title}`);
    }
    setTimeout(() => setCoinFlash(null), 3200);
  };

  const handleInsertCoin = () => {
    if (tracks.length === 0) return;
    if (vinylSoundOn) playRetroSound('coin');
    setCredits((c) => c + 1);

    const candidates = tracks.filter((t) => t.id !== currentTrack?.id);
    const pool = candidates.length > 0 ? candidates : tracks;
    const pick = pool[Math.floor(Math.random() * pool.length)];

    if (viewMode === 'changer') {
      const slotNum = (tracks.findIndex((t) => t.id === pick.id) + 1).toString().padStart(2, '0');
      triggerMiniLpLoad(pick, `#${slotNum}`);
    } else {
      playTrack(pick, tracks);
      setCoinFlash(`🪙 Münze eingeworfen! Zufalls-Hit: ${pick.artist} – ${pick.title}`);
      setTimeout(() => setCoinFlash(null), 3800);
    }
  };

  const nextParty = partyQueue[0];
  const activeDisplayTrack = (changerPhase === 'fetching' || changerPhase === 'loading') && pendingMiniLp
    ? pendingMiniLp.track
    : currentTrack;

  return createPortal(
    <div className="fixed inset-0 z-[220] bg-[#07030f]/95 backdrop-blur-2xl flex flex-col font-mono text-slate-100 overflow-hidden">
      {/* Neon Jukebox Top Arch Glow */}
      <div
        className="h-1.5 w-full flex-shrink-0"
        style={{
          background:
            'linear-gradient(90deg, #ff007f, #a855f7, #00f0ff, #f59e0b, #ff007f)',
          boxShadow: '0 0 24px rgba(255, 0, 127, 0.7)',
        }}
      />

      {/* Top Header + View Mode Switch + Retro LED Display */}
      <div className="px-4 sm:px-6 py-3 border-b border-pink-500/30 bg-[#0d061c]/90 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-pink-600 to-amber-500 text-white text-xs font-black tracking-widest uppercase shadow-[0_0_15px_rgba(255,0,127,0.5)]">
            WURLITZER 80s
          </div>

          {/* 2nd View Mode Switcher */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
            <button
              onClick={() => {
                if (vinylSoundOn) playRetroSound('clack');
                setViewMode('strips');
              }}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition ${
                viewMode === 'strips'
                  ? 'bg-pink-600 text-white shadow-[0_0_10px_rgba(255,0,127,0.4)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Titelstreifen</span>
            </button>
            <button
              onClick={() => {
                if (vinylSoundOn) playRetroSound('clack');
                setViewMode('changer');
                setChangerPhase('rack');
              }}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition ${
                viewMode === 'changer'
                  ? 'bg-cyan-600 text-white shadow-[0_0_10px_rgba(0,240,255,0.4)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>Mini-LP Wechsler</span>
            </button>
          </div>
        </div>

        {/* Retro LED Marquee Strip */}
        <div className="flex-1 min-w-[200px] max-w-xl bg-black/90 border border-amber-500/50 rounded-xl px-3.5 py-1.5 shadow-[inset_0_0_12px_rgba(245,158,11,0.25)] overflow-hidden">
          <p className="text-[11px] sm:text-xs font-bold text-amber-300 tracking-wider truncate">
            {coinFlash ? (
              <span className="text-cyan-300">{coinFlash}</span>
            ) : currentTrack ? (
              <>
                <span className="text-pink-400 mr-2">● NOW PLAYING:</span>
                {currentTrack.artist} – {currentTrack.title}
                {nextParty && (
                  <span className="text-cyan-300 ml-4">
                    ▸ NÄCHSTER WUNSCH: {nextParty.track.title} (von {nextParty.added_by})
                  </span>
                )}
              </>
            ) : (
              'WÄHLE EINE PLATTE ODER WIRF EINE MÜNZE EIN!'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setVinylSoundOn(!vinylSoundOn)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition ${
              vinylSoundOn
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                : 'bg-slate-900 border-slate-700 text-slate-500'
            }`}
            title="Vinyl-Knistern & Jukebox-Klicks ein-/ausschalten"
          >
            {vinylSoundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Vinyl-FX</span>
          </button>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-900 hover:bg-pink-600/30 border border-slate-700 hover:border-pink-400 text-slate-300 hover:text-white transition"
            title="Jukebox schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* VIEW MODE 2: MINI-LP WECHSLER -> VOLLANZEIGE */}
      {viewMode === 'changer' ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-6xl w-full mx-auto flex flex-col justify-center">
          {/* STAGE A: MINI-LP RACK (Choose a Mini-LP on click) */}
          {changerPhase === 'rack' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-black uppercase tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-pink-400 to-amber-300">
                    💿 Mini-LP Magazin · Platte anklicken zum Auflegen
                  </h3>
                  <p className="text-xs text-slate-400">
                    Ein Klick holt die Mini-LP mechanisch aus dem Schacht, legt sie auf den Plattenteller und öffnet die Vollanzeige.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {currentTrack && (
                    <button
                      onClick={() => setChangerPhase('fullscreen')}
                      className="px-3 py-2 rounded-xl bg-pink-600/25 border border-pink-400/50 text-pink-200 hover:border-cyan-400 text-xs font-bold transition"
                    >
                      ▶ Zur Vollanzeige
                    </button>
                  )}
                  <button
                    onClick={handleInsertCoin}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-pink-600 text-white text-xs font-black uppercase flex items-center gap-1.5 shadow-[0_0_15px_rgba(245,158,11,0.4)]"
                  >
                    <Coins className="w-4 h-4" />
                    <span>Zufalls-LP</span>
                  </button>
                </div>
              </div>

              {/* Mini-LP Vinyl Sleeves Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {miniLpTracks.map((tr, idx) => {
                  const slotNum = (safeMiniLpPage * MINI_LP_PAGE_SIZE + idx + 1).toString().padStart(2, '0');
                  const isCurrent = currentTrack?.id === tr.id;
                  const isFav = favoriteIds.includes(tr.id);
                  const isOff = offlineIds.includes(tr.id);
                  const isDl = downloadingIds.includes(tr.id);
                  return (
                    <div
                      key={tr.id}
                      onClick={() => triggerMiniLpLoad(tr, `#${slotNum}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') triggerMiniLpLoad(tr, `#${slotNum}`);
                      }}
                      className={`group relative rounded-2xl p-3 bg-gradient-to-b from-[#170b2d] to-[#0b0517] border-2 text-left transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_12px_30px_rgba(0,240,255,0.28)] cursor-pointer ${
                        isCurrent
                          ? 'border-cyan-400 shadow-[0_0_24px_rgba(0,240,255,0.4)]'
                          : 'border-purple-500/35 hover:border-pink-400'
                      }`}
                    >
                      {/* Slot Number Pill */}
                      <span className="absolute top-2 left-2 z-20 px-2 py-0.5 rounded-md bg-black/85 border border-amber-400/60 text-amber-300 text-[10px] font-black">
                        LP #{slotNum}
                      </span>

                      {/* Quick Favorite & Download Controls */}
                      <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => handleToggleFavorite(e, tr)}
                          className={`p-1.5 rounded-lg border backdrop-blur-md transition ${
                            isFav
                              ? 'bg-pink-600/80 border-pink-400 text-white'
                              : 'bg-black/75 border-slate-700 text-slate-300 hover:text-pink-400'
                          }`}
                          title={isFav ? 'Aus Favoriten entfernen' : 'Als Favorit speichern'}
                        >
                          <Heart className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleToggleOffline(e, tr)}
                          className={`p-1.5 rounded-lg border backdrop-blur-md transition ${
                            isOff
                              ? 'bg-emerald-600/80 border-emerald-400 text-white'
                              : 'bg-black/75 border-slate-700 text-slate-300 hover:text-cyan-300'
                          }`}
                          title={isOff ? 'Offline gespeichert (Klick zum Entfernen)' : 'Offline auf Gerät herunterladen'}
                        >
                          {isDl ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isOff ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                        </button>
                      </div>

                      {/* Sleeve + Peeking Mini-LP Vinyl Disc */}
                      <div className="relative h-32 sm:h-36 flex items-center justify-center mb-2.5 overflow-visible">
                        {/* Peeking Vinyl Disc behind sleeve */}
                        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full vinyl-grooves border-2 border-cyan-400/50 absolute right-1 group-hover:translate-x-4 group-hover:rotate-45 transition-all duration-500 flex items-center justify-center shadow-lg">
                          <div className="w-8 h-8 rounded-full bg-pink-500 border-2 border-black flex items-center justify-center">
                            <div className="w-2 h-2 rounded-full bg-black" />
                          </div>
                        </div>

                        {/* Album Cover Sleeve */}
                        <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 -ml-6 rounded-xl overflow-hidden border border-white/15 bg-slate-900 shadow-2xl flex items-center justify-center">
                          {tr.cover_path ? (
                            <img src={tr.cover_path} alt={tr.title} className="w-full h-full object-cover" />
                          ) : (
                            <Disc3 className="w-10 h-10 text-pink-400/70" />
                          )}
                        </div>
                      </div>

                      <p className="text-xs font-extrabold text-cyan-200 group-hover:text-white truncate">{tr.title}</p>
                      <p className="text-[10px] text-pink-400 font-bold truncate">{tr.artist}</p>
                    </div>
                  );
                })}
              </div>

              {/* Rack Pagination */}
              {totalMiniLpPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    onClick={() => {
                      if (vinylSoundOn) playRetroSound('clack');
                      setMiniLpPage((p) => (p - 1 + totalMiniLpPages) % totalMiniLpPages);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Vorheriges Fach</span>
                  </button>
                  <span className="text-xs text-slate-400">
                    Fach {safeMiniLpPage + 1} / {totalMiniLpPages} ({tracks.length} Mini-LPs)
                  </span>
                  <button
                    onClick={() => {
                      if (vinylSoundOn) playRetroSound('clack');
                      setMiniLpPage((p) => (p + 1) % totalMiniLpPages);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-pink-500/40 text-pink-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <span>Nächstes Fach</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE B & C: MECHANISCHES HOLEN/AUFLEGEN -> GROSSE VOLLANZEIGE */}
          {changerPhase !== 'rack' && (
            <div className="flex flex-col items-center justify-center space-y-6 py-4">
              {/* Status Banner during mechanical fetching/loading */}
              {(changerPhase === 'fetching' || changerPhase === 'loading') && (
                <div className="px-4 py-2 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-black uppercase tracking-widest animate-pulse">
                  {changerPhase === 'fetching'
                    ? `🦾 Greifarm holt Mini-LP ${pendingMiniLp?.slot || ''} aus dem Magazin…`
                    : `💿 Mini-LP ${pendingMiniLp?.slot || ''} wird auf den Plattenteller gelegt…`}
                </div>
              )}

              {/* Giant Fullscreen Turntable & Animated Mini-LP */}
              <div className="relative flex items-center justify-center py-2">
                {/* Glowing Neon Outer Ring */}
                <div
                  className="relative w-64 h-64 sm:w-80 sm:h-80 rounded-full flex items-center justify-center border-4 border-cyan-400/60 bg-[#0d061b] shadow-[0_0_70px_rgba(255,0,127,0.35),inset_0_0_40px_rgba(0,240,255,0.2)] transition-all duration-700"
                >
                  {/* The Mini-LP Vinyl flying in from rack -> landing on platter -> spinning */}
                  <div
                    className={`w-56 h-56 sm:w-72 sm:h-72 rounded-full vinyl-grooves border-2 border-pink-400/70 flex items-center justify-center shadow-[0_0_45px_rgba(0,240,255,0.35)] transition-all duration-700 ease-out ${
                      changerPhase === 'fetching'
                        ? '-translate-x-48 -translate-y-12 scale-75 rotate-[-90deg] opacity-80'
                        : changerPhase === 'loading'
                        ? 'translate-x-0 translate-y-0 scale-105 rotate-0 opacity-100'
                        : 'translate-x-0 translate-y-0 scale-100 opacity-100'
                    }`}
                  >
                    <div
                      className={`w-full h-full rounded-full flex items-center justify-center ${
                        changerPhase === 'fullscreen' && isPlaying ? 'animate-[spin_3s_linear_infinite]' : ''
                      }`}
                    >
                      <div className="w-44 h-44 sm:w-56 sm:h-56 rounded-full border border-white/10 flex items-center justify-center">
                        <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full overflow-hidden border-4 border-pink-500 shadow-[0_0_25px_rgba(255,0,127,0.7)] bg-slate-900 flex items-center justify-center relative">
                          {activeDisplayTrack?.cover_path ? (
                            <img
                              src={activeDisplayTrack.cover_path}
                              alt={activeDisplayTrack.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Sparkles className="w-10 h-10 text-pink-400" />
                          )}
                          <div className="w-4 h-4 rounded-full bg-[#07030f] border-2 border-cyan-300 absolute" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Chrome Tonearm swinging onto the Mini-LP */}
                <div
                  className="absolute top-2 -right-4 sm:-right-8 origin-top transition-transform duration-700 ease-out pointer-events-none"
                  style={{
                    transform:
                      changerPhase === 'fullscreen' && isPlaying
                        ? 'rotate(28deg)'
                        : changerPhase === 'loading'
                        ? 'rotate(12deg)'
                        : 'rotate(-14deg)',
                  }}
                >
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slate-200 to-slate-600 border-2 border-cyan-300 shadow-xl mx-auto" />
                  <div className="w-2 h-40 sm:h-48 bg-gradient-to-b from-slate-200 via-slate-400 to-pink-400 mx-auto rounded-full shadow-lg" />
                  <div className="w-5 h-7 bg-pink-500 border border-cyan-300 rounded-sm mx-auto -mt-1 shadow-[0_0_12px_#ff007f]" />
                </div>
              </div>

              {/* Track Title & Artist (Big Fullscreen Readout) */}
              <div className="text-center space-y-1 max-w-xl px-4">
                <h2 className="text-xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-white to-pink-300">
                  {activeDisplayTrack?.title || 'MiaMusica Jukebox'}
                </h2>
                <p className="text-sm sm:text-base font-bold text-pink-400">
                  {activeDisplayTrack ? `${activeDisplayTrack.artist} · ${activeDisplayTrack.album}` : ''}
                </p>
              </div>

              {/* Dual VU Meters */}
              <div className="grid grid-cols-2 gap-4 w-full max-w-md">
                {[
                  { label: 'VU LEFT', val: vuLeft },
                  { label: 'VU RIGHT', val: vuRight },
                ].map((meter) => (
                  <div
                    key={meter.label}
                    className="bg-[#1b1208] border border-amber-500/40 rounded-2xl p-2.5 shadow-[inset_0_0_18px_rgba(245,158,11,0.25)]"
                  >
                    <div className="flex justify-between text-[9px] text-amber-400/90 font-bold mb-1">
                      <span>-20</span>
                      <span>{meter.label}</span>
                      <span className="text-rose-400">+3dB</span>
                    </div>
                    <div className="h-2.5 bg-black/80 rounded-full overflow-hidden border border-amber-500/30">
                      <div
                        className="h-full transition-all duration-100 rounded-full"
                        style={{
                          width: `${meter.val}%`,
                          background: 'linear-gradient(90deg, #10b981 0%, #f59e0b 70%, #f43f5e 100%)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Fullscreen Controls */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => {
                    if (vinylSoundOn) playRetroSound('clack');
                    setChangerPhase('rack');
                  }}
                  className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center gap-2 transition"
                >
                  <Disc3 className="w-4 h-4" />
                  <span>◀ Mini-LP Magazin</span>
                </button>

                <button
                  onClick={playPrevious}
                  className="p-3 rounded-full bg-slate-900 border border-slate-700 hover:border-cyan-400 text-slate-200 transition"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  onClick={togglePlay}
                  className="p-4 rounded-full bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 text-white shadow-[0_0_24px_rgba(255,0,127,0.65)] hover:scale-105 transition"
                >
                  {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                </button>
                <button
                  onClick={playNext}
                  className="p-3 rounded-full bg-slate-900 border border-slate-700 hover:border-cyan-400 text-slate-200 transition"
                >
                  <SkipForward className="w-4 h-4" />
                </button>

                <button
                  onClick={handleInsertCoin}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 via-pink-600 to-purple-600 text-white text-xs font-black uppercase flex items-center gap-2 shadow-[0_0_18px_rgba(245,158,11,0.45)] transition"
                >
                  <Coins className="w-4 h-4 text-amber-200" />
                  <span>🪙 Nächste Zufalls-LP</span>
                </button>
              </div>

              {/* Fullscreen Favorite + Offline + File Download Bar */}
              {activeDisplayTrack && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => handleToggleFavorite(e, activeDisplayTrack)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                      favoriteIds.includes(activeDisplayTrack.id)
                        ? 'bg-pink-600/30 border-pink-400 text-pink-200'
                        : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-pink-400 hover:text-pink-300'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${favoriteIds.includes(activeDisplayTrack.id) ? 'fill-current text-pink-400' : ''}`} />
                    <span>{favoriteIds.includes(activeDisplayTrack.id) ? 'Favorit ✓' : 'Favorit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleToggleOffline(e, activeDisplayTrack)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                      offlineIds.includes(activeDisplayTrack.id)
                        ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:border-cyan-400 hover:text-cyan-300'
                    }`}
                  >
                    {downloadingIds.includes(activeDisplayTrack.id) ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : offlineIds.includes(activeDisplayTrack.id) ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>{offlineIds.includes(activeDisplayTrack.id) ? 'Offline ✓' : 'Offline laden'}</span>
                  </button>

                  <a
                    href={`/api/stream/${activeDisplayTrack.id}`}
                    download={`${activeDisplayTrack.artist} - ${activeDisplayTrack.title}.${activeDisplayTrack.file_format || 'm4a'}`}
                    className="px-3.5 py-2 rounded-xl bg-slate-900/90 border border-slate-700 hover:border-emerald-400 text-emerald-300 text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Datei</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* VIEW MODE 1: CLASSIC WURLITZER TITLE STRIPS */
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-7xl w-full mx-auto items-start">
          {/* LEFT: Turntable, Tonearm, Analog VU Meters & Coin Slot */}
          <div className="lg:col-span-5 bg-gradient-to-b from-[#160b2b] to-[#0c0518] border border-pink-500/40 rounded-3xl p-5 shadow-[0_0_35px_rgba(255,0,127,0.2)] space-y-5">
            <div className="relative flex items-center justify-center py-3">
              <div className="relative w-52 h-52 sm:w-60 sm:h-60 rounded-full vinyl-grooves border-4 border-cyan-400/50 shadow-[0_0_40px_rgba(0,240,255,0.28)] flex items-center justify-center">
                <div
                  className={`w-full h-full rounded-full flex items-center justify-center ${
                    isPlaying ? 'animate-[spin_3.2s_linear_infinite]' : ''
                  }`}
                >
                  <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-full border border-white/10 flex items-center justify-center">
                    <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden border-4 border-pink-500/80 shadow-[0_0_20px_rgba(255,0,127,0.6)] bg-slate-900 flex items-center justify-center relative">
                      {currentTrack?.cover_path ? (
                        <img
                          src={currentTrack.cover_path}
                          alt={currentTrack.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Sparkles className="w-8 h-8 text-pink-400" />
                      )}
                      <div className="w-3.5 h-3.5 rounded-full bg-[#07030f] border-2 border-cyan-300 absolute" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Animated Tonearm */}
              <div
                className="absolute top-3 right-5 sm:right-8 origin-top transition-transform duration-700 ease-out pointer-events-none"
                style={{
                  transform: isPlaying ? 'rotate(26deg)' : 'rotate(-6deg)',
                }}
              >
                <div className="w-6 h-6 rounded-full bg-gradient-to-br from-slate-300 to-slate-600 border-2 border-cyan-300 shadow-lg mx-auto" />
                <div className="w-1.5 h-32 bg-gradient-to-b from-slate-300 via-slate-400 to-pink-400 mx-auto rounded-full shadow-md" />
                <div className="w-4 h-6 bg-pink-500 border border-cyan-300 rounded-sm mx-auto -mt-1 shadow-[0_0_10px_#ff007f]" />
              </div>
            </div>

            <div className="text-center space-y-0.5">
              <h3 className="text-base sm:text-lg font-black text-cyan-300 truncate">
                {currentTrack ? currentTrack.title : 'Bereit für deine Wahl'}
              </h3>
              <p className="text-xs text-pink-400 font-bold truncate">
                {currentTrack ? `${currentTrack.artist} · ${currentTrack.album}` : 'MiaMusica Wurlitzer Edition'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'VU LEFT', val: vuLeft },
                { label: 'VU RIGHT', val: vuRight },
              ].map((meter) => (
                <div
                  key={meter.label}
                  className="bg-[#1b1208] border border-amber-500/40 rounded-2xl p-2.5 shadow-[inset_0_0_18px_rgba(245,158,11,0.25)]"
                >
                  <div className="flex justify-between text-[9px] text-amber-400/90 font-bold mb-1">
                    <span>-20</span>
                    <span>{meter.label}</span>
                    <span className="text-rose-400">+3dB</span>
                  </div>
                  <div className="h-2.5 bg-black/80 rounded-full overflow-hidden border border-amber-500/30">
                    <div
                      className="h-full transition-all duration-100 rounded-full"
                      style={{
                        width: `${meter.val}%`,
                        background: 'linear-gradient(90deg, #10b981 0%, #f59e0b 70%, #f43f5e 100%)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-center gap-3">
              {currentTrack && (
                <button
                  type="button"
                  onClick={(e) => handleToggleFavorite(e, currentTrack)}
                  className={`p-2.5 rounded-full border transition ${
                    favoriteIds.includes(currentTrack.id)
                      ? 'bg-pink-600/30 border-pink-400 text-pink-300'
                      : 'bg-slate-900 border-slate-700 hover:border-pink-400 text-slate-300'
                  }`}
                  title="Favorit"
                >
                  <Heart className={`w-4 h-4 ${favoriteIds.includes(currentTrack.id) ? 'fill-current' : ''}`} />
                </button>
              )}
              <button
                onClick={playPrevious}
                className="p-2.5 rounded-full bg-slate-900 border border-slate-700 hover:border-cyan-400 text-slate-200 transition"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                onClick={togglePlay}
                className="p-3.5 rounded-full bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 text-white shadow-[0_0_20px_rgba(255,0,127,0.6)] hover:scale-105 transition"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
              </button>
              <button
                onClick={playNext}
                className="p-2.5 rounded-full bg-slate-900 border border-slate-700 hover:border-cyan-400 text-slate-200 transition"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              {currentTrack && (
                <button
                  type="button"
                  onClick={(e) => handleToggleOffline(e, currentTrack)}
                  className={`p-2.5 rounded-full border transition ${
                    offlineIds.includes(currentTrack.id)
                      ? 'bg-emerald-600/30 border-emerald-400 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 hover:border-cyan-400 text-slate-300'
                  }`}
                  title={offlineIds.includes(currentTrack.id) ? 'Offline gespeichert' : 'Offline speichern'}
                >
                  {downloadingIds.includes(currentTrack.id) ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : offlineIds.includes(currentTrack.id) ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            <button
              onClick={handleInsertCoin}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-pink-600 to-purple-600 hover:from-amber-400 hover:to-pink-500 text-white font-black text-xs sm:text-sm tracking-wider uppercase flex items-center justify-center gap-2 shadow-[0_0_22px_rgba(245,158,11,0.45)] active:scale-[0.98] transition"
            >
              <Coins className="w-5 h-5 text-amber-200" />
              <span>🪙 Münze einwerfen · Zufalls-Hit ({credits} Credits)</span>
            </button>
          </div>

          {/* RIGHT: Classic Wurlitzer Flip-Card Title Strips (A1 - D2) */}
          <div className="lg:col-span-7 bg-gradient-to-b from-[#130a24] to-[#0a0414] border border-cyan-500/35 rounded-3xl p-4 sm:p-5 shadow-[0_0_35px_rgba(0,240,255,0.15)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-widest text-amber-300">
                Titelstreifen · Seite {safePage + 1} / {totalPages}
              </span>

              <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-[11px] font-bold">
                <button
                  onClick={() => setSelectMode('play')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    selectMode === 'play'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ▶ Sofort spielen
                </button>
                <button
                  onClick={() => setSelectMode('party')}
                  className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition ${
                    selectMode === 'party'
                      ? 'bg-pink-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Users className="w-3 h-3" />
                  <span>Party-Queue ({partyQueue.length})</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {pageTracks.map((track, idx) => {
                const code = STRIP_CODES[idx] || `${idx + 1}`;
                const isCurrent = currentTrack?.id === track.id;
                const isFav = favoriteIds.includes(track.id);
                const isOff = offlineIds.includes(track.id);
                const isDl = downloadingIds.includes(track.id);

                return (
                  <div
                    key={track.id}
                    onClick={() => handleSelectStrip(track, code)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleSelectStrip(track, code);
                    }}
                    className={`group relative rounded-xl overflow-hidden border-2 text-left transition-all active:scale-[0.98] cursor-pointer ${
                      isCurrent
                        ? 'border-cyan-400 shadow-[0_0_20px_rgba(0,240,255,0.5)] scale-[1.01]'
                        : 'border-amber-200/40 hover:border-pink-400'
                    }`}
                  >
                    <div className="bg-[#fdf6e3] text-slate-900 px-3 py-2.5 flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-lg flex items-center justify-center font-black text-sm flex-shrink-0 border-2 ${
                          isCurrent
                            ? 'bg-cyan-500 text-slate-950 border-slate-900 animate-pulse'
                            : 'bg-[#d90429] text-white border-[#8d0801]'
                        }`}
                      >
                        {code}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-black uppercase tracking-wider text-[#b5172c] truncate">
                          {track.artist}
                        </p>
                        <div className="h-[1px] bg-[#d90429]/30 my-0.5" />
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {track.title}
                        </p>
                      </div>
                      <div className="flex flex-col gap-1 flex-shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleToggleFavorite(e, track)}
                          className={`p-1 rounded-md border transition ${
                            isFav
                              ? 'bg-pink-600 border-pink-700 text-white'
                              : 'bg-white/80 border-slate-300 text-slate-600 hover:text-pink-600'
                          }`}
                          title="Favorit"
                        >
                          <Heart className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleToggleOffline(e, track)}
                          className={`p-1 rounded-md border transition ${
                            isOff
                              ? 'bg-emerald-600 border-emerald-700 text-white'
                              : 'bg-white/80 border-slate-300 text-slate-600 hover:text-sky-600'
                          }`}
                          title={isOff ? 'Offline gespeichert' : 'Offline speichern'}
                        >
                          {isDl ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isOff ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                onClick={() => handleFlipPage(-1)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-300 text-xs font-bold flex items-center gap-1.5 transition"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Zurückblättern</span>
              </button>

              <span className="text-[11px] text-slate-400">
                {tracks.length} Schallplatten im Magazin
              </span>

              <button
                onClick={() => handleFlipPage(1)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-pink-500/40 text-pink-300 text-xs font-bold flex items-center gap-1.5 transition"
              >
                <span>Weiterblättern</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
