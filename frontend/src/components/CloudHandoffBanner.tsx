'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Laptop, Play, Smartphone, Tablet, X } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { isVirtualRadioTrack, usePlayerStore } from '@/store/usePlayerStore';
import { Track } from '@/types';

const DEVICE_ID_KEY = 'miamusica_device_id_v1';
const DISMISSED_AT_KEY = 'miamusica_handoff_dismissed_at_v1';

interface HandoffPayload {
  track: Track;
  queue: Track[];
  position: number;
  is_playing: boolean;
  device_id: string;
  device_label: string;
  updated_at: number;
}

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'web';
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `dev-${Date.now().toString(36)}`;
  }
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent || '';
  const isElectron = /Electron/i.test(ua) || Boolean((window as any)?.miamusicaDesktop);
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return isElectron ? 'Mac App' : 'Mac';
  if (/Windows/i.test(ua)) return isElectron ? 'Windows App' : 'Windows';
  return isElectron ? 'Desktop App' : 'Web';
}

function formatPos(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function normalizeCover(coverPath?: string | null): string | null {
  if (!coverPath) return null;
  if (coverPath.startsWith('/api/covers/') || coverPath.startsWith('http') || coverPath.startsWith('/')) {
    return coverPath;
  }
  return `/api/covers/${coverPath}`;
}

export default function CloudHandoffBanner() {
  const user = useAuthStore((s) => s.user);
  const flightMode = useNavStore((s) => s.flightMode);
  const zenMode = useNavStore((s) => s.zenMode);
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [handoff, setHandoff] = useState<HandoffPayload | null>(null);
  const deviceIdRef = useRef<string>('');
  const deviceLabelRef = useRef<string>('Web');
  const lastCheckAtRef = useRef<number>(0);
  const lastPushRef = useRef<{ trackId: number; pos: number; isPlaying: boolean; at: number } | null>(null);
  const localActivityAtRef = useRef<number>(0);

  useEffect(() => {
    deviceIdRef.current = getOrCreateDeviceId();
    deviceLabelRef.current = detectDeviceLabel();
  }, []);

  const pushCheckpoint = useCallback((keepalive = false) => {
    if (!user || flightMode || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const st = usePlayerStore.getState();
    const tr = st.currentTrack;
    if (!tr || isVirtualRadioTrack(tr)) return;

    const pos = Math.max(0, Math.round(st.currentTime || 0));
    const now = Date.now();
    const prev = lastPushRef.current;
    if (
      !keepalive &&
      prev &&
      prev.trackId === tr.id &&
      prev.isPlaying === st.isPlaying &&
      Math.abs(prev.pos - pos) < 8 &&
      now - prev.at < 25000
    ) {
      return;
    }

    lastPushRef.current = { trackId: tr.id, pos, isPlaying: st.isPlaying, at: now };
    localActivityAtRef.current = now;

    // Slice up to 50 queue track IDs centered around queueIndex
    const start = Math.max(0, st.queueIndex - 5);
    const slice = st.queue.slice(start, start + 50);
    const queueIds = slice.map((t) => t.id).filter((id) => id > 0 && id < 998000);

    const payload = {
      track_id: tr.id,
      position: pos,
      queue_ids: queueIds.length > 0 ? queueIds : [tr.id],
      queue_index: Math.max(0, st.queueIndex - start),
      is_playing: st.isPlaying,
      device_id: deviceIdRef.current || getOrCreateDeviceId(),
      device_label: deviceLabelRef.current || detectDeviceLabel(),
    };

    try {
      fetch('/api/extras/handoff', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
        ...(keepalive ? { keepalive: true } : {}),
      }).catch(() => {});
    } catch {
      // ignore network/unload errors
    }
  }, [user, flightMode]);

  const checkRemoteHandoff = useCallback(async (force = false) => {
    if (!user || flightMode || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < 15000) return;
    lastCheckAtRef.current = now;

    try {
      const res = await fetch('/api/extras/handoff', { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      const remote: HandoffPayload | null = data?.handoff || null;
      if (!remote || !remote.track) {
        setHandoff(null);
        return;
      }

      const myId = deviceIdRef.current || getOrCreateDeviceId();
      if (remote.device_id && remote.device_id === myId) {
        setHandoff(null);
        return;
      }

      let dismissedAt = 0;
      try {
        dismissedAt = Number(localStorage.getItem(DISMISSED_AT_KEY) || 0);
      } catch {
        dismissedAt = 0;
      }
      if (remote.updated_at <= dismissedAt || remote.updated_at <= localActivityAtRef.current) {
        setHandoff(null);
        return;
      }

      const st = usePlayerStore.getState();
      // If this device is already playing the exact same track, no need to prompt
      if (st.isPlaying && st.currentTrack?.id === remote.track.id) {
        setHandoff(null);
        return;
      }

      setHandoff(remote);
    } catch {
      // ignore transient errors
    }
  }, [user, flightMode]);

  // Push on track change (debounced 2s) and immediately on pause
  useEffect(() => {
    if (!user || flightMode || !currentTrackId) return;
    if (!isPlaying) {
      pushCheckpoint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      pushCheckpoint(false);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [user, flightMode, currentTrackId, isPlaying, pushCheckpoint]);

  // Low-frequency foreground checkpoint while playing (every 30s, never while hidden)
  useEffect(() => {
    if (!user || flightMode || !isPlaying || !currentTrackId) return;
    const iv = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pushCheckpoint(false);
    }, 30000);
    return () => window.clearInterval(iv);
  }, [user, flightMode, isPlaying, currentTrackId, pushCheckpoint]);

  // Push when leaving tab/app; check for remote handoff on mount & when returning to tab/app
  useEffect(() => {
    if (!user || flightMode || typeof window === 'undefined') return;
    checkRemoteHandoff(true);

    const onVisibility = () => {
      if (document.hidden) {
        pushCheckpoint(true);
      } else {
        checkRemoteHandoff(false);
      }
    };
    const onPageHide = () => {
      pushCheckpoint(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [user, flightMode, checkRemoteHandoff, pushCheckpoint]);

  const handleResume = () => {
    if (!handoff) return;
    const store = usePlayerStore.getState();
    const queue = handoff.queue.length > 0 ? handoff.queue : [handoff.track];
    store.playTrack(handoff.track, queue, { materializedShuffle: true });
    if (handoff.position > 1) {
      store.setCurrentTime(handoff.position);
      store.requestSeek(handoff.position);
    }
    try {
      localStorage.setItem(DISMISSED_AT_KEY, String(handoff.updated_at));
    } catch {
      // ignore
    }
    localActivityAtRef.current = Date.now();
    setHandoff(null);
  };

  const handleDismiss = () => {
    if (handoff) {
      try {
        localStorage.setItem(DISMISSED_AT_KEY, String(handoff.updated_at));
      } catch {
        // ignore
      }
    }
    setHandoff(null);
  };

  if (!user || flightMode || zenMode || !handoff) return null;

  const cover = normalizeCover(handoff.track.cover_path);
  const label = handoff.device_label || 'Anderes Gerät';
  const isPhone = /iPhone|Android/i.test(label);
  const isTablet = /iPad/i.test(label);

  return (
    <div
      className="fixed bottom-[calc(8.4rem+env(safe-area-inset-bottom))] md:bottom-[5.25rem] left-3 right-3 sm:left-auto sm:right-6 z-[62] sm:max-w-sm animate-fadeIn"
      role="region"
      aria-label="Auf diesem Gerät weiterhören"
    >
      <div className="flex items-center gap-2.5 p-2 pr-2.5 rounded-2xl bg-[#120b22]/95 backdrop-blur-xl border border-cyan-400/40 shadow-[0_12px_36px_rgba(0,0,0,0.7),0_0_20px_rgba(6,182,212,0.2)]">
        {cover ? (
          <img
            src={cover}
            alt={handoff.track.title}
            className="w-10 h-10 rounded-xl object-cover border border-white/15 shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-pink-500/30 to-cyan-500/30 border border-white/15 flex items-center justify-center shrink-0">
            {isPhone ? (
              <Smartphone className="w-4 h-4 text-cyan-300" />
            ) : isTablet ? (
              <Tablet className="w-4 h-4 text-cyan-300" />
            ) : (
              <Laptop className="w-4 h-4 text-cyan-300" />
            )}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 flex items-center gap-1 truncate">
            {isPhone ? (
              <Smartphone className="w-3 h-3 shrink-0" />
            ) : isTablet ? (
              <Tablet className="w-3 h-3 shrink-0" />
            ) : (
              <Laptop className="w-3 h-3 shrink-0" />
            )}
            <span>Weiterhören · {label}</span>
            {handoff.position > 1 && <span className="text-slate-400">({formatPos(handoff.position)})</span>}
          </p>
          <p className="text-xs font-semibold text-white truncate">{handoff.track.title}</p>
          <p className="text-[10px] text-slate-400 truncate">{handoff.track.artist}</p>
        </div>

        <button
          type="button"
          onClick={handleResume}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-500 hover:from-pink-500 hover:to-cyan-400 text-white text-[11px] font-bold shadow-sm active:scale-95 transition shrink-0"
          title="Exakt an dieser Stelle weiterhören"
        >
          <Play className="w-3 h-3 fill-current" />
          <span>Start</span>
        </button>

        <button
          type="button"
          onClick={handleDismiss}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
          aria-label="Handoff schliessen"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
