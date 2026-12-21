'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Plane,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Download,
  Trash2,
  Moon,
  X,
  HardDrive,
} from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import { askConfirm } from '@/lib/appFeedback';
import { usePlayerStore } from '@/store/usePlayerStore';
import {
  OfflineTrack,
  getOfflineMetadataList,
  getOfflineStorageStats,
  saveTrackOffline,
  clearAllOfflineTracks,
} from '@/utils/offlineStorage';
import { Track } from '@/types';

function toPlayerTrack(t: OfflineTrack): Track {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    file_path: t.file_path,
    cover_path: t.cover_path,
    file_format: 'mp3',
    created_at: t.created_at || new Date().toISOString(),
  };
}

export default function FlightModeOverlay() {
  const flightMode = useNavStore((s) => s.flightMode);
  const setFlightMode = useNavStore((s) => s.setFlightMode);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isShuffle = usePlayerStore((s) => s.isShuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const toggleRepeat = usePlayerStore((s) => s.toggleRepeat);

  const [offlineTracks, setOfflineTracks] = useState<OfflineTrack[]>([]);
  const [stats, setStats] = useState<{ count: number; totalMB: number }>({ count: 0, totalMB: 0 });
  const [downloadingText, setDownloadingText] = useState<string>('');
  const [showPrep, setShowPrep] = useState(false);
  const [dimScreen, setDimScreen] = useState(false);

  const refreshOffline = async () => {
    const list = getOfflineMetadataList();
    setOfflineTracks(list);
    const st = await getOfflineStorageStats();
    setStats(st);
  };

  useEffect(() => {
    if (!flightMode) return;
    setDimScreen(false);
    refreshOffline().then(() => {
      const list = getOfflineMetadataList();
      if (list.length === 0) {
        setShowPrep(true);
      }
    });
  }, [flightMode]);

  if (!flightMode) return null;

  const handleDownloadPack = async (mode: 'favorites' | 'latest50') => {
    if (downloadingText) return;
    setDownloadingText('Lade Liste...');
    try {
      const [tracksRes, favRes] = await Promise.all([
        axios.get('/api/tracks', { withCredentials: true }),
        mode === 'favorites'
          ? axios.get('/api/favorites', { withCredentials: true })
          : Promise.resolve({ data: [] }),
      ]);
      const allTracks: Track[] = Array.isArray(tracksRes.data) ? tracksRes.data : [];
      let target: Track[] = [];
      if (mode === 'favorites') {
        const favIds = new Set<number>(
          Array.isArray(favRes.data)
            ? favRes.data.map((f: any) => (typeof f === 'number' ? f : f.track_id || f.id))
            : []
        );
        target = allTracks.filter((t) => favIds.has(t.id));
      } else {
        target = allTracks.slice(0, 50);
      }

      const existingIds = new Set(getOfflineMetadataList().map((t) => t.id));
      const missing = target.filter((t) => !existingIds.has(t.id));

      if (missing.length === 0) {
        setDownloadingText(
          target.length === 0
            ? 'Keine passenden Songs gefunden.'
            : `Alle ${target.length} Songs sind bereits offline bereit!`
        );
        setTimeout(() => setDownloadingText(''), 2500);
        return;
      }

      for (let i = 0; i < missing.length; i++) {
        setDownloadingText(`Lade 128 kbps (${i + 1}/${missing.length}): ${missing[i].title}`);
        await saveTrackOffline(missing[i], { quality: 'mobile' });
      }
      await refreshOffline();
      setDownloadingText(`Fertig! ${missing.length} Songs offline gespeichert.`);
      setShowPrep(false);
      setTimeout(() => setDownloadingText(''), 3000);
    } catch {
      setDownloadingText('Offline — bitte vor dem Flug im WLAN laden.');
      setTimeout(() => setDownloadingText(''), 3000);
    }
  };

  const handleClearOffline = async () => {
    if (!(await askConfirm('Alle offline gespeicherten Songs vom Gerät löschen?', { title: 'Offline-Cache leeren', confirmLabel: 'Alle löschen' }))) return;
    await clearAllOfflineTracks();
    await refreshOffline();
  };

  const handlePlayOfflineTrack = (t: OfflineTrack) => {
    const queue = offlineTracks.map(toPlayerTrack);
    playTrack(toPlayerTrack(t), queue);
  };

  const handlePlayAllOffline = () => {
    if (offlineTracks.length === 0) return;
    const queue = offlineTracks.map(toPlayerTrack);
    playTrack(queue[0], queue);
  };

  // Ultra-dim night-flight OLED black veil (1-tap anywhere to wake)
  if (dimScreen) {
    return (
      <div
        onClick={() => setDimScreen(false)}
        className="fixed inset-0 z-[230] bg-black flex flex-col items-center justify-center p-6 text-center select-none"
      >
        <p className="text-[11px] text-neutral-700 font-sans">
          {currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : 'Flug-Modus aktiv'}
        </p>
        <p className="text-[10px] text-neutral-800 mt-2">Antippen zum Aufwecken</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[200] bg-black text-neutral-100 flex flex-col font-sans select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Top Bar */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Plane className="w-4 h-4 text-neutral-300 flex-shrink-0" />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-white leading-tight truncate">
              Flug-Modus · Reduce to the Max
            </h1>
            <p className="text-[11px] text-neutral-500 truncate">
              {stats.count} Offline-Songs · {stats.totalMB} MB · 0 % Funk
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => setDimScreen(true)}
            className="p-2 rounded-full bg-white/5 border border-white/10 text-neutral-400 active:text-white"
            title="Bildschirm abdunkeln (OLED Nachtflug)"
            aria-label="Bildschirm abdunkeln"
          >
            <Moon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setFlightMode(false)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 text-xs font-medium text-white active:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
            <span>Beenden</span>
          </button>
        </div>
      </div>

      {/* Minimal OLED Player Deck */}
      <div className="px-5 py-6 border-b border-white/10 flex flex-col items-center text-center gap-5">
        <div className="w-full max-w-sm">
          <p className="text-lg font-semibold text-white truncate">
            {currentTrack ? currentTrack.title : 'Bereit für den Flug'}
          </p>
          <p className="text-xs text-neutral-400 truncate mt-1">
            {currentTrack
              ? currentTrack.artist
              : offlineTracks.length > 0
              ? 'Tippe unten auf einen Offline-Song'
              : 'Lade zuerst Favoriten offline (128 kbps)'}
          </p>
        </div>

        {/* Pure High-Contrast Touch Controls */}
        <div className="flex items-center justify-center gap-5">
          <button
            type="button"
            onClick={toggleShuffle}
            className={`p-2.5 rounded-full transition ${
              isShuffle ? 'text-white bg-white/15' : 'text-neutral-500'
            }`}
            aria-label="Zufallswiedergabe"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={playPrevious}
            className="p-3 text-neutral-200 active:scale-90 transition"
            aria-label="Vorheriger Titel"
          >
            <SkipBack className="w-6 h-6 fill-current" />
          </button>
          <button
            type="button"
            onClick={() => (currentTrack ? togglePlay() : handlePlayAllOffline())}
            className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center active:scale-95 transition"
            aria-label={isPlaying ? 'Pause' : 'Abspielen'}
          >
            {isPlaying ? (
              <Pause className="w-6 h-6 fill-current" />
            ) : (
              <Play className="w-6 h-6 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={playNext}
            className="p-3 text-neutral-200 active:scale-90 transition"
            aria-label="Nächster Titel"
          >
            <SkipForward className="w-6 h-6 fill-current" />
          </button>
          <button
            type="button"
            onClick={toggleRepeat}
            className={`p-2.5 rounded-full transition ${
              repeatMode !== 'off' ? 'text-white bg-white/15' : 'text-neutral-500'
            }`}
            aria-label="Wiederholen"
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Flight Pack Prep Toggle (Before Takeoff in Wi-Fi) */}
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowPrep((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{showPrep ? 'Flug-Vorbereitung schliessen' : 'Vor dem Flug: Songs offline laden (128 kbps)'}</span>
        </button>
        {stats.count > 0 && (
          <button
            type="button"
            onClick={handleClearOffline}
            className="p-1.5 text-neutral-500 active:text-rose-400"
            title="Offline-Speicher leeren"
            aria-label="Offline-Speicher leeren"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {showPrep && (
        <div className="px-4 py-3 border-b border-white/10 bg-neutral-950 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={Boolean(downloadingText)}
              onClick={() => handleDownloadPack('favorites')}
              className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white active:opacity-80 disabled:opacity-40"
            >
              ⭐ Favoriten (128k)
            </button>
            <button
              type="button"
              disabled={Boolean(downloadingText)}
              onClick={() => handleDownloadPack('latest50')}
              className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white active:opacity-80 disabled:opacity-40"
            >
              🎵 Neueste 50 (128k)
            </button>
          </div>
          {downloadingText && (
            <p className="text-[11px] text-neutral-300 truncate">{downloadingText}</p>
          )}
        </div>
      )}

      {/* Offline Track List (100% Local, Zero Images, Zero Network) */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.07]">
        {offlineTracks.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <HardDrive className="w-8 h-8 text-neutral-600 mx-auto" />
            <p className="text-sm font-medium text-neutral-300">Noch keine Offline-Songs</p>
            <p className="text-xs text-neutral-500">
              Lade oben im WLAN deine Favoriten oder die neuesten 50 Songs in kompakter 128-kbps-Qualität herunter — danach kannst du dein Handy komplett in den Flugmodus schalten.
            </p>
          </div>
        ) : (
          offlineTracks.map((t) => {
            const active = currentTrack?.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handlePlayOfflineTrack(t)}
                className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 active:bg-white/10 ${
                  active ? 'bg-white/[0.08]' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className={`text-sm truncate ${active ? 'text-white font-semibold' : 'text-neutral-200'}`}>
                    {t.title}
                  </p>
                  <p className="text-xs text-neutral-500 truncate mt-0.5">{t.artist}</p>
                </div>
                {active && (
                  <span className="text-[11px] font-medium text-neutral-300 flex-shrink-0">
                    {isPlaying ? '▶ Läuft' : '❚❚ Pause'}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
