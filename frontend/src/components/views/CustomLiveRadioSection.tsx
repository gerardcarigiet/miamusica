'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { showToast } from '@/lib/appFeedback';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Radio,
  Play,
  Pause,
  Plus,
  Copy,
  Check,
  Trash2,
  Search,
  X,
  Users,
  Sparkles,
  Loader2,
  Music,
  Pencil,
  Monitor,
  Ban,
  ThumbsUp,
  UserX,
  ListMusic,
  ChevronDown,
  ChevronUp,
  Tag,
} from 'lucide-react';
import { Track } from '@/types';
import { useAuthStore } from '@/store/useAuthStore';
import { askConfirm } from '@/lib/appFeedback';
import { detectPlatform } from '@/hooks/usePlatform';

interface LiveNowPlaying {
  track_id: number;
  title: string;
  artist: string;
  album: string;
  cover_path?: string | null;
  elapsed_sec: number;
  duration: number;
  remaining_sec: number;
}

interface CustomRadioItem {
  id: number;
  name: string;
  description: string;
  variety: number;
  seed_track_ids: number[];
  seed_tracks: { id: number; title: string; artist: string; cover_path?: string | null }[];
  blocked_track_ids?: number[];
  blocked_tracks?: { id: number; title: string; artist: string }[];
  blocked_artists?: string[];
  theme_keywords?: string;
  theme_strict?: boolean;
  stream_token: string;
  stream_path: string;
  listener_count: number;
  now_playing: LiveNowPlaying | null;
  upcoming: { track_id: number; title: string; artist: string; cover_path?: string | null }[];
  created_by_user_id: number;
  created_by_username: string;
}

interface CustomLiveRadioSectionProps {
  tracks: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onTogglePlay: () => void;
}

