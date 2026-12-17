import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import axios from 'axios';
import { Track } from '@/types';
import { recordSkinPlay, syncMinPlays } from '@/lib/skinProgression';

export type RepeatMode = 'off' | 'one' | 'all';
export type PlaySource = 'manual' | 'queue' | 'autoplay';

// Virtual ID ranges: 998000+ (own 24/7 custom radios) & 999000+ (external web radios)
export const VIRTUAL_RADIO_ID_START = 998000;
export const CUSTOM_RADIO_ID_START = 998000;
export const CUSTOM_RADIO_ID_END = 998999;

export function isVirtualRadioTrack(track: Track | null | undefined): boolean {
  return Boolean(track && (track.id >= VIRTUAL_RADIO_ID_START || track.album === 'Web Radio'));
}

export function getCustomRadioStationId(track: Track | null | undefined): number | null {
  if (!track) return null;
  if (track.id >= CUSTOM_RADIO_ID_START && track.id <= CUSTOM_RADIO_ID_END) {
    return track.id - CUSTOM_RADIO_ID_START;
  }
  return null;
}

// Non-persisted session tracker to guarantee exact-once playback reporting per play
let activeSessionReported = false;
let activeSessionSource: PlaySource = 'manual';

function resetPlaybackSession(source: PlaySource = 'manual') {
  activeSessionReported = false;
  activeSessionSource = source;
}

function dispatchRankingRefresh() {
  let _audioPrefsSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveUserAudioPrefs(
  userId: number | null,
  prefs: { eqEnabled: boolean; eqPreset: string; eqBands: number[]; normalizeVolume: boolean }
) {
  if (typeof window === 'undefined' || userId === null) return;
  if (_audioPrefsSaveTimer) clearTimeout(_audioPrefsSaveTimer);
  _audioPrefsSaveTimer = setTimeout(() => {
    fetch('/api/extras/audio-prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        eq_enabled: prefs.eqEnabled,
        eq_preset: prefs.eqPreset,
        eq_bands: prefs.eqBands,
        normalize_volume: prefs.normalizeVolume,
      }),
    }).catch(() => {});
  }, 250);
}

if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('miamusica:ranking-updated'));
  }
}

function pickNextShuffleIndex(queue: Track[], currentIndex: number): number | null {
  if (queue.length <= 1) return null;
  const eligibleIndices = queue
    .map((t, idx) => (!t.exclude_from_shuffle && idx !== currentIndex ? idx : -1))
    .filter((idx) => idx !== -1);
  if (eligibleIndices.length > 0) {
    return eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)];
  }
  const fallback = queue.map((_, idx) => idx).filter((idx) => idx !== currentIndex);
  return fallback.length > 0 ? fallback[Math.floor(Math.random() * fallback.length)] : null;
}

export function resolveUpcomingIndex(
  queue: Track[],
  queueIndex: number,
  isShuffle: boolean,
  repeatMode: RepeatMode,
  upcomingShuffleIndex: number | null,
  currentTrack: Track | null
): number {
  if (!queue.length || isVirtualRadioTrack(currentTrack)) return -1;
  if (repeatMode === 'one') return queueIndex;
  if (isShuffle) {
    if (
      upcomingShuffleIndex !== null &&
      upcomingShuffleIndex >= 0 &&
      upcomingShuffleIndex < queue.length &&
      upcomingShuffleIndex !== queueIndex
    ) {
      return upcomingShuffleIndex;
    }
    const picked = pickNextShuffleIndex(queue, queueIndex);
    return picked !== null ? picked : -1;
  }
  const nextIdx = queueIndex + 1;
  if (nextIdx < queue.length) return nextIdx;
  if (repeatMode === 'all' && queue.length > 0) return 0;
  return -1;
}

