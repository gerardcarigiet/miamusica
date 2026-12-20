'use client';

import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Activity,
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronRight,
  Compass,
  Download,
  ListMusic,
  Loader2,
  Lock,
  Pencil,
  Play,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { Track } from '@/types';
import SwipeableTrackRow from '@/components/SwipeableTrackRow';
import MoodRadarModal from '@/components/MoodRadarModal';
import { usePlayerStore, isVirtualRadioTrack } from '@/store/usePlayerStore';

interface DnaMixResponse {
  unlocked: boolean;
  username: string;
  signal_score: number;
  required_signals: number;
  unique_tracks: number;
  min_unique_tracks: number;
  plays_count: number;
  likes_count: number;
  dislikes_count: number;
  favorites_count: number;
  dna: {
    avg_bpm: number;
    avg_energy: number;
    avg_valence: number;
    top_key: string | null;
    top_mood: string | null;
  };
  tracks: Track[];
}

interface HarmonicMixResponse {
  seed: Track | null;
  tracks: Track[];
  info: string;
}

function sortTracksHarmonically(tracks: Track[]): Track[] {
  if (tracks.length <= 2) return tracks;
  const remaining = [...tracks];
  // Start with the first analyzed track (or track 0)
  const startIdx = Math.max(0, remaining.findIndex((t) => t.bpm != null));
  const ordered: Track[] = [remaining.splice(startIdx, 1)[0]];

  while (remaining.length > 0) {
    const cur = ordered[ordered.length - 1];
    const curBpm = cur.bpm || 115;
    const curEnergy = cur.energy ?? 0.5;
    let bestIdx = 0;
    let bestScore = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const cBpm = cand.bpm || curBpm;
      const bpmDiff = Math.min(
        Math.abs(cBpm - curBpm),
        Math.abs(cBpm * 2 - curBpm),
        Math.abs(cBpm / 2 - curBpm)
      );
      const energyDiff = Math.abs((cand.energy ?? 0.5) - curEnergy);
      const sameKeyBonus = cur.camelot_key && cand.camelot_key === cur.camelot_key ? -1.5 : 0;
      const score = bpmDiff / 10 + energyDiff * 3 + sameKeyBonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

export interface PlaylistItemView {
  id: number;
  name: string;
  user_id: number;
  track_count: number;
  is_shared?: boolean;
  owner_username?: string;
}

interface PlaylistsViewProps {
  playlists: PlaylistItemView[];
  batchOfflineStatus: string;
  showPlaylistModal: boolean;
  setShowPlaylistModal: (v: boolean) => void;
  newPlaylistName: string;
  setNewPlaylistName: (v: string) => void;
  newPlaylistShared: boolean;
  setNewPlaylistShared: (v: boolean) => void;
  onCreatePlaylist: (e: React.FormEvent) => void;
  onPlayPlaylist: (id: number) => void;
  onOfflinePlaylist: (pl: PlaylistItemView) => void;
  onTogglePlaylistShare: (id: number) => void;
  onRenamePlaylist?: (id: number, newName: string) => Promise<{ ok: boolean; error?: string }>;
  showAddToPlaylistModal: boolean;
  setShowAddToPlaylistModal: (v: boolean) => void;
  selectedTrackForPlaylist: Track | null;
  onAddTrackToPlaylist: (playlistId: number) => void;
  renderTrackItem?: (track: Track, contextQueue?: Track[]) => React.ReactNode;
  onPlayTrack?: (track: Track, queue: Track[]) => void;
}

export default function PlaylistsView({
  playlists,
  batchOfflineStatus,
  showPlaylistModal,
  setShowPlaylistModal,
  newPlaylistName,
  setNewPlaylistName,
  newPlaylistShared,
  setNewPlaylistShared,
  onCreatePlaylist,
  onPlayPlaylist,
  onOfflinePlaylist,
  onTogglePlaylistShare,
  onRenamePlaylist,
  renderTrackItem,
  onPlayTrack,
}: PlaylistsViewProps) {
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [undoItem, setUndoItem] = useState<{ playlistId: number; playlistName: string; track: Track } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Rename state (works inline in detail view and via modal on overview cards)
  const [editingTitle, setEditingTitle] = useState(false);
  const [renameModalPlaylist, setRenameModalPlaylist] = useState<PlaylistItemView | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState('');

  // Smart-Mix state (per-user Music DNA Mix + Harmonic Auto-DJ Mix)
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const [activeSmartMix, setActiveSmartMix] = useState<'dna' | 'harmonic' | null>(null);
  const [dnaMix, setDnaMix] = useState<DnaMixResponse | null>(null);
  const [harmonicMix, setHarmonicMix] = useState<HarmonicMixResponse | null>(null);
  const [loadingDnaMix, setLoadingDnaMix] = useState(false);
  const [loadingHarmonicMix, setLoadingHarmonicMix] = useState(false);
  const [savingSmartMix, setSavingSmartMix] = useState(false);
  const [smartMixNotice, setSmartMixNotice] = useState('');
  const [showMoodRadarModal, setShowMoodRadarModal] = useState(false);

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  const fetchDnaMix = async (reshuffle = false) => {
    setLoadingDnaMix(true);
    try {
      const res = await axios.get('/api/extras/dna-mix', {
        params: { limit: 25, reshuffle },
        withCredentials: true,
      });
      setDnaMix(res.data);
    } catch {
      // ignore
    } finally {
      setLoadingDnaMix(false);
    }
  };

  const fetchHarmonicMix = async (reshuffle = false) => {
    setLoadingHarmonicMix(true);
    try {
      const seedId =
        !reshuffle && currentTrack && !isVirtualRadioTrack(currentTrack) ? currentTrack.id : undefined;
      const res = await axios.get('/api/extras/harmonic-mix', {
        params: { limit: 20, reshuffle, ...(seedId ? { seed_track_id: seedId } : {}) },
        withCredentials: true,
      });
      setHarmonicMix(res.data);
    } catch {
      // ignore
    } finally {
      setLoadingHarmonicMix(false);
    }
  };

  useEffect(() => {
    fetchDnaMix(false);
    fetchHarmonicMix(false);
  }, []);

  const handleSaveSmartMixAsPlaylist = async (defaultName: string, tracksToSave: Track[]) => {
    if (!tracksToSave.length || savingSmartMix) return;
    setSavingSmartMix(true);
    setSmartMixNotice('');
    try {
      const created = await axios.post(
        '/api/playlists',
        { name: defaultName, is_shared: false },
        { withCredentials: true }
      );
      const newId = created.data?.id;
      if (newId) {
        for (const tr of tracksToSave) {
          await axios.post(`/api/playlists/${newId}/tracks/${tr.id}`, {}, { withCredentials: true }).catch(() => {});
        }
        window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
        setSmartMixNotice(`✓ Als Playlist „${defaultName}“ gespeichert!`);
        window.setTimeout(() => setSmartMixNotice(''), 4000);
      }
    } catch {
      setSmartMixNotice('Speichern fehlgeschlagen.');
    } finally {
      setSavingSmartMix(false);
    }
  };

  const loadPlaylistTracks = async (playlistId: number) => {
    setLoadingTracks(true);
    try {
      const res = await axios.get(`/api/playlists/${playlistId}/tracks`, { withCredentials: true });
      setPlaylistTracks(Array.isArray(res.data) ? res.data : []);
    } catch {
      setPlaylistTracks([]);
    } finally {
      setLoadingTracks(false);
    }
  };

  useEffect(() => {
    setEditingTitle(false);
    setRenameError('');
    if (selectedPlaylistId !== null) {
      loadPlaylistTracks(selectedPlaylistId);
    } else {
      setPlaylistTracks([]);
    }
  }, [selectedPlaylistId]);

  const startInlineRename = (pl: PlaylistItemView) => {
    setRenameValue(pl.name);
    setRenameError('');
    setEditingTitle(true);
  };

  const openRenameModal = (pl: PlaylistItemView) => {
    setRenameValue(pl.name);
    setRenameError('');
    setRenameModalPlaylist(pl);
  };

  const submitRename = async (playlistId: number, currentName: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('Der Titel darf nicht leer sein.');
      return;
    }
    if (trimmed === currentName) {
      setEditingTitle(false);
      setRenameModalPlaylist(null);
      setRenameError('');
      return;
    }
    if (!onRenamePlaylist || renameSaving) return;
    setRenameSaving(true);
    setRenameError('');
    const result = await onRenamePlaylist(playlistId, trimmed);
    setRenameSaving(false);
    if (result.ok) {
      setEditingTitle(false);
      setRenameModalPlaylist(null);
    } else {
      setRenameError(result.error || 'Umbenennen fehlgeschlagen.');
    }
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const handleRemoveTrackFromPlaylist = async (playlistId: number, playlistName: string, track: Track) => {
    // Optimistic removal
    setPlaylistTracks((prev) => prev.filter((t) => t.id !== track.id));
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoItem({ playlistId, playlistName, track });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoItem(null);
    }, 4500);

    try {
      await axios.delete(`/api/playlists/${playlistId}/tracks/${track.id}`, { withCredentials: true });
      window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
    } catch {
      // Revert if server failed
      loadPlaylistTracks(playlistId);
      setUndoItem(null);
    }
  };

  const handleUndoRemove = async () => {
    if (!undoItem) return;
    const { playlistId, track } = undoItem;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoItem(null);
    try {
      await axios.post(`/api/playlists/${playlistId}/tracks/${track.id}`, {}, { withCredentials: true });
      window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
      if (selectedPlaylistId === playlistId) {
        loadPlaylistTracks(playlistId);
      }
    } catch {
      // ignore
    }
  };

  // Smart-Mix Detail View (DNA Mix or Harmonic Auto-DJ Mix)
  if (activeSmartMix) {
    const isDna = activeSmartMix === 'dna';
    const smartTracks = isDna ? dnaMix?.tracks || [] : harmonicMix?.tracks || [];
    const smartLoading = isDna ? loadingDnaMix : loadingHarmonicMix;
    const smartTitle = isDna ? 'Dein Musik-DNA-Mix' : 'Harmonischer Auto-DJ Mix';
    const smartSubtitle = isDna
      ? `${smartTracks.length} Titel · ${dnaMix?.dna.avg_bpm || 0} BPM · ${dnaMix?.dna.avg_energy || 0}% Energie${
          dnaMix?.dna.top_key ? ` · ${dnaMix.dna.top_key}` : ''
        }`
      : harmonicMix?.info || `${smartTracks.length} harmonisch abgestimmte Titel`;
    const saveName = isDna
      ? `DNA-Mix (${new Date().toLocaleDateString('de-CH')})`
      : `Auto-DJ Mix (${new Date().toLocaleDateString('de-CH')})`;

    return (
      <div className="space-y-3">
        <div className="scratchy-glass-card rounded-2xl p-3.5 sm:p-4 border border-cyan-500/35 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveSmartMix(null);
                setSmartMixNotice('');
              }}
              className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-white transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Alle Playlists</span>
            </button>

            <span className="px-2.5 py-1 rounded-lg border text-[11px] font-bold bg-cyan-500/15 border-cyan-400/40 text-cyan-200">
              {isDna ? '🧬 Persönlicher Smart-Mix' : '🎛️ Auto-DJ Smart-Mix'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-11 h-11 rounded-xl border flex items-center justify-center flex-shrink-0 ${
                  isDna
                    ? 'bg-gradient-to-br from-cyan-600/30 to-pink-600/30 border-cyan-400/40 text-cyan-200'
                    : 'bg-gradient-to-br from-emerald-600/30 to-cyan-600/30 border-emerald-400/40 text-emerald-200'
                }`}
              >
                {isDna ? <Activity className="w-5 h-5" /> : <Wand2 className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">{smartTitle}</h2>
                <p className="text-xs text-slate-400 truncate">{smartSubtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {isDna && (
                <button
                  type="button"
                  onClick={() => setShowMoodRadarModal(true)}
                  className="px-2.5 py-2.5 rounded-xl bg-slate-900/80 hover:bg-purple-950/60 border border-slate-700 hover:border-purple-400 text-purple-200 text-xs font-bold flex items-center gap-1.5 transition"
                  title="Stimmung im Stimmungs-Radar anpassen"
                >
                  <Compass className="w-4 h-4 text-cyan-300" />
                  <span className="hidden sm:inline">Stimmungs-Radar</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => (isDna ? fetchDnaMix(true) : fetchHarmonicMix(true))}
                disabled={smartLoading}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-cyan-950/60 border border-slate-700 hover:border-cyan-400 disabled:opacity-40 text-cyan-300 transition"
                title="Neu mischen"
              >
                <RefreshCw className={`w-4 h-4 ${smartLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => handleSaveSmartMixAsPlaylist(saveName, smartTracks)}
                disabled={smartTracks.length === 0 || savingSmartMix}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-400 disabled:opacity-40 text-emerald-300 transition"
                title="Als feste Playlist speichern"
              >
                {savingSmartMix ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookmarkPlus className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (smartTracks.length > 0 && onPlayTrack) {
                    onPlayTrack(smartTracks[0], smartTracks);
                  }
                }}
                disabled={smartTracks.length === 0}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-pink-600 hover:from-cyan-500 hover:to-pink-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-md"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Abspielen</span>
              </button>
            </div>
          </div>

          {smartMixNotice && (
            <p className="text-xs font-mono font-bold text-emerald-300">{smartMixNotice}</p>
          )}
        </div>

        {smartLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
          </div>
        ) : smartTracks.length === 0 ? (
          <div className="scratchy-glass-card rounded-2xl p-8 text-center space-y-2 border border-white/10">
            <Sparkles className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">Noch keine passenden Titel gefunden</p>
            <p className="text-xs text-slate-400">
              Analysiere deine Songs im Stimmungs-Radar, damit BPM & Stimmung erkannt werden.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#0a0a0d] sm:bg-transparent border border-white/10 sm:border-0 divide-y divide-white/5 sm:divide-y-0 sm:space-y-1.5 overflow-hidden">
            {smartTracks.map((track) => (
              <div key={track.id}>
                {renderTrackItem ? (
                  renderTrackItem(track, smartTracks)
                ) : (
                  <div
                    onClick={() => onPlayTrack?.(track, smartTracks)}
                    className="p-3 cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100 truncate">{track.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">{track.artist}</p>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <MoodRadarModal
          isOpen={showMoodRadarModal}
          onClose={() => {
            setShowMoodRadarModal(false);
            fetchDnaMix(false);
          }}
        />
      </div>
    );
  }

  // Detail View when a playlist is selected
  if (selectedPlaylist) {
    return (
      <div className="space-y-3">
        <div className="scratchy-glass-card rounded-2xl p-3.5 sm:p-4 border border-purple-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedPlaylistId(null)}
              className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-white transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Alle Playlists</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-pink-600/30 to-purple-600/30 border border-pink-400/40 flex items-center justify-center text-pink-300 flex-shrink-0">
                <ListMusic className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                {editingTitle ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitRename(selectedPlaylist.id, selectedPlaylist.name);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingTitle(false);
                          setRenameError('');
                        }
                      }}
                      maxLength={120}
                      autoFocus
                      disabled={renameSaving}
                      className="w-full min-w-0 bg-[#0a0512] border border-cyan-400/60 rounded-lg px-2.5 py-1 text-sm font-bold text-white focus:outline-none focus:border-pink-400"
                      aria-label="Playlist-Titel bearbeiten"
                    />
                    <button
                      type="submit"
                      disabled={renameSaving || !renameValue.trim()}
                      className="p-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40 transition flex-shrink-0"
                      title="Speichern"
                    >
                      {renameSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTitle(false);
                        setRenameError('');
                      }}
                      disabled={renameSaving}
                      className="p-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-300 hover:text-white transition flex-shrink-0"
                      title="Abbrechen"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h2 className="text-base font-bold text-white truncate">{selectedPlaylist.name}</h2>
                    {onRenamePlaylist && (
                      <button
                        type="button"
                        onClick={() => startInlineRename(selectedPlaylist)}
                        className="p-1 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/5 transition flex-shrink-0"
                        title="Playlist umbenennen"
                        aria-label="Playlist umbenennen"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                {renameError ? (
                  <p className="text-[11px] text-rose-400 mt-0.5">{renameError}</p>
                ) : (
                  <p className="text-xs text-slate-400 flex items-center gap-1.5 flex-wrap">
                    <span>{playlistTracks.length} Titel ·</span>
                    <button
                      type="button"
                      onClick={() => onTogglePlaylistShare(selectedPlaylist.id)}
                      className={`underline decoration-dotted underline-offset-2 transition ${
                        selectedPlaylist.is_shared
                          ? 'text-emerald-300 hover:text-emerald-200'
                          : 'text-slate-400 hover:text-cyan-300'
                      }`}
                      title="Klicken zum Umschalten zwischen Familien-Playlist und Privat"
                    >
                      {selectedPlaylist.is_shared ? 'Familien-Playlist' : 'Privat'}
                    </button>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => onOfflinePlaylist(selectedPlaylist)}
                disabled={playlistTracks.length === 0}
                className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-cyan-950/60 border border-slate-700 hover:border-cyan-400 disabled:opacity-40 text-cyan-300 transition"
                title="Playlist offline speichern"
              >
                <Download className="w-4 h-4" />
              </button>
              {playlistTracks.length >= 2 && onPlayTrack && (
                <button
                  type="button"
                  onClick={() => {
                    const sorted = sortTracksHarmonically(playlistTracks);
                    onPlayTrack(sorted[0], sorted);
                  }}
                  className="p-2.5 rounded-xl bg-slate-900/80 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-400 text-emerald-300 transition"
                  title="Playlist harmonisch als DJ-Mix abspielen (nach BPM & Tonart)"
                >
                  <Wand2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (playlistTracks.length > 0 && onPlayTrack) {
                    onPlayTrack(playlistTracks[0], playlistTracks);
                  } else {
                    onPlayPlaylist(selectedPlaylist.id);
                  }
                }}
                disabled={playlistTracks.length === 0}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-md"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Abspielen</span>
              </button>
            </div>
          </div>

          {playlistTracks.length > 0 && (
            <p className="text-[11px] text-slate-400 sm:hidden">
              Tipp: Zum Entfernen einen Song nach links wischen ←
            </p>
          )}
        </div>

        {batchOfflineStatus && (
          <div className="p-2.5 rounded-xl bg-cyan-950/60 border border-cyan-400/40 text-cyan-200 text-xs font-mono font-bold">
            {batchOfflineStatus}
          </div>
        )}

        {loadingTracks ? (
          <div className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-pink-400" />
          </div>
        ) : playlistTracks.length === 0 ? (
          <div className="scratchy-glass-card rounded-2xl p-8 text-center space-y-2 border border-white/10">
            <ListMusic className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">Diese Playlist ist noch leer</p>
            <p className="text-xs text-slate-400">
              Tippe beim Hören auf „+ Playlist“ oder bei einem Song auf ••• → „In Playlist speichern“.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#0a0a0d] sm:bg-transparent border border-white/10 sm:border-0 divide-y divide-white/5 sm:divide-y-0 sm:space-y-1.5 overflow-hidden">
            {playlistTracks.map((track) => (
              <SwipeableTrackRow
                key={track.id}
                onRemove={() => handleRemoveTrackFromPlaylist(selectedPlaylist.id, selectedPlaylist.name, track)}
                removeLabel="Entfernen"
              >
                {renderTrackItem ? (
                  renderTrackItem(track, playlistTracks)
                ) : (
                  <div
                    onClick={() => onPlayTrack?.(track, playlistTracks)}
                    className="p-3 cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100 truncate">{track.title}</p>
                      <p className="text-[11px] text-slate-400 truncate">{track.artist}</p>
                    </div>
                  </div>
                )}
              </SwipeableTrackRow>
            ))}
          </div>
        )}

        {/* Non-blocking Undo Toast (iOS / Spotify Best Practice) */}
        {undoItem && (
          <div className="fixed bottom-28 md:bottom-20 left-1/2 -translate-x-1/2 z-[140] w-[calc(100%-2rem)] max-w-sm px-4 py-2.5 rounded-2xl bg-slate-900/95 border border-white/20 text-slate-100 text-xs shadow-2xl flex items-center justify-between gap-3 backdrop-blur-xl">
            <span className="truncate">
              „{undoItem.track.title}“ aus {undoItem.playlistName} entfernt
            </span>
            <button
              type="button"
              onClick={handleUndoRemove}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold flex-shrink-0 hover:bg-cyan-500/30 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Rückgängig</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Für dich · Personalisierte Smart-Mixes (Musik-DNA-Mix + Harmonischer Auto-DJ Mix) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-cyan-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-pink-400" />
            <span>Für dich · Smart-Mixes</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Card 1: Per-User Musik-DNA-Mix (with Cold-Start Progress Gate) */}
          {dnaMix && !dnaMix.unlocked ? (
            <div className="scratchy-glass-card rounded-xl p-3.5 border border-cyan-500/25 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-900/90 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-xs text-slate-100 truncate">🧬 Dein Musik-DNA-Mix</h3>
                    <p className="text-[10px] text-slate-400">
                      Lernt deinen Geschmack · {Math.min(dnaMix.signal_score, dnaMix.required_signals)}/{dnaMix.required_signals} Signale
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold text-cyan-300 shrink-0">
                  {Math.min(100, Math.round((dnaMix.signal_score / Math.max(1, dnaMix.required_signals)) * 100))}%
                </span>
              </div>

              <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-purple-400 to-pink-500 transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.round((dnaMix.signal_score / Math.max(1, dnaMix.required_signals)) * 100))}%`,
                  }}
                />
              </div>

              <p className="text-[10px] text-slate-400 leading-relaxed">
                Höre Songs, vergib 👍/👎 oder ❤️ Favoriten (mind. {dnaMix.min_unique_tracks} analysierte Songs), dann wird dein persönlicher Mix automatisch freigeschaltet.
              </p>
            </div>
          ) : (
            <div
              onClick={() => {
                if (dnaMix?.unlocked) setActiveSmartMix('dna');
              }}
              className="scratchy-glass-card rounded-xl p-3.5 border border-cyan-500/35 hover:border-pink-400/60 bg-gradient-to-br from-cyan-950/30 via-purple-950/20 to-pink-950/25 flex items-center justify-between gap-3 cursor-pointer transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/25 to-pink-500/25 border border-cyan-400/40 flex items-center justify-center text-cyan-200 shrink-0">
                  <Activity className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-xs text-white truncate flex items-center gap-1">
                    <span className="truncate">🧬 Dein Musik-DNA-Mix</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </h3>
                  <p className="text-[10px] text-cyan-300 truncate">
                    {loadingDnaMix
                      ? 'Lade deinen persönlichen Mix...'
                      : dnaMix
                        ? `${dnaMix.tracks.length} Titel · ${dnaMix.dna.avg_bpm} BPM · ${dnaMix.dna.avg_energy}% Energie${
                            dnaMix.dna.top_key ? ` · ${dnaMix.dna.top_key}` : ''
                          }`
                        : 'Personalisiert aus deiner Hör-DNA'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (dnaMix?.tracks.length && onPlayTrack) {
                    onPlayTrack(dnaMix.tracks[0], dnaMix.tracks);
                  }
                }}
                disabled={!dnaMix?.tracks.length}
                className="p-2.5 rounded-full bg-gradient-to-r from-cyan-500 to-pink-600 hover:from-cyan-400 hover:to-pink-500 disabled:opacity-40 text-white transition shrink-0 shadow-md"
                title="Deinen Musik-DNA-Mix abspielen"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
              </button>
            </div>
          )}

          {/* Card 2: Harmonischer Auto-DJ Mix */}
          <div
            onClick={() => setActiveSmartMix('harmonic')}
            className="scratchy-glass-card rounded-xl p-3.5 border border-emerald-500/35 hover:border-cyan-400/60 bg-gradient-to-br from-emerald-950/30 via-slate-950/30 to-cyan-950/25 flex items-center justify-between gap-3 cursor-pointer transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-200 shrink-0">
                <Wand2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-xs text-white truncate flex items-center gap-1">
                  <span className="truncate">🎛️ Harmonischer Auto-DJ Mix</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </h3>
                <p className="text-[10px] text-emerald-300 truncate">
                  {loadingHarmonicMix
                    ? 'Berechne harmonische Übergänge...'
                    : harmonicMix?.info || 'Nahtlose BPM- & Tonart-Übergänge'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (harmonicMix?.tracks.length && onPlayTrack) {
                  onPlayTrack(harmonicMix.tracks[0], harmonicMix.tracks);
                }
              }}
              disabled={!harmonicMix?.tracks.length}
              className="p-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 disabled:opacity-40 text-white transition shrink-0 shadow-md"
              title="Harmonischen Auto-DJ Mix abspielen"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
          </div>
        </div>
      </div>

      {/* Eigene Playlists */}
      <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-cyan-300">Deine Playlists</h2>
        <button
          onClick={() => setShowPlaylistModal(true)}
          className="flex items-center gap-1 bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          <span>Neu</span>
        </button>
      </div>

      {batchOfflineStatus && (
        <div className="p-2.5 rounded-xl bg-cyan-950/60 border border-cyan-400/40 text-cyan-200 text-xs font-mono font-bold">
          {batchOfflineStatus}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        {playlists.map((pl) => (
          <div
            key={pl.id}
            onClick={() => setSelectedPlaylistId(pl.id)}
            className="scratchy-glass-card rounded-xl p-3 flex flex-col justify-between gap-2.5 cursor-pointer hover:border-pink-500/50 transition"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 bg-purple-500/20 border border-purple-500/40 rounded-lg flex items-center justify-center text-pink-400 flex-shrink-0">
                  <ListMusic className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-xs text-slate-100 truncate flex items-center gap-1">
                    <span className="truncate">{pl.name}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                  </h3>
                  <p className="text-[10px] text-cyan-400">
                    {pl.track_count} Titel {pl.is_shared ? '· 👨‍👩‍👧‍👦 Familie' : '· Privat'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {onRenamePlaylist && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openRenameModal(pl);
                    }}
                    className="p-2 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 hover:border-cyan-400/60 text-slate-300 hover:text-cyan-300 transition"
                    title="Playlist umbenennen"
                    aria-label="Playlist umbenennen"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayPlaylist(pl.id);
                  }}
                  disabled={pl.track_count === 0}
                  className="p-2 rounded-full bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white transition flex-shrink-0"
                  title="Playlist abspielen"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/70">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onOfflinePlaylist(pl);
                }}
                disabled={pl.track_count === 0}
                className="flex-1 py-1.5 rounded-lg bg-slate-900/80 hover:bg-cyan-950/60 border border-slate-700 hover:border-cyan-400 disabled:opacity-40 text-[10px] font-bold text-cyan-300 flex items-center justify-center gap-1 transition"
              >
                <Download className="w-3 h-3" />
                <span>Offline laden</span>
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePlaylistShare(pl.id);
                }}
                className={`flex-1 py-1.5 rounded-lg border text-[10px] font-bold transition ${
                  pl.is_shared
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                    : 'bg-slate-900/80 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                {pl.is_shared ? '✓ Für Familie frei' : 'Mit Familie teilen'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {renameModalPlaylist && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[120] p-4"
          onClick={() => {
            if (!renameSaving) {
              setRenameModalPlaylist(null);
              setRenameError('');
            }
          }}
        >
          <div
            className="bg-[#0e071b] border border-cyan-500/40 rounded-2xl p-5 w-full max-w-sm space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-cyan-300">Playlist umbenennen</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitRename(renameModalPlaylist.id, renameModalPlaylist.name);
              }}
              className="space-y-3"
            >
              <input
                type="text"
                placeholder="Neuer Titel..."
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !renameSaving) {
                    setRenameModalPlaylist(null);
                    setRenameError('');
                  }
                }}
                maxLength={120}
                autoFocus
                disabled={renameSaving}
                className="w-full bg-[#0a0512] border border-cyan-500/40 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-pink-400 transition"
                required
              />
              {renameError && <p className="text-[11px] text-rose-400">{renameError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRenameModalPlaylist(null);
                    setRenameError('');
                  }}
                  disabled={renameSaving}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={renameSaving || !renameValue.trim()}
                  className="px-3 py-1.5 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl shadow-md flex items-center gap-1.5"
                >
                  {renameSaving && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Speichern</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPlaylistModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[120] p-4"
          onClick={() => setShowPlaylistModal(false)}
        >
          <div
            className="bg-[#0e071b] border border-pink-500/40 rounded-2xl p-5 w-full max-w-sm space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-cyan-300">Neue Playlist</h3>
            <form onSubmit={onCreatePlaylist} className="space-y-3">
              <input
                type="text"
                placeholder="Name..."
                aria-label="Name der neuen Playlist"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setShowPlaylistModal(false);
                }}
                autoFocus
                className="w-full bg-[#0a0512] border border-pink-500/30 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400 transition"
                required
              />
              <label className="flex items-center gap-2 text-xs font-mono text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPlaylistShared}
                  onChange={(e) => setNewPlaylistShared(e.target.checked)}
                  className="accent-pink-500"
                />
                <span>👨‍👩‍👧‍👦 Mit der ganzen Familie teilen</span>
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlaylistModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-pink-600 text-white text-xs font-bold rounded-xl shadow-md"
                >
                  Erstellen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
