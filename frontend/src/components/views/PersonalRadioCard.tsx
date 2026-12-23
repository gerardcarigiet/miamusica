'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Compass,
  Flame,
  Moon,
  Pause,
  Play,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import { setPersonalDjNotes } from '@/lib/audioEngineHelpers';

interface TasteCluster {
  id: string;
  family: string;
  energy_band: string;
  label: string;
  emoji: string;
  avg_energy: number;
  avg_valence: number;
  avg_bpm: number | null;
  top_genres: string[];
  track_count: number;
  share: number;
}

interface DaypartInfo {
  id: string;
  label: string;
  emoji: string;
  target_energy: number;
  target_valence: number;
  pacing: string;
  learned_from_user: boolean;
}

interface PersonalRadioItem {
  track: Track;
  role: 'anchor' | 'comeback' | 'discovery' | 'bridge';
  badge: string;
  days_since_played: number | null;
  dj_note: string;
}

interface PersonalRadioResponse {
  tracks: Track[];
  items: PersonalRadioItem[];
  daypart: DaypartInfo;
  active_cluster: TasteCluster | null;
  clusters: TasteCluster[];
  discovery_level: number;
  target_energy?: number;
  clock_ratio: {
    anchor: number;
    comeback: number;
    discovery: number;
  };
  steer_note: string | null;
}

interface PersonalRadioCardProps {
  totalTrackCount: number;
}

type SteerMode = 'calmer' | 'more_drive' | 'more_like_this' | null;