export default function CustomLiveRadioSection({
  tracks,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
}: CustomLiveRadioSectionProps) {
  const { user } = useAuthStore();
  const [stations, setStations] = useState<CustomRadioItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copiedSignageId, setCopiedSignageId] = useState<number | null>(null);
  const [expandedProgramIds, setExpandedProgramIds] = useState<number[]>([]);
  const [trainingBusyKey, setTrainingBusyKey] = useState<string | null>(null);
  const [trainingMsgByStation, setTrainingMsgByStation] = useState<Record<number, string>>({});

  // Create / Edit modal state
  const [showCreate, setShowCreate] = useState(false);
  const [editingStation, setEditingStation] = useState<CustomRadioItem | null>(null);
  const [mounted, setMounted] = useState(false);
  const [name, setName] = useState('');
  const [variety, setVariety] = useState(0.35);
  const [seedIds, setSeedIds] = useState<number[]>([]);
  const [seedSearch, setSeedSearch] = useState('');
  const [themeKeywords, setThemeKeywords] = useState('');
  const [themeStrict, setThemeStrict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const openCreateModal = () => {
    setEditingStation(null);
    setName('');
    setVariety(0.35);
    setSeedIds([]);
    setSeedSearch('');
    setThemeKeywords('');
    setThemeStrict(false);
    setErrMsg('');
    setShowCreate(true);
  };

  const openEditModal = (st: CustomRadioItem) => {
    setEditingStation(st);
    setName(st.name);
    setVariety(typeof st.variety === 'number' ? st.variety : 0.35);
    setSeedIds([...st.seed_track_ids]);
    setSeedSearch('');
    setThemeKeywords(st.theme_keywords || '');
    setThemeStrict(Boolean(st.theme_strict));
    setErrMsg('');
    setShowCreate(true);
  };

  const toggleProgramDrawer = (stationId: number) => {
    setExpandedProgramIds((prev) =>
      prev.includes(stationId) ? prev.filter((id) => id !== stationId) : [...prev, stationId]
    );
  };

  const handleStationFeedback = async (
    stationId: number,
    payload: { action: 'block_track' | 'unblock_track' | 'block_artist' | 'unblock_artist' | 'promote_seed'; track_id?: number; artist?: string },
    successMsg: string
  ) => {
    const busyKey = `${stationId}:${payload.action}:${payload.track_id || payload.artist || ''}`;
    setTrainingBusyKey(busyKey);
    try {
      const res = await axios.post(`/api/custom-radios/${stationId}/feedback`, payload, {
        withCredentials: true,
      });
      if (res?.data) {
        setStations((prev) => prev.map((s) => (s.id === stationId ? res.data : s)));
        if (editingStation && editingStation.id === stationId) {
          setEditingStation(res.data);
          setSeedIds([...(res.data.seed_track_ids || [])]);
        }
      }
      setTrainingMsgByStation((prev) => ({ ...prev, [stationId]: successMsg }));
      setTimeout(() => {
        setTrainingMsgByStation((prev) => {
          if (prev[stationId] !== successMsg) return prev;
          const next = { ...prev };
          delete next[stationId];
          return next;
        });
      }, 4500);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || 'Training konnte nicht gespeichert werden.';
      setTrainingMsgByStation((prev) => ({ ...prev, [stationId]: msg }));
    } finally {
      setTrainingBusyKey(null);
    }
  };

  const closeModal = () => {
    setShowCreate(false);
    setEditingStation(null);
    setErrMsg('');
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadStations = useCallback(async () => {
    try {
      const res = await axios.get('/api/custom-radios', { withCredentials: true });
      setStations(Array.isArray(res.data) ? res.data : []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    loadStations();
    const { isMobile } = detectPlatform();
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadStations();
    }, isMobile ? 45000 : 15000);
    return () => clearInterval(iv);
  }, [user, loadStations]);

  const filteredSeedTracks = useMemo(() => {
    const q = seedSearch.trim().toLowerCase();
    const list = q
      ? tracks.filter(
          (t) =>
            (t.title || '').toLowerCase().includes(q) ||
            (t.artist || '').toLowerCase().includes(q) ||
            (t.genre || '').toLowerCase().includes(q)
        )
      : tracks;
    return list.slice(0, 60);
  }, [tracks, seedSearch]);

  const toggleSeed = (id: number) => {
    setSeedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 50) return prev;
      return [...prev, id];
    });
  };

  const selectedSeedTracks = useMemo(() => {
    const byId = new Map<number, { id: number; title: string; artist: string }>();
    for (const tr of tracks) {
      byId.set(tr.id, { id: tr.id, title: tr.title, artist: tr.artist });
    }
    if (editingStation) {
      for (const st of editingStation.seed_tracks) {
        if (!byId.has(st.id)) {
          byId.set(st.id, { id: st.id, title: st.title, artist: st.artist });
        }
      }
    }
    return seedIds
      .map((id) => byId.get(id))
      .filter((x): x is { id: number; title: string; artist: string } => Boolean(x));
  }, [seedIds, tracks, editingStation]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    if (!name.trim()) {
      setErrMsg('Bitte gib einen Sendernamen ein.');
      return;
    }
    if (seedIds.length === 0) {
      setErrMsg('Bitte wähle mindestens 1 Seed-Song (empfohlen: 5–10) aus.');
      return;
    }
    setSaving(true);
    try {
      if (editingStation) {
        await axios.patch(
          `/api/custom-radios/${editingStation.id}`,
          {
            name: name.trim(),
            seed_track_ids: seedIds,
            variety,
            theme_keywords: themeKeywords.trim(),
            theme_strict: themeStrict,
          },
          { withCredentials: true }
        );
      } else {
        await axios.post(
          '/api/custom-radios',
          {
            name: name.trim(),
            seed_track_ids: seedIds,
            variety,
            theme_keywords: themeKeywords.trim(),
            theme_strict: themeStrict,
          },
          { withCredentials: true }
        );
      }
      setName('');
      setSeedIds([]);
      setSeedSearch('');
      setEditingStation(null);
      setShowCreate(false);
      await loadStations();
    } catch (err: any) {
      setErrMsg(
        err?.response?.data?.detail ||
          (editingStation ? 'Sender konnte nicht aktualisiert werden.' : 'Sender konnte nicht erstellt werden.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number, stationName: string) => {
    if (!(await askConfirm(`24/7-Sender „${stationName}“ wirklich löschen?`, { title: 'Sender löschen', confirmLabel: 'Löschen' }))) return;
    try {
      await axios.delete(`/api/custom-radios/${id}`, { withCredentials: true });
      setStations((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  const handlePlayStation = (st: CustomRadioItem) => {
    const virtualId = 998000 + st.id;
    if (currentTrack?.id === virtualId) {
      onTogglePlay();
      return;
    }
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const liveUrl = `${origin}${st.stream_path}&_t=${Date.now()}`;
    const npTitle = st.now_playing ? `${st.name} · ${st.now_playing.title}` : st.name;
    const npArtist = st.now_playing ? `${st.now_playing.artist} (24/7 Live)` : 'MiaMusica 24/7 Live-Radio';

    const virtualTrack: Track = {
      id: virtualId,
      title: npTitle,
      artist: npArtist,
      album: 'Web Radio',
      duration: 0,
      file_path: liveUrl,
      cover_path: st.now_playing?.cover_path || st.seed_tracks[0]?.cover_path || undefined,
      file_format: 'mp3',
      created_at: new Date().toISOString(),
    };
    onPlayTrack(virtualTrack, [virtualTrack]);
    setTimeout(() => loadStations(), 2500);
  };

  const copyTextSafely = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    }
  };

  const handleCopyStreamUrl = async (st: CustomRadioItem) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const fullUrl = `${origin}${st.stream_path}`;
    const ok = await copyTextSafely(fullUrl);
    if (ok) {
      setCopiedId(st.id);
      setTimeout(() => setCopiedId(null), 2500);
    } else {
      showToast('Stream-URL konnte nicht automatisch kopiert werden.', 'error');
    }
  };

  const handleCopySignageUrl = async (st: CustomRadioItem) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    let token = '';
    try {
      const parsed = new URL(st.stream_path, origin || 'http://localhost');
      token = parsed.searchParams.get('token') || '';
    } catch {
      token = '';
    }
    const qs = new URLSearchParams({ station: String(st.id) });
    if (token) qs.set('token', token);
    const signageUrl = `${origin}/signage?${qs.toString()}`;
    const ok = await copyTextSafely(signageUrl);
    if (ok) {
      setCopiedSignageId(st.id);
      setTimeout(() => setCopiedSignageId(null), 2500);
    } else {
      showToast('Signage-URL konnte nicht automatisch kopiert werden.', 'error');
    }
  };

  if (!user) return null;

  return (
    <div className="scratchy-glass-card rounded-2xl p-4 space-y-3.5 font-mono border border-cyan-500/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-rose-400 via-amber-300 to-cyan-300 flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <span>Eigene 24/7 Live-Sender (Nonstop)</span>
          </h2>
          <p className="text-[11px] text-slate-400">
            5–10 Songs vorgeben → synchroner 24/7-MP3-Livestream für App, Sonos, WLAN-Radio &amp; Auto
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 via-pink-600 to-cyan-600 hover:from-rose-500 hover:to-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-[0_0_14px_rgba(244,63,94,0.3)] transition"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Neuer 24/7-Sender</span>
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-4">
          <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
        </div>
      ) : stations.length === 0 ? (
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 text-center space-y-1.5">
          <p className="text-xs font-bold text-slate-200">Noch kein eigener 24/7-Sender angelegt</p>
          <p className="text-[11px] text-slate-400">
            Wähle 5–10 Lieblingssongs als Vorlage — MiaMusica baut daraus automatisch dein werbefreies Endlos-Radio (0 % Serverlast im Leerlauf).
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stations.map((st) => {
            const virtualId = 998000 + st.id;
            const isStationPlaying = isPlaying && currentTrack?.id === virtualId;
            const canDelete = user.role === 'admin' || st.created_by_user_id === user.id;

            return (
              <div
                key={st.id}
                className="p-3.5 rounded-2xl bg-slate-900/80 border border-cyan-500/30 hover:border-pink-400/60 transition flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {st.now_playing?.cover_path ? (
                      <img
                        src={st.now_playing.cover_path}
                        alt={st.name}
                        className="w-12 h-12 rounded-xl object-cover border border-pink-500/40 flex-shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-rose-600/30 to-cyan-600/30 border border-rose-400/40 flex items-center justify-center text-rose-300 flex-shrink-0">
                        <Radio className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/50 text-[9px] font-black text-rose-300 uppercase">
                          LIVE 24/7
                        </span>
                        {st.listener_count > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-bold">
                            <Users className="w-3 h-3" />
                            {st.listener_count}
                          </span>
                        )}
                        {st.theme_keywords && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[9px] font-bold text-amber-200"
                            title={`Themen-Filter: ${st.theme_keywords}`}
                          >
                            🎯 {st.theme_strict ? 'Strikt' : 'Thema'}
                          </span>
                        )}
                        {((st.blocked_track_ids?.length || 0) + (st.blocked_artists?.length || 0)) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] font-bold text-slate-300">
                            🚫 {(st.blocked_track_ids?.length || 0) + (st.blocked_artists?.length || 0)}
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-xs text-white truncate mt-0.5">{st.name}</h3>
                      {st.now_playing ? (
                        <p className="text-[11px] text-cyan-300 truncate">
                          ♪ {st.now_playing.title} — {st.now_playing.artist}
                        </p>
                      ) : (
                        <p className="text-[10px] text-slate-400 truncate">Bereit zum Einschalten</p>
                      )}
                      {st.upcoming?.[0] && (
                        <p className="text-[10px] text-slate-500 truncate">
                          Danach: {st.upcoming[0].title}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePlayStation(st)}
                    className={`p-2.5 rounded-full text-white shadow-lg flex-shrink-0 transition ${
                      isStationPlaying
                        ? 'bg-gradient-to-r from-cyan-500 to-pink-500 animate-pulse'
                        : 'bg-rose-600 hover:bg-rose-500'
                    }`}
                    title={isStationPlaying ? 'Live-Stream pausieren' : 'Live-Sender einschalten'}
                  >
                    {isStationPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyStreamUrl(st)}
                      className="px-2.5 py-1 rounded-lg bg-slate-950/80 hover:bg-cyan-950/60 border border-slate-700 hover:border-cyan-400/50 text-[10px] font-bold text-cyan-300 flex items-center gap-1 transition"
                      title="Private MP3-Livestream-URL für Sonos, Internetradio oder VLC kopieren"
                    >
                      {copiedId === st.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">Stream-URL kopiert!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Sonos / Radio-URL</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopySignageUrl(st)}
                      className="px-2.5 py-1 rounded-lg bg-slate-950/80 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-400/50 text-[10px] font-bold text-rose-300 flex items-center gap-1 transition"
                      title="Login-freie Digital-Signage-URL (/signage) für TV, Fire TV Stick oder Desktop kopieren"
                    >
                      {copiedSignageId === st.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">Signage-Link kopiert!</span>
                        </>
                      ) : (
                        <>
                          <Monitor className="w-3 h-3" />
                          <span>Signage-Link</span>
                        </>
                      )}
                    </button>

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => toggleProgramDrawer(st.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition ${
                          expandedProgramIds.includes(st.id)
                            ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                            : 'bg-slate-950/80 hover:bg-amber-950/50 border-slate-700 hover:border-amber-400/50 text-amber-300'
                        }`}
                        title="Nächste Songs anzeigen & Sender trainieren (Songs/Künstler sperren oder als Seed übernehmen)"
                      >
                        <ListMusic className="w-3 h-3" />
                        <span>Programm &amp; Training</span>
                        {expandedProgramIds.includes(st.id) ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    {canDelete ? (
                      <button
                        type="button"
                        onClick={() => openEditModal(st)}
                        className="px-2 py-1 rounded-lg bg-slate-950/70 hover:bg-purple-950/60 border border-slate-700 hover:border-purple-400/60 text-purple-200 font-bold flex items-center gap-1 transition"
                        title="Seeds, Name & Abwechslung bearbeiten"
                      >
                        <Pencil className="w-3 h-3 text-cyan-300" />
                        <span>{st.seed_track_ids.length} Seeds</span>
                      </button>
                    ) : (
                      <span>{st.seed_track_ids.length} Seeds</span>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(st.id, st.name)}
                        className="p-1 text-slate-500 hover:text-rose-400 transition"
                        title="Sender löschen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Live Program & Station Training Panel */}
                {canDelete && expandedProgramIds.includes(st.id) && (
                  <div className="pt-2.5 border-t border-slate-800/90 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                        Programm-Vorschau &amp; Sender-Training
                      </span>
                      <span className="text-[9px] text-slate-400">
                        👍 = als Seed · 🚫 = Song sperren · 👤× = Künstler sperren
                      </span>
                    </div>

                    {trainingMsgByStation[st.id] && (
                      <p className="text-[10px] text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-lg px-2 py-1">
                        {trainingMsgByStation[st.id]}
                      </p>
                    )}

                    <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                      {[
                        ...(st.now_playing
                          ? [{ ...st.now_playing, isCurrent: true }]
                          : []),
                        ...(st.upcoming || []).map((u) => ({ ...u, isCurrent: false })),
                      ].map((slot, idx) => {
                        const isSeed = st.seed_track_ids.includes(slot.track_id);
                        const busyPromote = trainingBusyKey === `${st.id}:promote_seed:${slot.track_id}`;
                        const busyBlock = trainingBusyKey === `${st.id}:block_track:${slot.track_id}`;
                        const busyArtist = trainingBusyKey === `${st.id}:block_artist:${slot.artist}`;
                        return (
                          <div
                            key={`${slot.track_id}-${idx}`}
                            className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-[11px] ${
                              slot.isCurrent
                                ? 'bg-cyan-950/35 border-cyan-500/40'
                                : 'bg-slate-950/70 border-slate-800/90'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {slot.isCurrent && (
                                  <span className="px-1 py-0.2 rounded bg-rose-500/25 text-rose-200 text-[9px] font-black flex-shrink-0">
                                    LIVE
                                  </span>
                                )}
                                <p className="text-slate-100 font-bold truncate">{slot.title}</p>
                                {isSeed && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[9px] font-bold flex-shrink-0">
                                    Seed
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 truncate">{slot.artist}</p>
                            </div>

                            <div className="flex items-center gap-1 flex-shrink-0">
                              {!isSeed && (
                                <button
                                  type="button"
                                  disabled={Boolean(trainingBusyKey)}
                                  onClick={() =>
                                    handleStationFeedback(
                                      st.id,
                                      { action: 'promote_seed', track_id: slot.track_id },
                                      `👍 „${slot.title}“ als Seed für ${st.name} übernommen!`
                                    )
                                  }
                                  className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 disabled:opacity-40 transition"
                                  title="Passt perfekt – als zusätzlichen Seed übernehmen"
                                >
                                  {busyPromote ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <ThumbsUp className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={Boolean(trainingBusyKey)}
                                onClick={() =>
                                  handleStationFeedback(
                                    st.id,
                                    { action: 'block_track', track_id: slot.track_id },
                                    `🚫 „${slot.title}“ für ${st.name} gesperrt – Programm aktualisiert.`
                                  )
                                }
                                className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/40 text-rose-300 disabled:opacity-40 transition"
                                title="Song für diesen Sender sperren (Negativ-Training)"
                              >
                                {busyBlock ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Ban className="w-3 h-3" />
                                )}
                              </button>
                              {slot.artist && (
                                <button
                                  type="button"
                                  disabled={Boolean(trainingBusyKey)}
                                  onClick={() =>
                                    handleStationFeedback(
                                      st.id,
                                      { action: 'block_artist', artist: slot.artist },
                                      `🚫 Künstler „${slot.artist}“ für ${st.name} gesperrt.`
                                    )
                                  }
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 border border-slate-700 hover:border-rose-400/50 text-slate-300 hover:text-rose-200 disabled:opacity-40 transition"
                                  title={`Künstler „${slot.artist}“ für diesen Sender sperren`}
                                >
                                  {busyArtist ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <UserX className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Blocked tracks & artists chips (1-click unblock) */}
                    {((st.blocked_tracks?.length || 0) > 0 || (st.blocked_artists?.length || 0) > 0) && (
                      <div className="pt-1.5 space-y-1">
                        <p className="text-[9px] uppercase tracking-wider text-slate-400 font-bold">
                          Für diesen Sender gesperrt (Klick zum Entsperren):
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {(st.blocked_tracks || []).map((bt) => (
                            <button
                              key={`bt-${bt.id}`}
                              type="button"
                              onClick={() =>
                                handleStationFeedback(
                                  st.id,
                                  { action: 'unblock_track', track_id: bt.id },
                                  `✅ „${bt.title}“ wieder entsperrt.`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-[10px] text-rose-200 transition"
                              title="Song wieder entsperren"
                            >
                              <span className="truncate max-w-[160px]">🚫 {bt.title}</span>
                              <X className="w-2.5 h-2.5 flex-shrink-0" />
                            </button>
                          ))}
                          {(st.blocked_artists || []).map((ba) => (
                            <button
                              key={`ba-${ba}`}
                              type="button"
                              onClick={() =>
                                handleStationFeedback(
                                  st.id,
                                  { action: 'unblock_artist', artist: ba },
                                  `✅ Künstler „${ba}“ wieder entsperrt.`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] text-slate-200 transition"
                              title="Künstler wieder entsperren"
                            >
                              <span className="truncate max-w-[140px]">👤× {ba}</span>
                              <X className="w-2.5 h-2.5 flex-shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit 24/7 Station Modal */}
      {showCreate &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-mono"
            onClick={closeModal}
          >
            <div
              className="relative w-full max-w-lg max-h-[88vh] bg-[#0e071b]/95 border border-rose-500/50 rounded-3xl shadow-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-purple-500/30 bg-gradient-to-r from-rose-950/50 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-rose-400" />
                  <h3 className="text-sm font-black text-white">
                    {editingStation ? '24/7-Sender & Seeds bearbeiten' : 'Neuen 24/7 Live-Sender erstellen'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {errMsg && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-300 text-xs font-bold">
                    {errMsg}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                    Sendername
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="z. B. Radio Mia Chill 24/7 oder 80er Nonstop"
                    className="w-full bg-[#0a0512] border border-purple-500/35 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                    <span>Entdecker-Faktor (Abwechslung)</span>
                    <span className="text-cyan-300">
                      {variety <= 0.25 ? 'Strikt am Vibe' : variety <= 0.6 ? 'Ausgewogen' : 'Abwechslungsreich'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={variety}
                    onChange={(e) => setVariety(parseFloat(e.target.value))}
                    className="w-full accent-rose-500"
                  />
                </div>

                {/* Theme / Keyword Filter */}
                <div className="space-y-2 p-3 rounded-xl bg-slate-950/70 border border-amber-500/30">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Themen- &amp; Stichwort-Filter (optional)</span>
                  </div>
                  <input
                    type="text"
                    value={themeKeywords}
                    onChange={(e) => setThemeKeywords(e.target.value)}
                    placeholder="z. B. christmas, xmas, weihnacht, winter, santa, snow"
                    className="w-full bg-[#0a0512] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={themeStrict}
                      onChange={(e) => setThemeStrict(e.target.checked)}
                      className="rounded accent-amber-500"
                    />
                    <span>
                      Strikter Themen-Filter <span className="text-slate-500">(nur Seeds &amp; Songs mit passendem Stichwort)</span>
                    </span>
                  </label>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                      Seed-Songs wählen (empfohlen: 5–10, max. 50)
                    </label>
                    <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-[10px] font-bold text-cyan-200">
                      {seedIds.length} gewählt
                    </span>
                  </div>

                  {/* Active Seed Chips — 1-click remove */}
                  {selectedSeedTracks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 rounded-xl bg-slate-950/70 border border-purple-500/25 max-h-28 overflow-y-auto">
                      {selectedSeedTracks.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-[10px] text-rose-100 max-w-full"
                        >
                          <span className="truncate max-w-[180px]">
                            {s.title} <span className="text-rose-300/80">· {s.artist}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleSeed(s.id)}
                            className="p-0.5 rounded-full hover:bg-rose-500/40 text-rose-200 transition"
                            title="Seed entfernen"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={seedSearch}
                      onChange={(e) => setSeedSearch(e.target.value)}
                      placeholder="Titel, Künstler oder Genre suchen..."
                      className="w-full bg-[#0a0512] border border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                    {filteredSeedTracks.map((tr) => {
                      const selected = seedIds.includes(tr.id);
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => toggleSeed(tr.id)}
                          className={`w-full flex items-center justify-between gap-2 p-2 rounded-xl border text-left transition ${
                            selected
                              ? 'bg-rose-500/20 border-rose-400/60 text-white'
                              : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {tr.cover_path ? (
                              <img
                                src={tr.cover_path}
                                alt={tr.title}
                                className="w-8 h-8 rounded-lg object-cover flex-shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center flex-shrink-0">
                                <Music className="w-3.5 h-3.5 text-slate-400" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{tr.title}</p>
                              <p className="text-[10px] text-pink-400 truncate">{tr.artist}</p>
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black flex-shrink-0 ${
                              selected
                                ? 'bg-rose-500 text-white'
                                : 'bg-slate-800 text-slate-500'
                            }`}
                          >
                            {selected ? '✓' : '+'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || !name.trim() || seedIds.length === 0}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-rose-600 via-pink-600 to-cyan-500 hover:from-rose-500 hover:to-cyan-400 disabled:opacity-45 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{editingStation ? 'Speichere Änderungen...' : 'Starte 24/7-Sender...'}</span>
                    </>
                  ) : (
                    <>
                      <Radio className="w-4 h-4" />
                      <span>{editingStation ? 'Seeds & Sender speichern' : '24/7 Live-Sender starten'}</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
