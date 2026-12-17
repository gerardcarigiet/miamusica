'use client';

import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Check, ListMusic, Loader2, Plus, Users, X } from 'lucide-react';
import { Track } from '@/types';

interface PlaylistSummary {
  id: number;
  name: string;
  track_count: number;
  is_shared?: boolean;
  owner_username?: string;
}

interface AddToPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  onSaved?: (playlistName: string) => void;
}

export default function AddToPlaylistModal({
  isOpen,
  onClose,
  track,
  onSaved,
}: AddToPlaylistModalProps) {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [isShared, setIsShared] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [addedIds, setAddedIds] = useState<number[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen || !track) return;
    let active = true;
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    setAddedIds([]);
    setNewName('');
    setShowCreateForm(false);

    axios
      .get('/api/playlists', { withCredentials: true })
      .then((res) => {
        if (!active) return;
        const list: PlaylistSummary[] = Array.isArray(res.data) ? res.data : [];
        setPlaylists(list);
        // YouTube Music / Spotify best practice: if user has 0 playlists, open creation form right away
        if (list.length === 0) {
          setShowCreateForm(true);
        }
      })
      .catch(() => {
        if (active) setErrorMsg('Playlists konnten nicht geladen werden.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, track?.id]);

  useEffect(() => {
    if (showCreateForm && inputRef.current) {
      inputRef.current.focus();
    }
  }, [showCreateForm]);

  if (!isOpen || !track) return null;

  const notifyPlaylistsUpdated = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
    }
  };

  const handleAddToExisting = async (pl: PlaylistSummary) => {
    if (savingId !== null) return;
    setSavingId(pl.id);
    setErrorMsg('');
    try {
      await axios.post(`/api/playlists/${pl.id}/tracks/${track.id}`, {}, { withCredentials: true });
      setAddedIds((prev) => (prev.includes(pl.id) ? prev : [...prev, pl.id]));
      setPlaylists((prev) =>
        prev.map((p) => (p.id === pl.id ? { ...p, track_count: (p.track_count || 0) + 1 } : p))
      );
      setStatusMsg(`In „${pl.name}“ gespeichert ✓`);
      notifyPlaylistsUpdated();
      onSaved?.(pl.name);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Song konnte nicht hinzugefügt werden.');
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setErrorMsg('');
    try {
      const createRes = await axios.post(
        '/api/playlists',
        { name: trimmed, is_shared: isShared },
        { withCredentials: true }
      );
      const createdId = createRes.data?.id;
      if (createdId) {
        await axios.post(`/api/playlists/${createdId}/tracks/${track.id}`, {}, { withCredentials: true });
        setPlaylists((prev) => [
          {
            id: createdId,
            name: trimmed,
            track_count: 1,
            is_shared: isShared,
          },
          ...prev,
        ]);
        setAddedIds((prev) => [...prev, createdId]);
      }
      setNewName('');
      setShowCreateForm(false);
      setStatusMsg(`Playlist „${trimmed}“ erstellt & Song gespeichert ✓`);
      notifyPlaylistsUpdated();
      onSaved?.(trimmed);
      window.setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Playlist konnte nicht erstellt werden.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[120] flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[#110a1f] border-t sm:border border-white/15 sm:border-purple-500/40 rounded-t-3xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4 shadow-2xl max-h-[85vh] flex flex-col font-sans"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>In Playlist speichern</span>
            </h3>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition"
            aria-label="Schliessen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Feedback banners */}
        {statusMsg && (
          <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs">
            {errorMsg}
          </div>
        )}

        {/* Top Action: Inline Create New Playlist (YouTube Music / Spotify Pattern) */}
        {!showCreateForm ? (
          <button
            type="button"
            onClick={() => setShowCreateForm(true)}
            className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-pink-600/25 to-purple-600/25 hover:from-pink-600/35 hover:to-purple-600/35 border border-pink-500/40 text-pink-200 text-sm font-semibold flex items-center justify-center gap-2 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Neue Playlist erstellen</span>
          </button>
        ) : (
          <form
            onSubmit={handleCreateAndAdd}
            className="p-3.5 rounded-xl bg-slate-950/80 border border-pink-500/40 space-y-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name der neuen Playlist (z. B. X-Mas, Autofahrt)"
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-pink-500"
              required
            />
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isShared}
                onChange={(e) => setIsShared(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-pink-500 focus:ring-pink-500"
              />
              <Users className="w-3.5 h-3.5 text-cyan-400" />
              <span>Mit der Familie teilen</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="flex-1 py-2 px-3 rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Erstellen &amp; Song speichern</span>
              </button>
              {playlists.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>
        )}

        {/* Existing Playlists Selection List */}
        <div className="overflow-y-auto space-y-1.5 flex-1 min-h-0 pr-0.5">
          {loading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-pink-400" />
            </div>
          ) : playlists.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-2">
              Noch keine Playlist vorhanden — gib oben einfach einen Namen ein.
            </p>
          ) : (
            playlists.map((pl) => {
              const isAdded = addedIds.includes(pl.id);
              const isSaving = savingId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleAddToExisting(pl)}
                  disabled={isSaving}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition ${
                    isAdded
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-slate-100'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{pl.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {pl.track_count} Titel{pl.is_shared ? ' · Familie' : ''}
                    </p>
                  </div>
                  <div className="flex-shrink-0">
                    {isSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                    ) : isAdded ? (
                      <span className="w-6 h-6 rounded-full bg-emerald-500/25 border border-emerald-400/60 flex items-center justify-center text-emerald-300">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-white/5 border border-white/15 flex items-center justify-center text-slate-400">
                        <Plus className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Done Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
        >
          Fertig
        </button>
      </div>
    </div>
  );
}
