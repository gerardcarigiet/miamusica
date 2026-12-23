'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  usePlayerStore,
  isVirtualRadioTrack,
  getCustomRadioStationId,
  resolveUpcomingIndex,
} from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { detectPlatform } from '@/hooks/usePlatform';
import { ensureAudioGraph, applyAudioProcessing } from '@/hooks/useAudioAnalyzer';
import { getOfflineAudioSource, isTrackDownloadedOffline } from '@/utils/offlineStorage';
import { Track } from '@/types';
import {
  isIOSDevice,
  isSafariBrowser,
  isConsecutiveAlbumPair,
  resolveMediaSessionArtworkUrl,
  computeAdaptiveCrossfadeSec,
  computeLufsGainFactor,
  getPersonalDjNote,
} from '@/lib/audioEngineHelpers';
import { computeClampedSeekTarget, SEEK_DELTA_EVENT } from '@/hooks/useHoldToSeek';
import { speakDjAnnouncement, generateDjIntro } from '@/components/DjSettingsModal';
import { ActiveTogetherState, readDeviceLatencyMs } from '@/components/ListenTogetherModal';

export type SleepTimerMode = 'off' | 'minutes' | 'track' | 'album';

/**
 * Process Layer: Pure audio playback engine decoupled from presentation UI.
 * Handles dual-deck A/B HTML5 <audio> playback with Equal-Power crossfade,
 * iOS/background synchronous fade-out/fade-in fallback, offline/128k stream resolution,
 * Web Audio EQ, Sleep Timer with 12s fade-out, Listen Together sync, MediaSession lockscreen,
 * sweet-fades, and DJ announcements.
 */