export default function PersonalRadioCard({ totalTrackCount }: PersonalRadioCardProps) {
  const [data, setData] = useState<PersonalRadioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<boolean>(false);
  const [discovery, setDiscovery] = useState<number>(0.3);
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [activeSteer, setActiveSteer] = useState<SteerMode>(null);
  const [isRadioSessionActive, setIsRadioSessionActive] = useState<boolean>(false);
  const [liveSteerToast, setLiveSteerToast] = useState<string | null>(null);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const clearUpcomingQueue = usePlayerStore((s) => s.clearUpcomingQueue);
  const appendToAutoQueue = usePlayerStore((s) => s.appendToAutoQueue);

  const radioTrackIdsRef = useRef<Set<number>>(new Set());
  const playedIdsRef = useRef<number[]>([]);
  const skippedIdsRef = useRef<number[]>([]);
  const prevTrackRef = useRef<{ id: number; time: number } | null>(null);
  const refillInFlightRef = useRef<boolean>(false);

  const fetchBatch = useCallback(
    async (opts?: {
      disc?: number;
      cluster?: string | null;
      steer?: SteerMode;
      refresh?: boolean;
      useSessionHistory?: boolean;
      seedTrackId?: number | null;
    }): Promise<PersonalRadioResponse | null> => {
      if (totalTrackCount < 3) return null;
      setLoading(true);
      try {
        const params: Record<string, string | number> = {
          limit: 20,
          discovery: opts?.disc ?? discovery,
          tz_offset_minutes: new Date().getTimezoneOffset(),
        };
        const cId = opts?.cluster !== undefined ? opts.cluster : selectedClusterId;
        if (cId) params.cluster_id = cId;
        const st = opts?.steer !== undefined ? opts.steer : activeSteer;
        if (st) params.steer = st;
        if (opts?.seedTrackId) params.current_track_id = opts.seedTrackId;
        if (opts?.refresh) params.refresh = String(Date.now());
        if (opts?.useSessionHistory) {
          if (playedIdsRef.current.length > 0) {
            params.played_ids = playedIdsRef.current.slice(-100).join(',');
          }
          if (skippedIdsRef.current.length > 0) {
            params.skipped_ids = skippedIdsRef.current.slice(-20).join(',');
          }
        }
        const res = await axios.get<PersonalRadioResponse>('/api/extras/personal-radio', {
          params,
          withCredentials: true,
        });
        const payload = res.data;
        setData(payload);
        if (payload.items?.length) {
          setPersonalDjNotes(
            payload.items.map((it) => ({ trackId: it.track.id, note: it.dj_note }))
          );
        }
        if (payload.steer_note) {
          setLiveSteerToast(payload.steer_note);
        }
        return payload;
      } catch {
        return null;
      } finally {
        setLoading(false);
      }
    },
    [totalTrackCount, discovery, selectedClusterId, activeSteer]
  );

  // Initial lightweight fetch
  useEffect(() => {
    if (totalTrackCount >= 3 && !data) {
      fetchBatch();
    }
  }, [totalTrackCount, data, fetchBatch]);

  // Keep track of whether our Personal Radio session is currently playing
  useEffect(() => {
    if (!currentTrack) {
      setIsRadioSessionActive(false);
      return;
    }
    if (isRadioSessionActive && !radioTrackIdsRef.current.has(currentTrack.id)) {
      setIsRadioSessionActive(false);
    }
  }, [currentTrack, isRadioSessionActive]);

  // Reactive Skip-Steering & Seamless Queue Refill while Personal Radio is active
  useEffect(() => {
    if (!isRadioSessionActive || !currentTrack) return;

    const prev = prevTrackRef.current;
    if (prev && prev.id !== currentTrack.id) {
      if (!playedIdsRef.current.includes(prev.id)) {
        playedIdsRef.current.push(prev.id);
      }
      // Early skip (< 15s) -> record for reactive skip-steering
      if (prev.time > 0.4 && prev.time < 15) {
        if (!skippedIdsRef.current.includes(prev.id)) {
          skippedIdsRef.current.push(prev.id);
        }
        if (skippedIdsRef.current.length >= 2 && !refillInFlightRef.current) {
          refillInFlightRef.current = true;
          fetchBatch({
            useSessionHistory: true,
            seedTrackId: currentTrack.id,
            refresh: true,
          })
            .then((nextBatch) => {
              if (nextBatch && nextBatch.tracks.length > 0) {
                const filtered = nextBatch.tracks.filter((t) => t.id !== currentTrack.id);
                filtered.forEach((t) => radioTrackIdsRef.current.add(t.id));
                clearUpcomingQueue();
                appendToAutoQueue(filtered);
                // Reset skip streak after pivoting so we don't over-correct on every next track
                skippedIdsRef.current = [];
              }
            })
            .finally(() => {
              refillInFlightRef.current = false;
            });
        }
      }
    }

    // Endless radio queue refill when <= 3 tracks remain
    const remainingCount = queue.length - (queueIndex + 1);
    if (remainingCount <= 3 && !refillInFlightRef.current) {
      refillInFlightRef.current = true;
      fetchBatch({
        useSessionHistory: true,
        seedTrackId: currentTrack.id,
        refresh: true,
      })
        .then((nextBatch) => {
          if (nextBatch && nextBatch.tracks.length > 0) {
            const existingIds = new Set(queue.map((t) => t.id));
            const fresh = nextBatch.tracks.filter((t) => !existingIds.has(t.id));
            fresh.forEach((t) => radioTrackIdsRef.current.add(t.id));
            if (fresh.length > 0) {
              appendToAutoQueue(fresh);
            }
          }
        })
        .finally(() => {
          refillInFlightRef.current = false;
        });
    }
  }, [
    currentTrack,
    isRadioSessionActive,
    queue,
    queueIndex,
    fetchBatch,
    clearUpcomingQueue,
    appendToAutoQueue,
  ]);

  // Continuously remember the current track's playback position for accurate skip detection
  useEffect(() => {
    if (currentTrack) {
      prevTrackRef.current = { id: currentTrack.id, time: currentTime };
    }
  }, [currentTrack, currentTime]);

  if (totalTrackCount < 3 || !data || data.tracks.length === 0) {
    return null;
  }

  const startPersonalRadio = (batch: PersonalRadioResponse) => {
    if (!batch.tracks.length) return;
    radioTrackIdsRef.current = new Set(batch.tracks.map((t) => t.id));
    playedIdsRef.current = [batch.tracks[0].id];
    skippedIdsRef.current = [];
    setIsRadioSessionActive(true);
    playTrack(batch.tracks[0], batch.tracks, { materializedShuffle: true });
  };

  const handlePrimaryClick = async () => {
    if (isRadioSessionActive && currentTrack) {
      togglePlay();
      return;
    }
    if (data.tracks.length > 0) {
      startPersonalRadio(data);
    } else {
      const fresh = await fetchBatch({ refresh: true });
      if (fresh) startPersonalRadio(fresh);
    }
  };

  const handleSteer = async (nextSteer: SteerMode) => {
    const toggled = activeSteer === nextSteer ? null : nextSteer;
    setActiveSteer(toggled);
    if (!toggled) setLiveSteerToast(null);
    const fresh = await fetchBatch({
      steer: toggled,
      seedTrackId: currentTrack?.id ?? null,
      useSessionHistory: isRadioSessionActive,
      refresh: true,
    });
    if (!fresh || !fresh.tracks.length) return;
    if (isRadioSessionActive && currentTrack) {
      const upcoming = fresh.tracks.filter((t) => t.id !== currentTrack.id);
      upcoming.forEach((t) => radioTrackIdsRef.current.add(t.id));
      clearUpcomingQueue();
      appendToAutoQueue(upcoming);
    }
  };

  const handleClusterSelect = async (clusterId: string | null) => {
    setSelectedClusterId(clusterId);
    const fresh = await fetchBatch({
      cluster: clusterId,
      useSessionHistory: isRadioSessionActive,
      refresh: true,
    });
    if (!fresh || !fresh.tracks.length) return;
    if (isRadioSessionActive && currentTrack) {
      const upcoming = fresh.tracks.filter((t) => t.id !== currentTrack.id);
      upcoming.forEach((t) => radioTrackIdsRef.current.add(t.id));
      clearUpcomingQueue();
      appendToAutoQueue(upcoming);
    }
  };

  const handleDiscoveryChange = async (nextVal: number) => {
    setDiscovery(nextVal);
    const fresh = await fetchBatch({
      disc: nextVal,
      useSessionHistory: isRadioSessionActive,
      refresh: true,
    });
    if (!fresh || !fresh.tracks.length) return;
    if (isRadioSessionActive && currentTrack) {
      const upcoming = fresh.tracks.filter((t) => t.id !== currentTrack.id);
      upcoming.forEach((t) => radioTrackIdsRef.current.add(t.id));
      clearUpcomingQueue();
      appendToAutoQueue(upcoming);
    }
  };

  const currentItem = currentTrack
    ? data.items.find((it) => it.track.id === currentTrack.id)
    : null;
  const discoveryPct = Math.round(discovery * 100);

  return (
    <section className="rounded-2xl border border-white/10 bg-gradient-to-r from-cyan-500/[0.08] via-slate-900/70 to-fuchsia-500/[0.08] px-4 py-3.5 shadow-lg backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/25 to-fuchsia-500/25 border border-white/15 text-xl">
            {data.daypart.emoji}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-cyan-300 shrink-0" />
                Mein 1:1-Radio
              </h2>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/10 text-cyan-200">
                {data.daypart.label}
              </span>
              {data.active_cluster && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-300 bg-white/[0.06] px-2 py-0.5 rounded-full">
                  {data.active_cluster.emoji} {data.active_cluster.label}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {isRadioSessionActive && currentItem
                ? `${currentItem.badge} · ${currentItem.dj_note}`
                : `${data.clock_ratio.anchor} Anker · ${data.clock_ratio.comeback} Comebacks · ${data.clock_ratio.discovery} Entdeckungen · Wellen-Flow`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              expanded || isRadioSessionActive
                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
            }`}
            title="Stimmungs-Lenkrad & Sendestrecken"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Regie</span>
          </button>

          <button
            type="button"
            onClick={handlePrimaryClick}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-fuchsia-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md hover:brightness-110 active:scale-[0.98] transition disabled:opacity-60"
          >
            {isRadioSessionActive && isPlaying ? (
              <>
                <Pause className="w-4 h-4 fill-current" />
                Läuft
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                {isRadioSessionActive ? 'Weiter' : 'Starten'}
              </>
            )}
          </button>
        </div>
      </div>

      {liveSteerToast && (
        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-cyan-500/10 border border-cyan-400/25 px-3 py-1.5 text-xs text-cyan-200">
          <Sparkles className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
          <span className="truncate">{liveSteerToast}</span>
        </div>
      )}

      {(expanded || isRadioSessionActive) && (
        <div className="mt-3 pt-3 border-t border-white/10 space-y-3">
          {/* Live Stimmungs-Lenkrad */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
              Stimmung:
            </span>
            <button
              type="button"
              onClick={() => handleSteer('calmer')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                activeSteer === 'calmer'
                  ? 'border-purple-400/60 bg-purple-500/25 text-purple-100'
                  : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
              }`}
            >
              <Moon className="w-3 h-3" /> Ruhiger
            </button>
            <button
              type="button"
              onClick={() => handleSteer('more_drive')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                activeSteer === 'more_drive'
                  ? 'border-amber-400/60 bg-amber-500/25 text-amber-100'
                  : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
              }`}
            >
              <Flame className="w-3 h-3" /> Mehr Drive
            </button>
            {currentTrack && (
              <button
                type="button"
                onClick={() => handleSteer('more_like_this')}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                  activeSteer === 'more_like_this'
                    ? 'border-cyan-400/60 bg-cyan-500/25 text-cyan-100'
                    : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
                }`}
              >
                <Target className="w-3 h-3" /> Mehr davon
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                setActiveSteer(null);
                setLiveSteerToast(null);
                const fresh = await fetchBatch({ steer: null, refresh: true });
                if (fresh && isRadioSessionActive) startPersonalRadio(fresh);
              }}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10 transition"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Neu mischen
            </button>
          </div>

          {/* Multi-Cluster Sendestrecken */}
          {data.clusters.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                Sendestrecke:
              </span>
              <button
                type="button"
                onClick={() => handleClusterSelect(null)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                  selectedClusterId === null
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                    : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10'
                }`}
              >
                Auto ({data.daypart.emoji})
              </button>
              {data.clusters.map((cl) => (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => handleClusterSelect(cl.id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                    selectedClusterId === cl.id
                      ? 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-100'
                      : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {cl.emoji} {cl.label}
                </button>
              ))}
            </div>
          )}

          {/* Entdeckungs-Regler (Vertraut <-> Entdecken) */}
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 shrink-0">
              <Compass className="w-3.5 h-3.5 text-cyan-300" />
              Vertraut
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={10}
              value={discoveryPct}
              onChange={(e) => setDiscovery(Number(e.target.value) / 100)}
              onMouseUp={(e) => handleDiscoveryChange(Number((e.target as HTMLInputElement).value) / 100)}
              onTouchEnd={(e) => handleDiscoveryChange(Number((e.target as HTMLInputElement).value) / 100)}
              className="flex-1 h-1.5 accent-cyan-400 cursor-pointer"
              aria-label="Entdeckungs-Anteil im 1:1-Radio"
            />
            <span className="text-[11px] font-semibold text-slate-300 shrink-0 w-24 text-right">
              Entdecken ({discoveryPct}%)
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