function sendPlaybackEvent(
  track: Track | null,
  playedSeconds: number,
  duration: number,
  reason: 'switch' | 'ended' | 'pagehide'
) {
  if (!track || isVirtualRadioTrack(track) || activeSessionReported) return;
  const safePlayed = Math.max(0, Number.isFinite(playedSeconds) ? playedSeconds : 0);
  const safeDuration =
    Number.isFinite(duration) && duration > 0
      ? duration
      : Number.isFinite(track.duration) && (track.duration || 0) > 0
        ? track.duration
        : 0;

  // Ignore accidental 0s jumps on switch; never penalize tab/app close as a skip
  if (reason === 'switch' && safePlayed < 0.3) return;
  if (reason === 'pagehide' && safePlayed < 15) return;

  const completed =
    reason === 'ended' || (safeDuration > 0 && safePlayed / safeDuration >= 0.75);
  const skipThreshold =
    safeDuration > 0 && safeDuration < 30 ? Math.min(15, safeDuration * 0.5) : 15;
  const skipped = !completed && reason === 'switch' && safePlayed < skipThreshold;

  activeSessionReported = true;

  if (!skipped) {
    recordSkinPlay();
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const payload = {
    played_seconds: Math.round(safePlayed * 100) / 100,
    track_duration: safeDuration > 0 ? Math.round(safeDuration * 100) / 100 : null,
    completed,
    skipped,
    source: activeSessionSource,
  };

  if (reason === 'pagehide' && typeof fetch !== 'undefined') {
    try {
      fetch(`/api/tracks/${track.id}/playback-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore unload errors
    }
    return;
  }

  axios
    .post(`/api/tracks/${track.id}/playback-event`, payload, { withCredentials: true })
    .then((res) => {
      if (typeof res.data?.user_skin_plays === 'number') {
        syncMinPlays(res.data.user_skin_plays);
      }
      dispatchRankingRefresh();
    })
    .catch(() => {});
}

interface PlayerState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  volume: number;
  currentTime: number;
  duration: number;

  isShuffle: boolean;
  upcomingShuffleIndex: number | null;
  repeatMode: RepeatMode;
  autoplay: boolean;

  crossfadeDuration: number;
  isDjEnabled: boolean;
  djFrequency: number;
  tracksPlayedCount: number;
  showVisualizer3D: boolean;
  showEqualizerModal: boolean;
  eqEnabled: boolean;
  eqPreset: string;
  eqBands: number[];
  normalizeVolume: boolean;
  audioPrefsUserId: number | null;
  userAudioPrefsMap: Record<string, { eqEnabled: boolean; eqPreset: string; eqBands: number[]; normalizeVolume: boolean }>;
  studioMode: boolean;
  dataSaver: boolean;
  seekRequestTime: number | null;
  likedTrackIds: number[];
  favoriteTrackIds: number[];

  playTrack: (track: Track, newQueue?: Track[]) => void;
  togglePlay: () => void;
  setIsPlaying: (isPlaying: boolean) => void;
  playNext: () => void;
  playPrevious: () => void;
  setVolume: (volume: number) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  addToQueue: (track: Track) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (index: number) => void;
  playQueueIndex: (index: number) => void;
  clearUpcomingQueue: () => void;
  updateCurrentTrack: (updated: Partial<Track>) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleAutoplay: () => void;

  setCrossfadeDuration: (dur: number) => void;
  toggleDjEnabled: () => void;
  setDjFrequency: (freq: number) => void;
  setShowVisualizer3D: (show: boolean) => void;
  setShowEqualizerModal: (show: boolean) => void;
  setEqEnabled: (enabled: boolean) => void;
  setEqPreset: (preset: string, bands: number[]) => void;
  setEqBand: (index: number, gain: number) => void;
  setNormalizeVolume: (enabled: boolean) => void;
  syncUserAudioPrefs: (userId: number | null) => Promise<void>;
  toggleStudioMode: () => void;
  toggleDataSaver: () => void;
  setDataSaver: (enabled: boolean) => void;
  requestSeek: (time: number) => void;
  clearSeekRequest: () => void;
  incrementTracksPlayed: () => void;
  reportPlaybackEnded: (naturalEnd?: boolean) => void;
  setRatingLists: (likedIds: number[], favoriteIds: number[]) => void;
  toggleLikeCurrentTrack: () => Promise<void>;
  toggleFavoriteCurrentTrack: () => Promise<void>;
  clearPlayer: () => void;
}

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set, get) => ({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      isPlaying: false,
      volume: 0.8,
      currentTime: 0,
      duration: 0,

      isShuffle: false,
      upcomingShuffleIndex: null,
      repeatMode: 'off',
      autoplay: true,

      crossfadeDuration: 4,
      isDjEnabled: true,
      djFrequency: 3,
      tracksPlayedCount: 0,
      showVisualizer3D: false,
      showEqualizerModal: false,
      eqEnabled: false,
      eqPreset: 'flat',
      eqBands: [0, 0, 0, 0, 0],
      normalizeVolume: false,
      audioPrefsUserId: null,
      userAudioPrefsMap: {},
      studioMode: false,
      dataSaver: false,
      seekRequestTime: null,
      likedTrackIds: [],
      favoriteTrackIds: [],

      playTrack: (track: Track, newQueue?: Track[]) => {
        const prev = get();
        if (prev.currentTrack) {
          sendPlaybackEvent(prev.currentTrack, prev.currentTime, prev.duration, 'switch');
        }
        resetPlaybackSession('manual');

        let queue = newQueue || prev.queue;
        if (!queue.length) {
          queue = [track];
        }
        const index = queue.findIndex((t) => t.id === track.id);
        const resolvedIndex = index !== -1 ? index : 0;
        set({
          currentTrack: track,
          queue,
          queueIndex: resolvedIndex,
          upcomingShuffleIndex: prev.isShuffle ? pickNextShuffleIndex(queue, resolvedIndex) : null,
          isPlaying: true,
          currentTime: 0,
        });
      },

      togglePlay: () => {
        const { isPlaying, currentTrack } = get();
        if (currentTrack) {
          set({ isPlaying: !isPlaying });
        }
      },

      setIsPlaying: (isPlaying: boolean) => set({ isPlaying }),

      playNext: () => {
        const {
          queue,
          queueIndex,
          isShuffle,
          upcomingShuffleIndex,
          repeatMode,
          autoplay,
          currentTrack,
          currentTime,
          duration,
          tracksPlayedCount,
        } = get();
        if (!queue.length) return;

        if (currentTrack) {
          sendPlaybackEvent(currentTrack, currentTime, duration, 'switch');
        }

        if (repeatMode === 'one' && currentTrack) {
          resetPlaybackSession('queue');
          set({ currentTime: 0, isPlaying: true });
          return;
        }

        let nextIndex = queueIndex + 1;
        if (isShuffle) {
          if (
            upcomingShuffleIndex !== null &&
            upcomingShuffleIndex >= 0 &&
            upcomingShuffleIndex < queue.length &&
            upcomingShuffleIndex !== queueIndex
          ) {
            nextIndex = upcomingShuffleIndex;
          } else {
            const picked = pickNextShuffleIndex(queue, queueIndex);
            nextIndex = picked !== null ? picked : Math.floor(Math.random() * queue.length);
          }
        } else if (nextIndex >= queue.length) {
          if (repeatMode === 'all') {
            nextIndex = 0;
          } else if (autoplay && currentTrack && !isVirtualRadioTrack(currentTrack)) {
            // Best-practice Smart Autoplay: fetch similar library tracks & keep music flowing
            const seedId = currentTrack.id;
            const seenIds = new Set(queue.map((t) => t.id));
            axios
              .get(`/api/extras/similar/${seedId}`, { params: { limit: 15 }, withCredentials: true })
              .then((res) => {
                const similar: Track[] = Array.isArray(res.data?.tracks) ? res.data.tracks : [];
                const fresh = similar.filter((t) => t.id !== seedId && !seenIds.has(t.id));
                const additions = fresh.length > 0 ? fresh : similar.filter((t) => t.id !== seedId);
                if (additions.length === 0) {
                  set({ isPlaying: false });
                  return;
                }
                const st = get();
                const baseIdx = st.queue.length;
                const mergedQueue = [...st.queue, ...additions];
                resetPlaybackSession('autoplay');
                set({
                  queue: mergedQueue,
                  currentTrack: mergedQueue[baseIdx],
                  queueIndex: baseIdx,
                  isPlaying: true,
                  currentTime: 0,
                  tracksPlayedCount: st.tracksPlayedCount + 1,
                });
              })
              .catch(() => {
                set({ isPlaying: false });
              });
            return;
          } else {
            set({ isPlaying: false });
            return;
          }
        }

        resetPlaybackSession('queue');
        set({
          currentTrack: queue[nextIndex],
          queueIndex: nextIndex,
          upcomingShuffleIndex: isShuffle ? pickNextShuffleIndex(queue, nextIndex) : null,
          isPlaying: true,
          currentTime: 0,
          tracksPlayedCount: tracksPlayedCount + 1,
        });
      },

      playPrevious: () => {
        const { queue, queueIndex, isShuffle, currentTrack, currentTime, duration } = get();
        if (queue.length > 0 && queueIndex > 0) {
          if (currentTrack) {
            sendPlaybackEvent(currentTrack, currentTime, duration, 'switch');
          }
          resetPlaybackSession('queue');
          const prevIndex = queueIndex - 1;
          set({
            currentTrack: queue[prevIndex],
            queueIndex: prevIndex,
            upcomingShuffleIndex: isShuffle ? pickNextShuffleIndex(queue, prevIndex) : null,
            isPlaying: true,
            currentTime: 0,
          });
        }
      },

      setVolume: (volume: number) => set({ volume }),
      setCurrentTime: (currentTime: number) => set({ currentTime }),
      setDuration: (duration: number) => set({ duration }),

      addToQueue: (track: Track) => {
        const { queue } = get();
        set({ queue: [...queue, track] });
      },

      moveQueueItem: (fromIndex: number, toIndex: number) => {
        const { queue, queueIndex } = get();
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= queue.length ||
          toIndex >= queue.length ||
          fromIndex === toIndex
        ) {
          return;
        }
        const nextQueue = [...queue];
        const [moved] = nextQueue.splice(fromIndex, 1);
        nextQueue.splice(toIndex, 0, moved);

        let nextQueueIndex = queueIndex;
        if (queueIndex === fromIndex) {
          nextQueueIndex = toIndex;
        } else if (fromIndex < queueIndex && toIndex >= queueIndex) {
          nextQueueIndex = queueIndex - 1;
        } else if (fromIndex > queueIndex && toIndex <= queueIndex) {
          nextQueueIndex = queueIndex + 1;
        }
        set({ queue: nextQueue, queueIndex: nextQueueIndex });
      },

      removeFromQueue: (index: number) => {
        const { queue, queueIndex } = get();
        if (index < 0 || index >= queue.length || index === queueIndex) return;
        const nextQueue = queue.filter((_, i) => i !== index);
        const nextQueueIndex = index < queueIndex ? queueIndex - 1 : queueIndex;
        set({ queue: nextQueue, queueIndex: nextQueueIndex });
      },

      playQueueIndex: (index: number) => {
        const { queue, isShuffle, currentTrack, currentTime, duration } = get();
        if (index < 0 || index >= queue.length) return;
        if (currentTrack) {
          sendPlaybackEvent(currentTrack, currentTime, duration, 'switch');
        }
        resetPlaybackSession('manual');
        const target = queue[index];
        set({
          currentTrack: target,
          queueIndex: index,
          upcomingShuffleIndex: isShuffle ? pickNextShuffleIndex(queue, index) : null,
          isPlaying: true,
          currentTime: 0,
        });
      },

      clearUpcomingQueue: () => {
        const { queue, queueIndex, currentTrack } = get();
        if (!currentTrack || queueIndex < 0) {
          set({ queue: [], queueIndex: -1, upcomingShuffleIndex: null });
          return;
        }
        set({ queue: queue.slice(0, queueIndex + 1), upcomingShuffleIndex: null });
      },

      updateCurrentTrack: (updated: Partial<Track>) => {
        const { currentTrack, queue } = get();
        if (!currentTrack) return;
        const newTrack = { ...currentTrack, ...updated };
        const newQueue = queue.map((t) => (t.id === newTrack.id ? newTrack : t));
        set({ currentTrack: newTrack, queue: newQueue });
      },

      toggleShuffle: () => {
        const { isShuffle, queue, queueIndex } = get();
        const nextShuffle = !isShuffle;
        set({
          isShuffle: nextShuffle,
          upcomingShuffleIndex: nextShuffle ? pickNextShuffleIndex(queue, queueIndex) : null,
        });
      },

      toggleRepeat: () => {
        const { repeatMode } = get();
        const modes: RepeatMode[] = ['off', 'all', 'one'];
        const nextMode = modes[(modes.indexOf(repeatMode) + 1) % modes.length];
        set({ repeatMode: nextMode });
      },

      setCrossfadeDuration: (crossfadeDuration: number) => set({ crossfadeDuration }),
      toggleDjEnabled: () => {
        const { isDjEnabled } = get();
        set({ isDjEnabled: !isDjEnabled });
      },
      setDjFrequency: (djFrequency: number) => set({ djFrequency }),
      setShowVisualizer3D: (showVisualizer3D: boolean) => set({ showVisualizer3D }),
      setShowEqualizerModal: (showEqualizerModal: boolean) => set({ showEqualizerModal }),
      setEqEnabled: (eqEnabled: boolean) => {
        const st = get();
        const nextPrefs = { eqEnabled, eqPreset: st.eqPreset, eqBands: st.eqBands, normalizeVolume: st.normalizeVolume };
        const nextMap = st.audioPrefsUserId !== null
          ? { ...st.userAudioPrefsMap, [String(st.audioPrefsUserId)]: nextPrefs }
          : st.userAudioPrefsMap;
        set({ eqEnabled, userAudioPrefsMap: nextMap });
        scheduleSaveUserAudioPrefs(st.audioPrefsUserId, nextPrefs);
      },
      setEqPreset: (eqPreset: string, eqBands: number[]) => {
        const st = get();
        const eqEnabled = eqPreset !== 'flat';
        const nextPrefs = { eqEnabled, eqPreset, eqBands, normalizeVolume: st.normalizeVolume };
        const nextMap = st.audioPrefsUserId !== null
          ? { ...st.userAudioPrefsMap, [String(st.audioPrefsUserId)]: nextPrefs }
          : st.userAudioPrefsMap;
        set({ eqPreset, eqBands, eqEnabled, userAudioPrefsMap: nextMap });
        scheduleSaveUserAudioPrefs(st.audioPrefsUserId, nextPrefs);
      },
      setEqBand: (index: number, gain: number) => {
        const st = get();
        const next = [...st.eqBands];
        next[index] = gain;
        const nextPrefs = { eqEnabled: true, eqPreset: 'custom', eqBands: next, normalizeVolume: st.normalizeVolume };
        const nextMap = st.audioPrefsUserId !== null
          ? { ...st.userAudioPrefsMap, [String(st.audioPrefsUserId)]: nextPrefs }
          : st.userAudioPrefsMap;
        set({ eqBands: next, eqPreset: 'custom', eqEnabled: true, userAudioPrefsMap: nextMap });
        scheduleSaveUserAudioPrefs(st.audioPrefsUserId, nextPrefs);
      },
      setNormalizeVolume: (normalizeVolume: boolean) => {
        const st = get();
        const nextPrefs = { eqEnabled: st.eqEnabled, eqPreset: st.eqPreset, eqBands: st.eqBands, normalizeVolume };
        const nextMap = st.audioPrefsUserId !== null
          ? { ...st.userAudioPrefsMap, [String(st.audioPrefsUserId)]: nextPrefs }
          : st.userAudioPrefsMap;
        set({ normalizeVolume, userAudioPrefsMap: nextMap });
        scheduleSaveUserAudioPrefs(st.audioPrefsUserId, nextPrefs);
      },
      syncUserAudioPrefs: async (userId: number | null) => {
        if (userId === null) {
          set({
            audioPrefsUserId: null,
            eqEnabled: false,
            eqPreset: 'flat',
            eqBands: [0, 0, 0, 0, 0],
            normalizeVolume: false,
          });
          return;
        }
        const key = String(userId);
        const cached = get().userAudioPrefsMap[key];
        set({
          audioPrefsUserId: userId,
          eqEnabled: cached ? cached.eqEnabled : false,
          eqPreset: cached ? cached.eqPreset : 'flat',
          eqBands: cached && Array.isArray(cached.eqBands) && cached.eqBands.length === 5 ? cached.eqBands : [0, 0, 0, 0, 0],
          normalizeVolume: cached ? cached.normalizeVolume : false,
        });
        try {
          const res = await fetch('/api/extras/audio-prefs', { credentials: 'include' });
          if (!res.ok) return;
          const data = await res.json();
          // Guard against user switching while request was in flight
          if (get().audioPrefsUserId !== userId) return;
          const serverPrefs = {
            eqEnabled: Boolean(data.eq_enabled),
            eqPreset: typeof data.eq_preset === 'string' ? data.eq_preset : 'flat',
            eqBands: Array.isArray(data.eq_bands) && data.eq_bands.length === 5 ? data.eq_bands : [0, 0, 0, 0, 0],
            normalizeVolume: Boolean(data.normalize_volume),
          };
          set((curr) => ({
            ...serverPrefs,
            userAudioPrefsMap: { ...curr.userAudioPrefsMap, [key]: serverPrefs },
          }));
        } catch {
          // Offline / transient error: keep per-user cached prefs
        }
      },
      toggleStudioMode: () => set({ studioMode: !get().studioMode }),
      toggleAutoplay: () => set({ autoplay: !get().autoplay }),
      toggleDataSaver: () => {
        const next = !get().dataSaver;
        set({ dataSaver: next });
        if (typeof navigator === 'undefined' || navigator.onLine) {
          axios
            .patch('/api/auth/preferences', { data_saver: next }, { withCredentials: true })
            .catch(() => {});
        }
      },
      setDataSaver: (enabled: boolean) => set({ dataSaver: Boolean(enabled) }),
      requestSeek: (time: number) => set({ seekRequestTime: time }),
      clearSeekRequest: () => set({ seekRequestTime: null }),
      incrementTracksPlayed: () => {
        const { tracksPlayedCount } = get();
        set({ tracksPlayedCount: tracksPlayedCount + 1 });
      },
      reportPlaybackEnded: (naturalEnd = true) => {
        const { currentTrack, currentTime, duration } = get();
        if (currentTrack) {
          sendPlaybackEvent(currentTrack, currentTime, duration, naturalEnd ? 'ended' : 'switch');
        }
      },
      setRatingLists: (likedIds: number[], favoriteIds: number[]) =>
        set({
          likedTrackIds: Array.from(new Set(likedIds)),
          favoriteTrackIds: Array.from(new Set(favoriteIds)),
        }),
      toggleLikeCurrentTrack: async () => {
        const { currentTrack, likedTrackIds, favoriteTrackIds } = get();
        if (!currentTrack || isVirtualRadioTrack(currentTrack)) return;
        const trackId = currentTrack.id;
        try {
          const res = await axios.post(`/api/extras/likes/${trackId}`, {}, { withCredentials: true });
          const { liked, is_favorite } = res.data || {};
          const nextLiked = liked
            ? [...likedTrackIds.filter((id) => id !== trackId), trackId]
            : likedTrackIds.filter((id) => id !== trackId);
          const nextFavs = !is_favorite
            ? favoriteTrackIds.filter((id) => id !== trackId)
            : favoriteTrackIds;
          set({ likedTrackIds: nextLiked, favoriteTrackIds: nextFavs });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('miamusica:ratings-synced', {
                detail: { trackId, liked: Boolean(liked), is_favorite: Boolean(is_favorite), likedIds: nextLiked, favoriteIds: nextFavs },
              })
            );
          }
          dispatchRankingRefresh();
        } catch {
          // ignore
        }
      },
      toggleFavoriteCurrentTrack: async () => {
        const { currentTrack, likedTrackIds, favoriteTrackIds } = get();
        if (!currentTrack || isVirtualRadioTrack(currentTrack)) return;
        const trackId = currentTrack.id;
        try {
          const res = await axios.post(`/api/favorites/${trackId}`, {}, { withCredentials: true });
          const isFav = Boolean(res.data?.is_favorite);
          const isLiked = Boolean(res.data?.is_liked);
          const nextFavs = isFav
            ? [...favoriteTrackIds.filter((id) => id !== trackId), trackId]
            : favoriteTrackIds.filter((id) => id !== trackId);
          const nextLiked =
            isFav || isLiked
              ? [...likedTrackIds.filter((id) => id !== trackId), trackId]
              : likedTrackIds;
          set({ likedTrackIds: nextLiked, favoriteTrackIds: nextFavs });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('miamusica:ratings-synced', {
                detail: { trackId, liked: isFav || isLiked, is_favorite: isFav, likedIds: nextLiked, favoriteIds: nextFavs },
              })
            );
          }
          dispatchRankingRefresh();
        } catch {
          // ignore
        }
      },
      clearPlayer: () =>
        set({
          currentTrack: null,
          queue: [],
          queueIndex: -1,
          upcomingShuffleIndex: null,
          isPlaying: false,
          currentTime: 0,
          dataSaver: false,
        }),
    }),
    {
      name: 'miamusica_player_state',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        currentTrack: state.currentTrack,
        queue: state.queue,
        queueIndex: state.queueIndex,
        volume: state.volume,
        isShuffle: state.isShuffle,
        repeatMode: state.repeatMode,
        autoplay: state.autoplay,
        crossfadeDuration: state.crossfadeDuration,
        isDjEnabled: state.isDjEnabled,
        djFrequency: state.djFrequency,
        userAudioPrefsMap: state.userAudioPrefsMap,
        studioMode: state.studioMode,
        dataSaver: state.dataSaver,
      }),
    }
  )
);

let _audioPrefsSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveUserAudioPrefs(
  userId: number | null,
  prefs: { eqEnabled: boolean; eqPreset: string; eqBands: number[]; normalizeVolume: boolean }
) {
  if (typeof window === 'undefined' || userId === null) return;
  if (_audioPrefsSaveTimer) clearTimeout(_audioPrefsSaveTimer);
  _audioPrefsSaveTimer = setTimeout(() => {
    fetch('/api/extras/audio-prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        eq_enabled: prefs.eqEnabled,
        eq_preset: prefs.eqPreset,
        eq_bands: prefs.eqBands,
        normalize_volume: prefs.normalizeVolume,
      }),
    }).catch(() => {});
  }, 250);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    const st = usePlayerStore.getState();
    if (st.currentTrack && st.currentTime >= 15) {
      sendPlaybackEvent(st.currentTrack, st.currentTime, st.duration, 'pagehide');
    }
  });
}