export function useAudioEngine() {
  const flightMode = useNavStore((state) => state.flightMode);
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<'A' | 'B'>('A');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioSrc, setAudioSrc] = useState<string>('');
  const [preloadSrc, setPreloadSrc] = useState<string>('');
  const [isDucking, setIsDucking] = useState(false);
  const isDuckingRef = useRef<boolean>(false);

  // Track which trackId/url is currently loaded on active deck & preloaded for synchronous transitions
  const loadedSourceRef = useRef<{ trackId: number; url: string } | null>(null);
  const preloadedTrackRef = useRef<{ trackId: number; url: string } | null>(null);
  const ownedBlobUrlsRef = useRef<Set<string>>(new Set());

  const registerBlobUrl = (url: string | null | undefined) => {
    if (url && url.startsWith('blob:')) {
      ownedBlobUrlsRef.current.add(url);
    }
  };

  const revokeUnusedBlobUrls = () => {
    if (ownedBlobUrlsRef.current.size === 0) return;
    const inUse = new Set<string>();
    if (loadedSourceRef.current?.url?.startsWith('blob:')) inUse.add(loadedSourceRef.current.url);
    if (preloadedTrackRef.current?.url?.startsWith('blob:')) inUse.add(preloadedTrackRef.current.url);
    const srcA = deckARef.current?.getAttribute('src') || '';
    const srcB = deckBRef.current?.getAttribute('src') || '';
    if (srcA.startsWith('blob:')) inUse.add(srcA);
    if (srcB.startsWith('blob:')) inUse.add(srcB);
    for (const url of Array.from(ownedBlobUrlsRef.current)) {
      if (!inUse.has(url)) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
        ownedBlobUrlsRef.current.delete(url);
      }
    }
  };

  useEffect(() => {
    return () => {
      for (const url of Array.from(ownedBlobUrlsRef.current)) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      ownedBlobUrlsRef.current.clear();
    };
  }, []);
  const lastEndedTriggerRef = useRef<{ trackId: number; at: number } | null>(null);

  // Dual-deck Equal-Power crossfade & fallback fade-in animation refs (timer-based so background tabs keep fading)
  const crossfadeTimerRef = useRef<number | null>(null);
  const crossfadeOutgoingDeckRef = useRef<HTMLAudioElement | null>(null);
  const crossfadePendingRef = useRef<boolean>(false);
  const dualDeckBlockedRef = useRef<boolean>(false);
  const fadeInTimerRef = useRef<number | null>(null);
  const [standbyReadyTick, setStandbyReadyTick] = useState(0);

  // Radio cue-in / cue-out silence cache (populated from Track metadata or lazily via /api/tracks/{id}/cue-points)
  const cuePointsRef = useRef<Map<number, { intro_start_sec: number; outro_start_sec: number | null }>>(new Map());
  const cueFetchInFlightRef = useRef<Set<number>>(new Set());
  const autoplayPrefetchedForRef = useRef<number | null>(null);

  const setDeckARef = useCallback((el: HTMLAudioElement | null) => {
    deckARef.current = el;
    if (activeDeckRef.current === 'A') {
      audioRef.current = el;
    }
  }, []);

  const setDeckBRef = useCallback((el: HTMLAudioElement | null) => {
    deckBRef.current = el;
    if (activeDeckRef.current === 'B') {
      audioRef.current = el;
    }
  }, []);

  const getStandbyDeck = (): { id: 'A' | 'B'; el: HTMLAudioElement | null } => {
    const id = activeDeckRef.current === 'A' ? 'B' : 'A';
    return { id, el: id === 'A' ? deckARef.current : deckBRef.current };
  };

  // Sleep Timer state (smooth 12s fade-out)
  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepEndTime, setSleepEndTime] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const sleepFadeFactorRef = useRef<number>(1);

  // Listen Together state
  const [togetherSession, setTogetherSession] = useState<ActiveTogetherState | null>(null);
  const sendHostStateRef = useRef<(() => void) | null>(null);
  const [activeDeckId, setActiveDeckId] = useState<'A' | 'B'>('A');
  const lastTimeSyncRef = useRef<number>(0);

  // Seamless network-drop / stalled / error auto-recovery refs
  const lastKnownPosRef = useRef<number>(0);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const retryCountRef = useRef<number>(0);
  const retryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);

  const {
    currentTrack,
    queue,
    queueIndex,
    manualQueueCount,
    isPlaying,
    volume,
    currentTime,
    duration,
    isShuffle,
    upcomingShuffleIndex,
    repeatMode,
    crossfadeDuration,
    isDjEnabled,
    djFrequency,
    tracksPlayedCount,
    eqEnabled,
    eqBands,
    normalizeVolume,
    studioMode,
    dataSaver,
    seekRequestTime,
    clearSeekRequest,
    setIsPlaying,
    playNext,
    playPrevious,
    setCurrentTime,
    setDuration,
  } = usePlayerStore();

  // Apply 5-band Equalizer & ReplayGain ONLY when user actively enables EQ or ReplayGain (skipped in Flight Mode)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      const needsWebAudio = !flightMode && (eqEnabled || normalizeVolume);
      if (needsWebAudio && isPlaying) {
        ensureAudioGraph(audio, eqEnabled, eqBands, normalizeVolume);
        if (audio.__audioContext && audio.__audioContext.state === 'suspended') {
          audio.__audioContext.resume().catch(() => {});
        }
      } else if (audio.__audioContext) {
        applyAudioProcessing(audio, eqEnabled, eqBands, normalizeVolume);
        if (audio.__audioContext.state === 'suspended' && isPlaying) {
          audio.__audioContext.resume().catch(() => {});
        }
      }
    } catch {
      // ignore CORS/init warnings on external radio streams
    }
  }, [isPlaying, eqEnabled, eqBands, normalizeVolume, flightMode, activeDeckId]);

  // Handle click-to-seek requests from LyricsModal
  useEffect(() => {
    if (seekRequestTime !== null && audioRef.current) {
      audioRef.current.currentTime = seekRequestTime;
      setCurrentTime(seekRequestTime);
      clearSeekRequest();
    }
  }, [seekRequestTime, setCurrentTime, clearSeekRequest]);

  const buildStreamUrl = (track: Track): string => {
    if (track.file_path.startsWith('http')) {
      return flightMode ? '' : track.file_path;
    }
    if (flightMode) return '';
    const { isMobile } = detectPlatform();
    const useMobileStream = dataSaver || (isMobile && !studioMode);
    return useMobileStream
      ? `/api/stream/${track.id}?quality=mobile`
      : `/api/stream/${track.id}`;
  };

  const getTrackCuePoints = (track: Track | null | undefined): { intro_start_sec: number; outro_start_sec: number | null } => {
    if (!track) return { intro_start_sec: 0, outro_start_sec: null };
    const cached = cuePointsRef.current.get(track.id);
    if (cached) return cached;
    return {
      intro_start_sec: typeof track.intro_start_sec === 'number' && Number.isFinite(track.intro_start_sec)
        ? Math.max(0, Math.min(15, track.intro_start_sec))
        : 0,
      outro_start_sec: typeof track.outro_start_sec === 'number' && Number.isFinite(track.outro_start_sec)
        ? track.outro_start_sec
        : null,
    };
  };

  const ensureTrackCuePoints = (track: Track | null | undefined) => {
    if (!track || flightMode || isVirtualRadioTrack(track) || track.file_path.startsWith('http')) return;
    if (cuePointsRef.current.has(track.id)) return;
    if (typeof track.intro_start_sec === 'number' && typeof track.outro_start_sec === 'number') {
      cuePointsRef.current.set(track.id, {
        intro_start_sec: Math.max(0, Math.min(15, track.intro_start_sec)),
        outro_start_sec: track.outro_start_sec,
      });
      return;
    }
    if (cueFetchInFlightRef.current.has(track.id)) return;
    cueFetchInFlightRef.current.add(track.id);
    axios
      .get(`/api/tracks/${track.id}/cue-points`, { withCredentials: true })
      .then((res) => {
        const intro = typeof res.data?.intro_start_sec === 'number' && Number.isFinite(res.data.intro_start_sec)
          ? Math.max(0, Math.min(15, res.data.intro_start_sec))
          : 0;
        const outro = typeof res.data?.outro_start_sec === 'number' && Number.isFinite(res.data.outro_start_sec)
          ? res.data.outro_start_sec
          : null;
        cuePointsRef.current.set(track.id, { intro_start_sec: intro, outro_start_sec: outro });

        // If this track is already warmed up on standby deck, pre-seek it to intro_start_sec
        const standby = getStandbyDeck().el;
        if (
          standby &&
          standby.paused &&
          standby !== crossfadeOutgoingDeckRef.current &&
          preloadedTrackRef.current?.trackId === track.id &&
          intro > 0.25 &&
          standby.readyState >= 1
        ) {
          try {
            if (standby.currentTime < intro - 0.15) {
              standby.currentTime = intro;
            }
          } catch {
            // ignore if not seekable yet
          }
        }
      })
      .catch(() => {
        // ignore transient cue-point fetch error
      })
      .finally(() => {
        cueFetchInFlightRef.current.delete(track.id);
      });
  };

  const cancelActiveCrossfade = () => {
    crossfadePendingRef.current = false;
    if (crossfadeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }
    if (fadeInTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(fadeInTimerRef.current);
      fadeInTimerRef.current = null;
    }
    const outgoing = crossfadeOutgoingDeckRef.current;
    if (outgoing) {
      outgoing.pause();
      try {
        outgoing.currentTime = 0;
      } catch {
        // ignore if media not seekable
      }
      outgoing.volume = usePlayerStore.getState().volume;
      crossfadeOutgoingDeckRef.current = null;
      setStandbyReadyTick((v) => v + 1);
    }
  };

  useEffect(() => {
    return () => {
      cancelActiveCrossfade();
    };
  }, []);

  const startGentleFadeIn = (el: HTMLAudioElement, durationMs = 900) => {
    if (fadeInTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(fadeInTimerRef.current);
      fadeInTimerRef.current = null;
    }
    const st = usePlayerStore.getState();
    const targetVol = Math.max(
      0,
      Math.min(1, (isDuckingRef.current ? st.volume * 0.3 : st.volume) * sleepFadeFactorRef.current)
    );
    if (typeof window === 'undefined' || isIOSDevice() || durationMs <= 0) {
      el.volume = targetVol;
      return;
    }

    el.volume = 0;
    const startMs = performance.now();
    fadeInTimerRef.current = window.setInterval(() => {
      if (audioRef.current !== el || !usePlayerStore.getState().isPlaying) {
        if (fadeInTimerRef.current !== null) {
          window.clearInterval(fadeInTimerRef.current);
          fadeInTimerRef.current = null;
        }
        return;
      }
      const t = Math.min(1, (performance.now() - startMs) / durationMs);
      const latestVol = usePlayerStore.getState().volume;
      const baseVol = (isDuckingRef.current ? latestVol * 0.3 : latestVol) * sleepFadeFactorRef.current;
      // Equal-power fade-in curve sin(pi/2 * t)
      el.volume = Math.max(0, Math.min(1, baseVol * Math.sin((Math.PI / 2) * t)));
      if (t >= 1) {
        el.volume = Math.max(0, Math.min(1, baseVol));
        if (fadeInTimerRef.current !== null) {
          window.clearInterval(fadeInTimerRef.current);
          fadeInTimerRef.current = null;
        }
      }
    }, 33);
  };

  const applyAudioSource = (
    trackId: number,
    url: string,
    autoPlay: boolean,
    gentleFadeIn = false,
    startOffsetSec = 0
  ) => {
    cancelActiveCrossfade();
    const audio = audioRef.current;
    const prev = loadedSourceRef.current;
    const changed = !prev || prev.trackId !== trackId || prev.url !== url;
    loadedSourceRef.current = { trackId, url };
    setAudioSrc(url);

    if (!audio) return;

    if (!url) {
      if (audio.getAttribute('src')) {
        audio.removeAttribute('src');
        audio.load();
      }
      return;
    }

    const safeStart = !isIOSDevice() && startOffsetSec > 0.25 ? startOffsetSec : 0;
    const srcChanged = changed || audio.getAttribute('src') !== url;
    if (srcChanged) {
      audio.src = url;
      if (isIOSDevice()) {
        // iOS Safari / WKWebView requires an explicit load() before play() when reusing an ended <audio> element
        audio.load();
      }
      if (safeStart > 0) {
        const seekOnMeta = () => {
          audio.removeEventListener('loadedmetadata', seekOnMeta);
          if (loadedSourceRef.current?.trackId === trackId && audioRef.current === audio) {
            try {
              if (audio.currentTime < safeStart - 0.15) {
                audio.currentTime = safeStart;
              }
            } catch {
              // ignore if not seekable
            }
          }
        };
        audio.addEventListener('loadedmetadata', seekOnMeta, { once: true });
      }
      if (safeStart > 0 && audio.readyState >= 1) {
        try {
          audio.currentTime = safeStart;
        } catch {
          // will be applied once loadedmetadata fires
        }
      }
    }

    if (autoPlay) {
      if (audio.__audioContext && audio.__audioContext.state === 'suspended') {
        audio.__audioContext.resume().catch(() => {});
      }
      const latestVol = usePlayerStore.getState().volume;
      const baseVol = isDuckingRef.current ? latestVol * 0.3 : latestVol;
      if (gentleFadeIn && !isIOSDevice()) {
        startGentleFadeIn(audio, 900);
      } else if (!isIOSDevice()) {
        audio.volume = Math.max(0, Math.min(1, baseVol * sleepFadeFactorRef.current));
      }

      const attemptPlay = (retriesLeft: number) => {
        audio.play().catch((err: any) => {
          if (loadedSourceRef.current?.trackId !== trackId || audioRef.current !== audio) return;
          if (!usePlayerStore.getState().isPlaying) return;

          if (err?.name === 'AbortError') {
            if (retriesLeft > 0 && audio.paused) {
              // On iOS Safari, 'canplay' never fires while paused; use a short timer + loadedmetadata/canplay race
              let retried = false;
              const retryOnce = () => {
                if (retried) return;
                retried = true;
                audio.removeEventListener('canplay', retryOnce);
                audio.removeEventListener('loadedmetadata', retryOnce);
                window.clearTimeout(timer);
                if (
                  loadedSourceRef.current?.trackId === trackId &&
                  audioRef.current === audio &&
                  usePlayerStore.getState().isPlaying &&
                  audio.paused
                ) {
                  attemptPlay(retriesLeft - 1);
                }
              };
              const timer = window.setTimeout(retryOnce, 180);
              audio.addEventListener('canplay', retryOnce, { once: true });
              audio.addEventListener('loadedmetadata', retryOnce, { once: true });
            }
            return;
          }

          console.error('Audio playback error:', err);
          if (err?.name === 'NotAllowedError') {
            if (retriesLeft > 0 && srcChanged) {
              let retried = false;
              const retryOnce = () => {
                if (retried) return;
                retried = true;
                audio.removeEventListener('canplay', retryOnce);
                audio.removeEventListener('loadedmetadata', retryOnce);
                window.clearTimeout(timer);
                if (
                  loadedSourceRef.current?.trackId === trackId &&
                  audioRef.current === audio &&
                  usePlayerStore.getState().isPlaying &&
                  audio.paused
                ) {
                  attemptPlay(retriesLeft - 1);
                }
              };
              const timer = window.setTimeout(retryOnce, 220);
              audio.addEventListener('canplay', retryOnce, { once: true });
              audio.addEventListener('loadedmetadata', retryOnce, { once: true });
            } else {
              usePlayerStore.getState().setIsPlaying(false);
            }
          } else {
            scheduleRecovery('error');
          }
        });
      };

      attemptPlay(2);
    }
  };

  // Deterministic upcoming track (consistent across UI preview, preloading, crossfade & Shuffle)
  const upcomingIndex = resolveUpcomingIndex(
    queue,
    queueIndex,
    isShuffle,
    repeatMode,
    upcomingShuffleIndex,
    currentTrack,
    manualQueueCount
  );
  const upcomingTrack: Track | null =
    upcomingIndex >= 0 && upcomingIndex < queue.length ? queue[upcomingIndex] : null;

  // Lazily ensure radio cue points (intro/outro silence points) for current & upcoming tracks
  useEffect(() => {
    ensureTrackCuePoints(currentTrack);
    if (upcomingTrack && upcomingTrack.id !== currentTrack?.id) {
      ensureTrackCuePoints(upcomingTrack);
    }
  }, [currentTrack?.id, upcomingTrack?.id, flightMode]);

  // Gapless preloading: pre-resolve next track URL & warm up Standby Deck for Dual-Deck Equal-Power Crossfade
  useEffect(() => {
    const { isMobile } = detectPlatform();
    const disableDualDeck = isIOSDevice() || isSafariBrowser() || dualDeckBlockedRef.current;
    const nextTrack = upcomingTrack && upcomingTrack.id !== currentTrack?.id ? upcomingTrack : null;

    const warmStandbyDeck = (url: string, allowWarm: boolean, trackForCue?: Track | null) => {
      const standby = getStandbyDeck().el;
      if (!standby || standby === crossfadeOutgoingDeckRef.current) return;
      if (!url || !allowWarm) {
        if (standby.paused && standby.getAttribute('src')) {
          standby.removeAttribute('src');
          standby.load();
        }
        return;
      }
      const cueIntro = getTrackCuePoints(trackForCue).intro_start_sec;
      if (standby.paused && standby.getAttribute('src') !== url) {
        standby.src = url;
        standby.preload = 'auto';
        if (cueIntro > 0.25) {
          const onMeta = () => {
            standby.removeEventListener('loadedmetadata', onMeta);
            if (standby.paused && standby.getAttribute('src') === url) {
              try {
                standby.currentTime = cueIntro;
              } catch {
                // ignore
              }
            }
          };
          standby.addEventListener('loadedmetadata', onMeta, { once: true });
        }
        standby.load();
      } else if (standby.paused && cueIntro > 0.25 && standby.readyState >= 1 && standby.currentTime < cueIntro - 0.15) {
        try {
          standby.currentTime = cueIntro;
        } catch {
          // ignore
        }
      }
    };

    if (!nextTrack || isVirtualRadioTrack(nextTrack)) {
      preloadedTrackRef.current = null;
      setPreloadSrc('');
      warmStandbyDeck('', false);
      return;
    }

    if (nextTrack.file_path.startsWith('http')) {
      const url = flightMode ? '' : nextTrack.file_path;
      preloadedTrackRef.current = url ? { trackId: nextTrack.id, url } : null;
      setPreloadSrc('');
      warmStandbyDeck('', false);
      return;
    }

    const streamUrl = buildStreamUrl(nextTrack);
    let allowNetworkPreload = !flightMode;
    if (isMobile) {
      if (dataSaver) {
        allowNetworkPreload = false;
      } else {
        const conn = (navigator as any)?.connection || (navigator as any)?.mozConnection || (navigator as any)?.webkitConnection;
        if (conn) {
          const isCellular = conn.type === 'cellular';
          const isSlow = conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g';
          if (conn.saveData || isCellular || isSlow) {
            allowNetworkPreload = false;
          }
        }
      }
    }

    if (!isTrackDownloadedOffline(nextTrack.id)) {
      preloadedTrackRef.current = streamUrl ? { trackId: nextTrack.id, url: streamUrl } : null;
      // On Safari / iOS, avoid warming a second <audio> element that competes with Deck A's media session
      setPreloadSrc('');
      warmStandbyDeck(streamUrl, allowNetworkPreload && !disableDualDeck, nextTrack);
      return;
    }

    // Track is saved offline: pre-resolve blob URL synchronously-ready for next transition (even in flight/data-saver mode)
    let cancelled = false;
    getOfflineAudioSource(nextTrack.id)
      .then((offlineUrl) => {
        if (cancelled) {
          if (offlineUrl && offlineUrl.startsWith('blob:')) {
            try { URL.revokeObjectURL(offlineUrl); } catch { /* ignore */ }
          }
          return;
        }
        registerBlobUrl(offlineUrl);
        const resolved = offlineUrl || streamUrl;
        preloadedTrackRef.current = resolved ? { trackId: nextTrack.id, url: resolved } : null;
        setPreloadSrc('');
        warmStandbyDeck(resolved, (Boolean(offlineUrl) || allowNetworkPreload) && !disableDualDeck, nextTrack);
        revokeUnusedBlobUrls();
      })
      .catch(() => {
        if (cancelled) return;
        preloadedTrackRef.current = streamUrl ? { trackId: nextTrack.id, url: streamUrl } : null;
        setPreloadSrc('');
        warmStandbyDeck(streamUrl, allowNetworkPreload && !disableDualDeck, nextTrack);
      });
    return () => {
      cancelled = true;
    };
  }, [upcomingTrack?.id, currentTrack?.id, flightMode, dataSaver, studioMode, standbyReadyTick]);

  // Resolve offline blob URL or standard/128k stream URL (synchronously whenever possible)
  useEffect(() => {
    if (!currentTrack) {
      cancelActiveCrossfade();
      loadedSourceRef.current = null;
      setAudioSrc('');
      for (const el of [deckARef.current, deckBRef.current]) {
        if (el && el.getAttribute('src')) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
      }
      revokeUnusedBlobUrls();
      return;
    }

    const shouldPlay = usePlayerStore.getState().isPlaying;
    const expectedStreamUrl = buildStreamUrl(currentTrack);

    // If handleTrackEnded already synchronously loaded this exact track, keep its active playback intact
    if (loadedSourceRef.current?.trackId === currentTrack.id) {
      const currentUrl = loadedSourceRef.current.url;
      const isBlob = currentUrl.startsWith('blob:');
      if ((isBlob && isTrackDownloadedOffline(currentTrack.id)) || (!isBlob && currentUrl === expectedStreamUrl)) {
        return;
      }
    }

    if (currentTrack.file_path.startsWith('http')) {
      applyAudioSource(currentTrack.id, expectedStreamUrl, shouldPlay);
      return;
    }

    // Fast path: preloaded URL already resolved for this track
    if (preloadedTrackRef.current?.trackId === currentTrack.id && preloadedTrackRef.current.url) {
      const preUrl = preloadedTrackRef.current.url;
      if (preUrl.startsWith('blob:') || preUrl === expectedStreamUrl) {
        applyAudioSource(currentTrack.id, preUrl, shouldPlay);
        return;
      }
    }

    // Fast synchronous path: track is not downloaded offline -> set stream URL immediately (no Promise delay)
    if (!isTrackDownloadedOffline(currentTrack.id)) {
      applyAudioSource(currentTrack.id, expectedStreamUrl, shouldPlay);
      return;
    }

    let isMounted = true;
    getOfflineAudioSource(currentTrack.id).then((blobUrl) => {
      if (!isMounted) {
        if (blobUrl && blobUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
        }
        return;
      }
      const latest = usePlayerStore.getState();
      if (latest.currentTrack?.id !== currentTrack.id) {
        if (blobUrl && blobUrl.startsWith('blob:')) {
          try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
        }
        return;
      }
      registerBlobUrl(blobUrl);
      applyAudioSource(currentTrack.id, blobUrl || expectedStreamUrl, latest.isPlaying);
      revokeUnusedBlobUrls();
    });

    return () => {
      isMounted = false;
    };
  }, [currentTrack, dataSaver, studioMode, flightMode]);

  // Reset recovery state whenever track changes
  useEffect(() => {
    lastKnownPosRef.current = 0;
    pendingResumeTimeRef.current = null;
    retryCountRef.current = 0;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, [currentTrack?.id]);

  const scheduleRecovery = (reason: 'error' | 'stalled' | 'online') => {
    if (typeof window === 'undefined') return;
    const store = usePlayerStore.getState();
    const audio = audioRef.current;
    const activeUrl = loadedSourceRef.current?.url || audioSrc;
    if (!store.isPlaying || !audio || !activeUrl || flightMode) return;
    if (reason !== 'online' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Wait for browser 'online' event instead of burning retries while offline
      return;
    }

    const currentTr = store.currentTrack;
    const isLiveStream = Boolean(
      currentTr && (isVirtualRadioTrack(currentTr) || currentTr.file_path.startsWith('http'))
    );
    const MAX_RETRIES = 6;
    if (reason === 'online') {
      retryCountRef.current = 0;
    }
    if (!isLiveStream && retryCountRef.current >= MAX_RETRIES) return;

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    const backoffSchedule = isLiveStream
      ? [1000, 2000, 4000, 8000, 15000, 30000]
      : [1000, 2000, 3000, 5000, 8000, 12000];
    const delayMs = reason === 'online' ? 350 : backoffSchedule[Math.min(retryCountRef.current, backoffSchedule.length - 1)];
    retryCountRef.current += 1;

    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      const latestStore = usePlayerStore.getState();
      const el = audioRef.current;
      if (!latestStore.isPlaying || !el) return;

      // If stalled already resolved itself, skip reload
      if (reason === 'stalled' && el.readyState >= 3 && !el.paused) {
        retryCountRef.current = 0;
        return;
      }

      const track = latestStore.currentTrack;
      const isLiveRadio = Boolean(track && (isVirtualRadioTrack(track) || track.file_path.startsWith('http')));
      const resumeAt = Math.max(el.currentTime || 0, lastKnownPosRef.current || 0);
      pendingResumeTimeRef.current = !isLiveRadio && resumeAt > 0.5 ? resumeAt : null;

      try {
        if (isLiveRadio && el.src && /[?&]_t=\d+/.test(el.src)) {
          el.src = el.src.replace(/([?&]_t=)\d+/, `$1${Date.now()}`);
        }
        el.load();
        el.play().catch((err: any) => {
          if (err?.name === 'AbortError') return;
          if (err?.name === 'NotAllowedError') {
            latestStore.setIsPlaying(false);
          } else if (isLiveRadio) {
            scheduleRecovery('error');
          }
        });
      } catch {
        if (isLiveRadio) {
          scheduleRecovery('error');
        }
      }
    }, delayMs);
  };

  // Auto-resume immediately when network connectivity returns (e.g. Wi-Fi <-> 5G or tunnel exit)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      const store = usePlayerStore.getState();
      const el = audioRef.current;
      if (!store.isPlaying || !el || !audioSrc || flightMode) return;
      if (el.error || el.paused || el.readyState < 3) {
        scheduleRecovery('online');
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };
  }, [audioSrc, flightMode]);

  // Control playback when isPlaying changes (only when audioRef actually holds currentTrack's URL)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    const loaded = loadedSourceRef.current;
    if (!loaded || loaded.trackId !== currentTrack.id || !loaded.url) return;

    if (isPlaying) {
      if (audio.__audioContext && audio.__audioContext.state === 'suspended') {
        audio.__audioContext.resume().catch(() => {});
      }
      if (audio.paused) {
        audio.play().catch((err: any) => {
          if (err?.name === 'AbortError') return;
          console.error('Audio playback error:', err);
          if (err?.name === 'NotAllowedError') {
            setIsPlaying(false);
          } else {
            scheduleRecovery('error');
          }
        });
      }
    } else {
      cancelActiveCrossfade();
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      audio.pause();
    }
  }, [currentTrack?.id, isPlaying, audioSrc, setIsPlaying]);

  // Control volume & ducking & sleep fade
  useEffect(() => {
    isDuckingRef.current = isDucking;
    if (audioRef.current && crossfadeTimerRef.current === null && fadeInTimerRef.current === null) {
      const base = isDucking ? volume * 0.3 : volume;
      audioRef.current.volume = Math.max(0, Math.min(1, base * sleepFadeFactorRef.current));
    }
  }, [volume, isDucking]);

  // Sleep Timer countdown + smooth 12-second fade-out
  useEffect(() => {
    if (sleepMode !== 'minutes' || !sleepEndTime) {
      sleepFadeFactorRef.current = 1;
      setSleepRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepEndTime - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        sleepFadeFactorRef.current = 1;
        setIsPlaying(false);
        setSleepMode('off');
        setSleepEndTime(null);
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.volume = volume;
        }
        return;
      }
      if (rem <= 12) {
        const factor = Math.max(0.02, Math.pow(rem / 12, 1.5));
        sleepFadeFactorRef.current = factor;
        if (audioRef.current && !isDucking) {
          audioRef.current.volume = Math.max(0, Math.min(1, volume * factor));
        }
      } else {
        sleepFadeFactorRef.current = 1;
      }
    };
    tick();
    const iv = setInterval(tick, 500);
    return () => clearInterval(iv);
  }, [sleepMode, sleepEndTime, volume, isDucking, setIsPlaying]);

  // Listen Together (Stage A): WebSocket clock-sync + smooth playbackRate drift correction (with HTTP fallback)
  useEffect(() => {
    if (!togetherSession || flightMode) {
      if (audioRef.current && audioRef.current.playbackRate !== 1.0) {
        audioRef.current.playbackRate = 1.0;
      }
      return;
    }

    const code = togetherSession.code;
    const role = togetherSession.role;
    let closed = false;
    let ws: WebSocket | null = null;
    let wsConnected = false;
    let clockOffsetMs = 0; // server_ms - local_ms
    let latestRttMs: number | null = null;
    const offsetSamples: number[] = [];
    let deviceLatencyMs = readDeviceLatencyMs();
    let latestHostSnapshot: {
      track?: any;
      is_playing: boolean;
      position: number;
      server_time_ms: number;
    } | null = null;

    const onLatencyChange = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      if (typeof detail === 'number' && Number.isFinite(detail)) {
        deviceLatencyMs = detail;
      } else {
        deviceLatencyMs = readDeviceLatencyMs();
      }
    };
    window.addEventListener('miamusica:device-latency-changed', onLatencyChange);

    const applyRemoteCommands = (cmds: any[]) => {
      if (!Array.isArray(cmds) || cmds.length === 0) return;
      const store = usePlayerStore.getState();
      for (const cmd of cmds) {
        if (cmd.action === 'play') store.setIsPlaying(true);
        else if (cmd.action === 'pause') store.setIsPlaying(false);
        else if (cmd.action === 'toggle') store.togglePlay();
        else if (cmd.action === 'next') store.playNext();
        else if (cmd.action === 'prev') store.playPrevious();
      }
    };

    const applyListenerSync = () => {
      const snap = latestHostSnapshot;
      const audio = audioRef.current;
      if (!snap || !audio) return;

      const store = usePlayerStore.getState();
      if (snap.track && store.currentTrack?.id !== snap.track.id) {
        store.playTrack(snap.track, [snap.track]);
      }
      if (Boolean(snap.is_playing) !== store.isPlaying) {
        store.setIsPlaying(Boolean(snap.is_playing));
      }

      const nowServerMs = Date.now() + clockOffsetMs;
      const elapsedSec = snap.is_playing ? Math.max(0, (nowServerMs - snap.server_time_ms) / 1000) : 0;
      const expectedPos = Math.max(0, snap.position + elapsedSec + deviceLatencyMs / 1000);
      const driftSec = expectedPos - audio.currentTime; // > 0 means listener is behind
      const absDrift = Math.abs(driftSec);
      const driftMs = Math.round(driftSec * 1000);

      setTogetherSession((prev) =>
        prev
          ? {
              ...prev,
              transport: wsConnected ? 'ws' : 'http',
              rttMs: latestRttMs,
              driftMs,
            }
          : null
      );

      if (!snap.is_playing) {
        if (audio.playbackRate !== 1.0) audio.playbackRate = 1.0;
        if (absDrift > 0.35) {
          audio.currentTime = expectedPos;
          setCurrentTime(expectedPos);
        }
        return;
      }

      if (absDrift > 0.25) {
        // Large drift: hard seek & normalize speed
        audio.playbackRate = 1.0;
        audio.currentTime = expectedPos;
        setCurrentTime(expectedPos);
      } else if (absDrift >= 0.025) {
        // Fine drift (25-250ms): imperceptible playbackRate catch-up (no audio glitch/jump)
        const rate = Math.max(0.992, Math.min(1.008, 1.0 + driftSec * 0.04));
        if (Math.abs(audio.playbackRate - rate) > 0.0005) {
          audio.playbackRate = rate;
        }
      } else if (audio.playbackRate !== 1.0) {
        // Locked within ±25ms
        audio.playbackRate = 1.0;
      }
    };

    const sendHostState = async () => {
      const st = usePlayerStore.getState();
      const payload = {
        track_id: st.currentTrack && !isVirtualRadioTrack(st.currentTrack) ? st.currentTrack.id : null,
        is_playing: st.isPlaying,
        position: audioRef.current ? audioRef.current.currentTime : st.currentTime,
      };
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'host_state', ...payload }));
        return;
      }
      try {
        const res = await axios.post(`/api/together/sessions/${code}/state`, payload, {
          withCredentials: true,
        });
        if (res.data?.listeners) {
          setTogetherSession((prev) =>
            prev ? { ...prev, listeners: res.data.listeners, transport: 'http', rttMs: latestRttMs } : null
          );
        }
        applyRemoteCommands(res.data?.pending_commands || []);
      } catch {
        // ignore transient sync error
      }
    };

    const sendPingBurst = () => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      for (let i = 0; i < 5; i++) {
        setTimeout(() => {
          if (!closed && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', client_ts: Date.now() }));
          }
        }, i * 120);
      }
    };

    // Open WebSocket connection (graceful HTTP fallback if unavailable)
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/api/together/ws/${encodeURIComponent(code)}`);

      ws.onopen = () => {
        if (closed) return;
        wsConnected = true;
        setTogetherSession((prev) => (prev ? { ...prev, transport: 'ws' } : null));
        sendPingBurst();
        if (role === 'host') {
          sendHostState();
        }
      };

      ws.onmessage = (evt) => {
        if (closed) return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'pong' && typeof msg.client_ts === 'number' && typeof msg.server_ts === 'number') {
            const nowMs = Date.now();
            const rtt = Math.max(0, nowMs - msg.client_ts);
            const estimatedOffset = msg.server_ts - (msg.client_ts + rtt / 2);
            offsetSamples.push(estimatedOffset);
            if (offsetSamples.length > 9) offsetSamples.shift();
            const sorted = [...offsetSamples].sort((a, b) => a - b);
            clockOffsetMs = sorted[Math.floor(sorted.length / 2)];
            latestRttMs = Math.round(rtt);
            setTogetherSession((prev) => (prev ? { ...prev, transport: 'ws', rttMs: latestRttMs } : null));
            return;
          }
          if (msg.type === 'closed') {
            setTogetherSession(null);
            return;
          }
          if (msg.type === 'command' && role === 'host') {
            applyRemoteCommands([msg]);
            return;
          }
          if (msg.type === 'state') {
            if (Array.isArray(msg.listeners)) {
              setTogetherSession((prev) =>
                prev ? { ...prev, listeners: msg.listeners, transport: 'ws', rttMs: latestRttMs } : null
              );
            }
            if (role === 'listener') {
              latestHostSnapshot = {
                track: msg.track,
                is_playing: Boolean(msg.is_playing),
                position: typeof msg.position === 'number' ? msg.position : 0,
                server_time_ms:
                  typeof msg.server_time_ms === 'number'
                    ? msg.server_time_ms
                    : (typeof msg.server_time === 'number' ? msg.server_time * 1000 : Date.now() + clockOffsetMs),
              };
              applyListenerSync();
            }
          }
        } catch {
          // ignore malformed ws frame
        }
      };

      ws.onclose = () => {
        wsConnected = false;
        if (!closed) {
          setTogetherSession((prev) => (prev ? { ...prev, transport: 'http' } : null));
        }
      };
    } catch {
      wsConnected = false;
    }

    const pingIv = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', client_ts: Date.now() }));
      }
    }, 15000);

    if (role === 'host') {
      sendHostStateRef.current = sendHostState;
      sendHostState();
      const iv = setInterval(sendHostState, 2500);
      return () => {
        closed = true;
        sendHostStateRef.current = null;
        clearInterval(iv);
        clearInterval(pingIv);
        window.removeEventListener('miamusica:device-latency-changed', onLatencyChange);
        try {
          ws?.close();
        } catch {
          // ignore
        }
      };
    } else {
      // Listener: smooth drift correction every 1.2s + HTTP fallback poll when WS is down
      const driftIv = setInterval(() => {
        if (latestHostSnapshot) applyListenerSync();
      }, 1200);

      const fallbackPoll = async () => {
        if (wsConnected) return;
        try {
          const t0 = Date.now();
          const res = await axios.get(`/api/together/sessions/${code}/state`, {
            withCredentials: true,
          });
          const data = res.data;
          if (!data) return;
          const rtt = Date.now() - t0;
          latestRttMs = Math.round(rtt);
          if (typeof data.server_time_ms === 'number') {
            clockOffsetMs = data.server_time_ms - (t0 + rtt / 2);
          }
          setTogetherSession((prev) =>
            prev ? { ...prev, listeners: data.listeners || prev.listeners, transport: 'http', rttMs: latestRttMs } : null
          );
          latestHostSnapshot = {
            track: data.track,
            is_playing: Boolean(data.is_playing),
            position: typeof data.position === 'number' ? data.position : 0,
            server_time_ms:
              typeof data.server_time_ms === 'number'
                ? data.server_time_ms
                : Date.now() + clockOffsetMs,
          };
          applyListenerSync();
        } catch (err: any) {
          if (err?.response?.status === 404) {
            setTogetherSession(null);
          }
        }
      };
      const pollIv = setInterval(fallbackPoll, 2500);

      return () => {
        closed = true;
        sendHostStateRef.current = null;
        clearInterval(driftIv);
        clearInterval(pollIv);
        clearInterval(pingIv);
        window.removeEventListener('miamusica:device-latency-changed', onLatencyChange);
        if (audioRef.current && audioRef.current.playbackRate !== 1.0) {
          audioRef.current.playbackRate = 1.0;
        }
        try {
          ws?.close();
        } catch {
          // ignore
        }
      };
    }
  }, [togetherSession?.code, togetherSession?.role, flightMode]);

  // Broadcast host track/play-state changes over the persistent Listen Together WS without reconnecting
  useEffect(() => {
    if (togetherSession?.role === 'host' && !flightMode) {
      sendHostStateRef.current?.();
    }
  }, [togetherSession?.role, currentTrack?.id, isPlaying, flightMode]);

  // Live Now-Playing metadata polling for own 24/7 Custom Radio stations (virtual IDs 998000..998999)
  const activeCustomStationId = getCustomRadioStationId(currentTrack);
  useEffect(() => {
    if (activeCustomStationId === null || flightMode) return;
    let cancelled = false;

    const pollNowPlaying = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const latest = usePlayerStore.getState().currentTrack;
      if (!latest || getCustomRadioStationId(latest) !== activeCustomStationId) return;

      let tokenParam = '';
      try {
        if (latest.file_path) {
          const parsed = new URL(latest.file_path, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
          const tok = parsed.searchParams.get('token');
          if (tok) tokenParam = `?token=${encodeURIComponent(tok)}`;
        }
      } catch {
        // ignore URL parse error; fall back to cookie auth
      }

      try {
        const res = await axios.get(`/api/custom-radios/${activeCustomStationId}/now-playing${tokenParam}`, {
          withCredentials: true,
        });
        if (cancelled) return;
        const data = res.data;
        if (!data) return;

        const stationName = data.station_name || 'MiaMusica 24/7';
        const np = data.now_playing;
        const nextTitle = np?.title ? `${stationName} · ${np.title}` : stationName;
        const nextArtist = np?.artist ? `${np.artist} (24/7 Live)` : 'MiaMusica 24/7 Live-Radio';
        const nextCover = np?.cover_path || latest.cover_path;

        if (
          latest.title !== nextTitle ||
          latest.artist !== nextArtist ||
          (nextCover && latest.cover_path !== nextCover)
        ) {
          usePlayerStore.getState().updateCurrentTrack({
            title: nextTitle,
            artist: nextArtist,
            ...(nextCover ? { cover_path: nextCover } : {}),
          });
        }
      } catch {
        // ignore transient polling error; retry on next tick
      }
    };

    pollNowPlaying();
    const iv = window.setInterval(pollNowPlaying, 10000);
    const onVisibility = () => {
      if (!document.hidden) pollNowPlaying();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeCustomStationId, flightMode]);

  // Setup MediaSession API for lockscreen controls
  useEffect(() => {
    if ('mediaSession' in navigator && currentTrack) {
      const coverUrl = resolveMediaSessionArtworkUrl(currentTrack.cover_path);

      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: [{ src: coverUrl, sizes: '512x512' }],
      });

      const syncPlayAfterStoreStep = (prevId: number | null) => {
        const nextSt = usePlayerStore.getState();
        const nextTr = nextSt.currentTrack;
        if (!nextSt.isPlaying || !nextTr || nextTr.id === prevId) return;
        const preloaded = preloadedTrackRef.current;
        let syncUrl = '';
        if (preloaded && preloaded.trackId === nextTr.id && preloaded.url) {
          syncUrl = preloaded.url;
        } else if (nextTr.file_path.startsWith('http') || !isTrackDownloadedOffline(nextTr.id)) {
          syncUrl = buildStreamUrl(nextTr);
        }
        if (syncUrl) {
          applyAudioSource(nextTr.id, syncUrl, true, false, 0);
        }
      };

      navigator.mediaSession.setActionHandler('play', () => setIsPlaying(true));
      navigator.mediaSession.setActionHandler('pause', () => setIsPlaying(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        const prevId = usePlayerStore.getState().currentTrack?.id ?? null;
        playPrevious();
        syncPlayAfterStoreStep(prevId);
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        const prevId = usePlayerStore.getState().currentTrack?.id ?? null;
        playNext();
        syncPlayAfterStoreStep(prevId);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined && audioRef.current) {
          audioRef.current.currentTime = details.seekTime;
          setCurrentTime(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        if (audioRef.current) {
          const next = Math.max(0, audioRef.current.currentTime - (details.seekOffset || 10));
          audioRef.current.currentTime = next;
          setCurrentTime(next);
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        if (audioRef.current) {
          const next = Math.min(duration || 0, audioRef.current.currentTime + (details.seekOffset || 10));
          audioRef.current.currentTime = next;
          setCurrentTime(next);
        }
      });
    }
  }, [currentTrack, setIsPlaying, playPrevious, playNext, setCurrentTime, duration]);

  // Keep Lockscreen / CarPlay playback position & state synced without 4x/sec spam
  useEffect(() => {
    if ('mediaSession' in navigator && currentTrack) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      const pos = audioRef.current ? audioRef.current.currentTime : 0;
      if (typeof navigator.mediaSession.setPositionState === 'function' && duration > 0 && pos <= duration) {
        try {
          navigator.mediaSession.setPositionState({
            duration,
            playbackRate: 1,
            position: pos,
          });
        } catch {
          // ignore transient position mismatch
        }
      }
    }
  }, [isPlaying, duration, currentTrack, seekRequestTime]);

  const handleTrackEnded = () => {
    const storeBefore = usePlayerStore.getState();
    const activeTrack = storeBefore.currentTrack;

    // Guard against duplicate triggers (e.g. Sweet Fades + native ended firing back-to-back)
    if (activeTrack) {
      const now = Date.now();
      const last = lastEndedTriggerRef.current;
      if (last && last.trackId === activeTrack.id && now - last.at < 800) {
        return;
      }
      lastEndedTriggerRef.current = { trackId: activeTrack.id, at: now };
    }

    // 24/7 live radio streams can receive a clean EOF on backend restart — auto-reconnect instead of stopping
    if (
      activeTrack &&
      isVirtualRadioTrack(activeTrack) &&
      !flightMode &&
      sleepMode === 'off' &&
      storeBefore.isPlaying
    ) {
      scheduleRecovery('error');
      return;
    }

    const isNaturalEnd = Boolean(
      audioRef.current?.ended ||
        (audioRef.current &&
          Number.isFinite(audioRef.current.duration) &&
          audioRef.current.duration > 0 &&
          audioRef.current.currentTime >= audioRef.current.duration - 1.5)
    );
    storeBefore.reportPlaybackEnded(isNaturalEnd);

    if (sleepMode === 'track') {
      sleepFadeFactorRef.current = 1;
      setSleepMode('off');
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.volume = volume;
      return;
    }

    if (sleepMode === 'album') {
      const nextIdx =
        storeBefore.queueIndex + 1 < storeBefore.queue.length
          ? storeBefore.queueIndex + 1
          : storeBefore.repeatMode === 'all'
            ? 0
            : -1;
      const upcoming = nextIdx >= 0 ? storeBefore.queue[nextIdx] : null;
      const curAlbum = (activeTrack?.album || '').trim().toLowerCase();
      const nextAlbum = (upcoming?.album || '').trim().toLowerCase();
      if (!upcoming || curAlbum !== nextAlbum) {
        sleepFadeFactorRef.current = 1;
        setSleepMode('off');
        setIsPlaying(false);
        if (audioRef.current) audioRef.current.volume = volume;
        return;
      }
    }

    // Advance queue synchronously in Zustand store
    const prevTrackId = activeTrack?.id ?? null;
    playNext();

    const nextState = usePlayerStore.getState();
    const nextTrack = nextState.currentTrack;

    // Repeat One: same track stays selected -> restart audio synchronously inside ended event
    if (storeBefore.repeatMode === 'one' && nextTrack && nextTrack.id === prevTrackId) {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        const baseVol = isDucking ? volume * 0.3 : volume;
        audioRef.current.volume = Math.max(0, Math.min(1, baseVol * sleepFadeFactorRef.current));
        audioRef.current.play().catch((err: any) => {
          if (err?.name === 'AbortError') return;
          if (err?.name === 'NotAllowedError') {
            usePlayerStore.getState().setIsPlaying(false);
          } else {
            scheduleRecovery('error');
          }
        });
      }
      return;
    }

    if (
      !flightMode &&
      !isIOSDevice() &&
      isDjEnabled &&
      nextTrack &&
      nextTrack.id !== prevTrackId &&
      nextState.tracksPlayedCount > 0 &&
      nextState.tracksPlayedCount % djFrequency === 0
    ) {
      const text = generateDjIntro(nextTrack.title, nextTrack.artist, getPersonalDjNote(nextTrack.id));
      speakDjAnnouncement(
        text,
        () => {
          setIsDucking(true);
          if (audioRef.current) audioRef.current.volume = volume * 0.3;
        },
        () => {
          setIsDucking(false);
          if (audioRef.current) audioRef.current.volume = volume;
        }
      );
    }

    // Best Practice (Safari / iOS / Background Audio): start next track synchronously inside the ended handler
    // with a gentle fade-in fallback when not crossfading
    if (nextState.isPlaying && nextTrack && nextTrack.id !== prevTrackId) {
      const preloaded = preloadedTrackRef.current;
      let syncUrl = '';
      if (preloaded && preloaded.trackId === nextTrack.id && preloaded.url) {
        syncUrl = preloaded.url;
      } else if (nextTrack.file_path.startsWith('http') || !isTrackDownloadedOffline(nextTrack.id) || !flightMode) {
        syncUrl = buildStreamUrl(nextTrack);
      }

      if (syncUrl) {
        const albumFlow = isConsecutiveAlbumPair(activeTrack, nextTrack);
        const nextCueIntro = albumFlow ? 0 : getTrackCuePoints(nextTrack).intro_start_sec;
        applyAudioSource(nextTrack.id, syncUrl, true, crossfadeDuration > 0 && !albumFlow, nextCueIntro);
      }
    }
  };

  const triggerDualDeckCrossfade = (nextTrack: Track, fadeDurationSec: number, isOutroTrigger = false) => {
    const outgoingDeck = audioRef.current;
    const { id: standbyId, el: incomingDeck } = getStandbyDeck();
    if (!outgoingDeck || !incomingDeck || crossfadePendingRef.current || crossfadeTimerRef.current !== null) {
      return false;
    }

    const preloaded = preloadedTrackRef.current;
    let nextUrl = '';
    if (preloaded && preloaded.trackId === nextTrack.id && preloaded.url) {
      nextUrl = preloaded.url;
    } else if (nextTrack.file_path.startsWith('http') || !isTrackDownloadedOffline(nextTrack.id)) {
      nextUrl = buildStreamUrl(nextTrack);
    }
    if (!nextUrl) return false;

    crossfadePendingRef.current = true;
    const introStart = getTrackCuePoints(nextTrack).intro_start_sec;
    const safeIntro = introStart > 0.25 ? introStart : 0;

    if (incomingDeck.getAttribute('src') !== nextUrl) {
      incomingDeck.src = nextUrl;
    }
    if (safeIntro > 0) {
      if (incomingDeck.readyState >= 1) {
        try {
          if (Math.abs(incomingDeck.currentTime - safeIntro) > 0.2) {
            incomingDeck.currentTime = safeIntro;
          }
        } catch {
          // ignore if not yet seekable
        }
      } else {
        const seekOnMeta = () => {
          incomingDeck.removeEventListener('loadedmetadata', seekOnMeta);
          try {
            incomingDeck.currentTime = safeIntro;
          } catch {
            // ignore
          }
        };
        incomingDeck.addEventListener('loadedmetadata', seekOnMeta, { once: true });
      }
    } else {
      try {
        incomingDeck.currentTime = 0;
      } catch {
        // ignore if not yet seekable
      }
    }
    incomingDeck.volume = 0;

    const outgoingTrackId = usePlayerStore.getState().currentTrack?.id ?? null;

    incomingDeck
      .play()
      .then(() => {
        crossfadePendingRef.current = false;
        const st = usePlayerStore.getState();
        if (!st.isPlaying || st.currentTrack?.id !== outgoingTrackId || audioRef.current !== outgoingDeck) {
          incomingDeck.pause();
          return;
        }

        // Ensure intro silence skip is honored even if metadata resolved right as play() started
        if (safeIntro > 0 && incomingDeck.currentTime < safeIntro - 0.2) {
          try {
            incomingDeck.currentTime = safeIntro;
          } catch {
            // ignore
          }
        }

        // Swap active deck immediately so UI/MediaSession/controls track the incoming song
        st.reportPlaybackEnded(true);
        activeDeckRef.current = standbyId;
        audioRef.current = incomingDeck;
        setActiveDeckId(standbyId);
        if (!flightMode && (st.eqEnabled || st.normalizeVolume)) {
          try {
            ensureAudioGraph(incomingDeck, st.eqEnabled, st.eqBands, st.normalizeVolume);
            if (incomingDeck.__audioContext && incomingDeck.__audioContext.state === 'suspended') {
              incomingDeck.__audioContext.resume().catch(() => {});
            }
          } catch {
            // ignore
          }
        }
        loadedSourceRef.current = { trackId: nextTrack.id, url: nextUrl };
        setAudioSrc(nextUrl);
        if (Number.isFinite(incomingDeck.duration) && incomingDeck.duration > 0) {
          setDuration(incomingDeck.duration);
        }
        playNext();

        const afterState = usePlayerStore.getState();
        if (
          !flightMode &&
          isDjEnabled &&
          afterState.currentTrack &&
          afterState.tracksPlayedCount > 0 &&
          afterState.tracksPlayedCount % djFrequency === 0
        ) {
          const text = generateDjIntro(
            afterState.currentTrack.title,
            afterState.currentTrack.artist,
            getPersonalDjNote(afterState.currentTrack.id)
          );
          speakDjAnnouncement(
            text,
            () => setIsDucking(true),
            () => setIsDucking(false)
          );
        }

        // Broadcast-style Radio Crossfade:
        // - On quiet outro triggers, bring incoming track up quickly (~1s) while outgoing fades smoothly underneath
        //   so perceived energy never dips into dead air.
        // - On full-energy endings, use symmetric Equal-Power cos/sin crossfade.
        crossfadeOutgoingDeckRef.current = outgoingDeck;
        const fadeMs = Math.max(900, fadeDurationSec * 1000);
        const inFadeMs = isOutroTrigger ? Math.min(1100, Math.max(450, fadeMs * 0.4)) : fadeMs;
        const startMs = performance.now();

        crossfadeTimerRef.current = window.setInterval(() => {
          const latestStore = usePlayerStore.getState();
          if (!latestStore.isPlaying || audioRef.current !== incomingDeck) {
            cancelActiveCrossfade();
            return;
          }
          const elapsed = performance.now() - startMs;
          const tOut = Math.min(1, elapsed / fadeMs);
          const tIn = Math.min(1, elapsed / inFadeMs);
          const baseVol =
            (isDuckingRef.current ? latestStore.volume * 0.3 : latestStore.volume) * sleepFadeFactorRef.current;
          const outGain = Math.cos((Math.PI / 2) * tOut);
          const inGain = Math.sin((Math.PI / 2) * tIn);

          outgoingDeck.volume = Math.max(0, Math.min(1, baseVol * outGain));
          incomingDeck.volume = Math.max(0, Math.min(1, baseVol * inGain));

          if (tOut >= 1 || outgoingDeck.ended) {
            if (crossfadeTimerRef.current !== null) {
              window.clearInterval(crossfadeTimerRef.current);
              crossfadeTimerRef.current = null;
            }
            outgoingDeck.pause();
            try {
              outgoingDeck.currentTime = 0;
            } catch {
              // ignore
            }
            outgoingDeck.volume = latestStore.volume;
            incomingDeck.volume = Math.max(0, Math.min(1, baseVol));
            crossfadeOutgoingDeckRef.current = null;
            // Immediately allow the freed deck to warm up & buffer the next upcoming track
            setStandbyReadyTick((v) => v + 1);
          }
        }, 33);
      })
      .catch((err: any) => {
        // Fallback: browser blocked parallel playback -> disable dual-deck for this session so
        // outgoing finishes cleanly into the native 'ended' event on the gesture-unlocked active deck
        crossfadePendingRef.current = false;
        if (err?.name === 'NotAllowedError') {
          dualDeckBlockedRef.current = true;
        }
        incomingDeck.pause();
      });

    return true;
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    const cur = audioRef.current.currentTime;
    const dur = audioRef.current.duration;
    if (cur > 0) {
      lastKnownPosRef.current = cur;
    }

    if (!flightMode && (typeof document === 'undefined' || !document.hidden)) {
      const now = Date.now();
      const { isMobile } = detectPlatform();
      const syncIntervalMs = isMobile ? 1000 : 500;
      if (now - lastTimeSyncRef.current >= syncIntervalMs) {
        lastTimeSyncRef.current = now;
        setCurrentTime(cur);
      }
    }
    if (flightMode) return;

    // Smooth fade-out at end of track/album when Sleep Timer is set to 'track' or 'album'
    let endSleepFade = 1;
    if ((sleepMode === 'track' || sleepMode === 'album') && dur > 10 && dur - cur <= 10) {
      const nextTr = queue[queueIndex + 1];
      const isLastOfAlbum =
        sleepMode === 'track' ||
        !nextTr ||
        (currentTrack?.album || '').trim().toLowerCase() !== (nextTr.album || '').trim().toLowerCase();
      if (isLastOfAlbum) {
        endSleepFade = Math.max(0.02, Math.pow(Math.max(0, dur - cur) / 10, 1.5));
      }
    }

    // Sweet Fades / Dual-Deck Radio Crossfade trigger
    const remaining = Number.isFinite(dur) && dur > 0 ? dur - cur : Infinity;

    // Prefetch Smart Autoplay tracks 25s before queue end so the last track also gets a seamless radio crossfade
    const stNow = usePlayerStore.getState();
    if (
      currentTrack &&
      !upcomingTrack &&
      stNow.autoplay &&
      stNow.repeatMode === 'off' &&
      !isVirtualRadioTrack(currentTrack) &&
      remaining <= 25 &&
      remaining > 2 &&
      autoplayPrefetchedForRef.current !== currentTrack.id
    ) {
      autoplayPrefetchedForRef.current = currentTrack.id;
      const seedId = currentTrack.id;
      const seenIds = new Set(stNow.queue.map((t) => t.id));
      axios
        .get(`/api/extras/similar/${seedId}`, { params: { limit: 15 }, withCredentials: true })
        .then((res) => {
          const similar: Track[] = Array.isArray(res.data?.tracks) ? res.data.tracks : [];
          const fresh = similar.filter((t) => t.id !== seedId && !seenIds.has(t.id));
          const additions = fresh.length > 0 ? fresh : similar.filter((t) => t.id !== seedId);
          if (additions.length === 0) return;
          const latest = usePlayerStore.getState();
          if (latest.currentTrack?.id !== seedId) return;
          // Append similar tracks to auto-continuation queue without interrupting current playback or manual Up Next
          latest.appendToAutoQueue(additions);
        })
        .catch(() => {
          // ignore; fallback in playNext() will still handle end-of-queue
        });
    }

    // Preserve artist-intended gapless transitions when playing consecutive tracks of the same album in order
    const isAlbumFlow = isConsecutiveAlbumPair(currentTrack, upcomingTrack);

    const canCrossfadeTrack = Boolean(
      currentTrack &&
        upcomingTrack &&
        upcomingTrack.id !== currentTrack.id &&
        !isAlbumFlow &&
        !isVirtualRadioTrack(currentTrack) &&
        !isVirtualRadioTrack(upcomingTrack) &&
        repeatMode !== 'one' &&
        sleepMode === 'off' &&
        crossfadeDuration > 0 &&
        dur > 8
    );
    const ios = isIOSDevice();
    const safari = isSafariBrowser();
    const canDualDeckNow =
      canCrossfadeTrack &&
      !ios &&
      !safari &&
      !dualDeckBlockedRef.current &&
      crossfadeTimerRef.current === null &&
      !crossfadePendingRef.current;

    const outroStart = getTrackCuePoints(currentTrack).outro_start_sec;
    const adaptiveCrossfade = computeAdaptiveCrossfadeSec(crossfadeDuration, currentTrack, upcomingTrack);
    const effectiveCrossfadeSec = Math.min(adaptiveCrossfade, Math.max(1.5, (dur || 0) * 0.25));

    if (canDualDeckNow) {
      const hitOutro = Boolean(outroStart && dur > 15 && cur >= outroStart && cur < dur - 0.35);
      const hitCrossfadeWindow = remaining <= effectiveCrossfadeSec && remaining > 0.3;
      if (hitOutro || hitCrossfadeWindow) {
        const fadeWindow = hitOutro
          ? Math.min(Math.max(effectiveCrossfadeSec, 2.2), Math.max(1.2, remaining))
          : Math.max(1.2, remaining);
        if (triggerDualDeckCrossfade(upcomingTrack!, fadeWindow, hitOutro)) {
          return;
        }
      }
    }

    // Do not overwrite volume while Equal-Power crossfade or gentle fade-in timer is driving it
    if (crossfadeTimerRef.current !== null || fadeInTimerRef.current !== null) {
      return;
    }

    // Sweet Fades fallback (non-Safari single-deck only):
    // On WebKit/Safari (both iOS and macOS), calling handleTrackEnded() from timeupdate/setInterval
    // instead of the native 'ended' event can cause Safari to reject audio.play() with NotAllowedError (Pause).
    let sweetFadeFactor = 1;
    if (
      !ios &&
      !safari &&
      !isAlbumFlow &&
      outroStart &&
      dur > 15 &&
      repeatMode !== 'one' &&
      sleepMode === 'off' &&
      cur >= outroStart &&
      cur < dur - 0.3
    ) {
      const fadeLen = Math.min(1.6, Math.max(0.8, dur - outroStart));
      const elapsed = cur - outroStart;
      if (elapsed >= fadeLen) {
        handleTrackEnded();
        return;
      }
      sweetFadeFactor = Math.max(0.08, 1 - elapsed / fadeLen);
    }

    // Single-deck Crossfade volume ramp down fallback near track end (non-iOS) — capped to 1.5s to avoid long dead air
    if (!ios) {
      const lufsGain = computeLufsGainFactor(currentTrack, normalizeVolume);
      const singleDeckFadeSec = Math.min(1.5, crossfadeDuration);
      if (crossfadeDuration > 0 && dur > 5 && dur - cur <= singleDeckFadeSec) {
        const factor = Math.max(0, (dur - cur) / singleDeckFadeSec);
        if (!isDuckingRef.current) {
          audioRef.current.volume =
            volume * lufsGain * Math.cos((Math.PI / 2) * (1 - factor)) * sleepFadeFactorRef.current * endSleepFade * sweetFadeFactor;
        }
      } else if (!isDuckingRef.current) {
        audioRef.current.volume = volume * lufsGain * sleepFadeFactorRef.current * endSleepFade * sweetFadeFactor;
      }
    }
  };

  const handleTimeUpdateRef = useRef(handleTimeUpdate);
  handleTimeUpdateRef.current = handleTimeUpdate;

  // Background-tab transition watchdog (only while hidden on non-Safari browsers with active crossfade;
  // Safari/iOS & non-crossfade playback rely on the native 'ended' event with zero polling wakeups)
  useEffect(() => {
    if (
      !isPlaying ||
      flightMode ||
      crossfadeDuration <= 0 ||
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      isIOSDevice() ||
      isSafariBrowser()
    ) {
      return;
    }
    let iv: number | null = null;
    const syncWatchdog = () => {
      if (document.hidden && !dualDeckBlockedRef.current) {
        if (iv === null) {
          iv = window.setInterval(() => {
            if (audioRef.current && !audioRef.current.paused) {
              handleTimeUpdateRef.current();
            }
          }, 1000);
        }
      } else if (iv !== null) {
        window.clearInterval(iv);
        iv = null;
      }
    };
    syncWatchdog();
    document.addEventListener('visibilitychange', syncWatchdog);
    return () => {
      document.removeEventListener('visibilitychange', syncWatchdog);
      if (iv !== null) window.clearInterval(iv);
    };
  }, [isPlaying, flightMode, crossfadeDuration]);

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      setDuration(dur);
      const latestStore = usePlayerStore.getState();
      if (!isIOSDevice() && crossfadeTimerRef.current === null && fadeInTimerRef.current === null) {
        audioRef.current.volume = isDuckingRef.current ? latestStore.volume * 0.3 : latestStore.volume;
      }
      // Always read latest store currentTime (never stale React render closure) so synchronous track switches start at 0
      const latestTime = latestStore.currentTime;
      const targetPos =
        pendingResumeTimeRef.current !== null
          ? pendingResumeTimeRef.current
          : latestTime > 0 && Math.abs(audioRef.current.currentTime - latestTime) > 1
            ? latestTime
            : null;
      if (targetPos !== null && Number.isFinite(targetPos) && targetPos > 0) {
        const clamped = Number.isFinite(dur) && dur > 1 ? Math.min(targetPos, dur - 0.5) : targetPos;
        try {
          audioRef.current.currentTime = Math.max(0, clamped);
        } catch {
          // ignore if media is not yet seekable
        }
      }
      if (pendingResumeTimeRef.current !== null) {
        pendingResumeTimeRef.current = null;
        if (usePlayerStore.getState().isPlaying) {
          audioRef.current.play().catch(() => {});
        }
      }
    }
  };

  // Deck-scoped event wrappers so inactive/outgoing deck events never interfere with active playback
  const handleDeckTimeUpdate = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    handleTimeUpdate();
  };

  const handleDeckLoadedMetadata = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    handleLoadedMetadata();
  };

  const handleDeckEnded = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) {
      const el = deck === 'A' ? deckARef.current : deckBRef.current;
      if (el && el === crossfadeOutgoingDeckRef.current) {
        el.pause();
        crossfadeOutgoingDeckRef.current = null;
        setStandbyReadyTick((v) => v + 1);
      }
      return;
    }
    handleTrackEnded();
  };

  const handleDeckPause = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    const el = deck === 'A' ? deckARef.current : deckBRef.current;
    if (!el) return;
    const st = usePlayerStore.getState();
    // iOS Safari / AVFoundation quirk: VBR MP3/M4A streams can stop ~0.1-0.8s before duration
    // and fire 'pause' instead of 'ended'. Catch that here and advance cleanly.
    if (
      st.isPlaying &&
      st.currentTrack &&
      !isVirtualRadioTrack(st.currentTrack) &&
      (el.ended || (Number.isFinite(el.duration) && el.duration > 5 && el.currentTime >= el.duration - 0.85))
    ) {
      handleTrackEnded();
    }
  };

  const handleDeckPlaying = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    handleAudioPlaying();
  };

  const handleDeckStalled = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    handleAudioStalled();
  };

  const handleDeckError = (deck: 'A' | 'B') => {
    if (activeDeckRef.current !== deck) return;
    handleAudioError();
  };

  const handleAudioPlaying = () => {
    retryCountRef.current = 0;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const handleAudioError = () => {
    scheduleRecovery('error');
  };

  const handleAudioStalled = () => {
    if (typeof window === 'undefined') return;
    const audio = audioRef.current;
    if (!audio || !usePlayerStore.getState().isPlaying) return;
    const posAtStall = audio.currentTime;
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
    }
    // Give the browser 4.5s to self-recover before forcing a seamless resume reload
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      const el = audioRef.current;
      if (!el || !usePlayerStore.getState().isPlaying) return;
      if (Math.abs(el.currentTime - posAtStall) < 0.2 && (el.readyState < 3 || el.paused)) {
        scheduleRecovery('stalled');
      }
    }, 4500);
  };

  const seekTo = (newTime: number) => {
    cancelActiveCrossfade();
    if (audioRef.current) {
      audioRef.current.currentTime = newTime;
      setCurrentTime(newTime);
      if (
        'mediaSession' in navigator &&
        typeof navigator.mediaSession.setPositionState === 'function' &&
        Number.isFinite(audioRef.current.duration) &&
        audioRef.current.duration > 0 &&
        newTime >= 0 &&
        newTime <= audioRef.current.duration
      ) {
        try {
          navigator.mediaSession.setPositionState({
            duration: audioRef.current.duration,
            playbackRate: 1,
            position: newTime,
          });
        } catch {
          // ignore transient position mismatch
        }
      }
    }
  };

  const seekToRef = useRef(seekTo);
  seekToRef.current = seekTo;

  // Global Hi-Fi hold-to-seek bridge for decks and player controls
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSeekDelta = (ev: Event) => {
      const detail = (ev as CustomEvent<{ delta?: number }>).detail;
      const delta = typeof detail?.delta === 'number' ? detail.delta : 0;
      if (!delta) return;
      const st = usePlayerStore.getState();
      if (!st.currentTrack || isVirtualRadioTrack(st.currentTrack)) return;
      const el = audioRef.current;
      const cur = el && Number.isFinite(el.currentTime) ? el.currentTime : st.currentTime;
      const dur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : st.duration;
      if (!Number.isFinite(dur) || dur <= 1) return;
      seekToRef.current(computeClampedSeekTarget(cur, dur, delta));
    };
    window.addEventListener(SEEK_DELTA_EVENT, onSeekDelta);
    return () => window.removeEventListener(SEEK_DELTA_EVENT, onSeekDelta);
  }, []);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    seekTo(parseFloat(e.target.value));
  };

  const cancelSleepTimer = () => {
    sleepFadeFactorRef.current = 1;
    setSleepMode('off');
    setSleepEndTime(null);
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  };

  return {
    audioRef,
    setDeckARef,
    setDeckBRef,
    audioSrc,
    preloadSrc,
    upcomingTrack,
    sleepMode,
    setSleepMode,
    sleepEndTime,
    setSleepEndTime,
    sleepRemainingSec,
    cancelSleepTimer,
    togetherSession,
    setTogetherSession,
    handleTrackEnded,
    handleTimeUpdate,
    handleLoadedMetadata,
    handleAudioPlaying,
    handleAudioError,
    handleAudioStalled,
    handleDeckTimeUpdate,
    handleDeckLoadedMetadata,
    handleDeckEnded,
    handleDeckPause,
    handleDeckPlaying,
    handleDeckStalled,
    handleDeckError,
    handleSeek,
    seekTo,
  };
}
