'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Track } from '@/types';
import { Sparkles, ThumbsUp, X, Loader2, Music, Save, Pencil, AlertCircle } from 'lucide-react';

interface ProposedMetadata {
  track_id: number;
  current_title: string;
  current_artist: string;
  current_album: string;
  current_cover?: string;
  proposed_title: string;
  proposed_artist: string;
  proposed_album: string;
  proposed_cover?: string;
  confidence: string;
  found: boolean;
  source?: string;
}

interface TrackIdentifyModalProps {
  track: Track | null;
  isOpen: boolean;
  onClose: () => void;
  onAccepted: () => void;
}

export default function TrackIdentifyModal({
  track,
  isOpen,
  onClose,
  onAccepted,
}: TrackIdentifyModalProps) {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [metadata, setMetadata] = useState<ProposedMetadata | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  // Editable Form State
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [coverPath, setCoverPath] = useState('');

  useEffect(() => {
    if (!isOpen || !track) {
      setMetadata(null);
      setError('');
      setTitle('');
      setArtist('');
      setAlbum('');
      setCoverPath('');
      return;
    }

    // Initialize with current track data
    setTitle(track.title || '');
    setArtist(track.artist || '');
    setAlbum(track.album || '');
    setCoverPath(track.cover_path || '');

    const fetchIdentification = async () => {
      try {
        setLoading(true);
        setError('');
        const res = await axios.post(`/api/tracks/${track.id}/identify`, {}, { withCredentials: true });
        setMetadata(res.data);
        if (res.data && res.data.found) {
          // Pre-fill proposed fields if found
          if (res.data.proposed_title) setTitle(res.data.proposed_title);
          if (res.data.proposed_artist) setArtist(res.data.proposed_artist);
          if (res.data.proposed_album) setAlbum(res.data.proposed_album);
          if (res.data.proposed_cover) setCoverPath(res.data.proposed_cover);
        }
      } catch (err: any) {
        console.error('Failed to identify track metadata:', err);
        setError('Metadaten konnten online nicht automatisch zugeordnet werden. Du kannst sie unten manuell eintragen.');
      } finally {
        setLoading(false);
      }
    };

    fetchIdentification();
  }, [isOpen, track]);

  if (!isOpen || !track || !mounted) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    try {
      setSaving(true);
      await axios.patch(
        `/api/tracks/${track.id}`,
        {
          title: title.trim(),
          artist: artist.trim() || 'Unknown Artist',
          album: album.trim() || 'Unknown Album',
          cover_path: coverPath || undefined,
        },
        { withCredentials: true }
      );

      onAccepted();
      onClose();
    } catch (err) {
      console.error('Failed to update track metadata:', err);
      setError('Fehler beim Speichern der neuen Metadaten.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in font-mono">
      <div className="relative w-full max-w-lg max-h-[85vh] bg-[#0e071b]/95 border border-pink-500/50 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
              <Pencil className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
                Song-Metadaten Bearbeiten
              </h2>
              <p className="text-[10px] text-slate-400">Titel & Künstler anpassen oder automatisch erkennen</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Content */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-6 text-center space-y-2">
              <Loader2 className="w-8 h-8 text-pink-400 animate-spin mx-auto" />
              <p className="text-xs text-cyan-300 font-bold animate-pulse">
                Durchsuche Musik-Datenbanken nach passenden Metadaten...
              </p>
            </div>
          ) : error ? (
            <div className="p-3 rounded-xl bg-purple-950/50 border border-purple-500/40 flex items-center gap-2 text-xs text-purple-300">
              <AlertCircle className="w-4 h-4 text-pink-400 flex-shrink-0" />
              <span>{error}</span>
            </div>
          ) : metadata && metadata.found ? (
            <div className="p-3 rounded-xl bg-pink-950/40 border border-pink-500/40 flex items-center gap-3">
              {coverPath ? (
                <img src={coverPath} alt="Cover Preview" className="w-12 h-12 rounded-lg object-cover border border-cyan-400/50" />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-slate-800 flex items-center justify-center text-cyan-400">
                  <Music className="w-6 h-6" />
                </div>
              )}
              <div className="truncate text-xs">
                <span className="text-[9px] uppercase font-bold text-cyan-300 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-pink-400 animate-pulse" />
                  {metadata.source === 'shazam' ? '✨ Per Shazam Audio-Erkennung (High Precision)' : '🔍 Per Mediathek-Match erkannt'}
                </span>
                <p className="font-bold text-slate-100 truncate">{metadata.proposed_title}</p>
                <p className="text-pink-400 text-[11px] truncate">{metadata.proposed_artist}</p>
              </div>
            </div>
          ) : null}

          {/* Form Inputs */}
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-cyan-300 uppercase tracking-wider mb-1">
                Titel / Song-Name *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Song-Titel eingeben..."
                required
                className="w-full bg-slate-900/90 border border-pink-500/40 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-slate-100 transition shadow-inner"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-pink-400 uppercase tracking-wider mb-1">
                Künstler / Interpret
              </label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Künstler eingeben..."
                className="w-full bg-slate-900/90 border border-pink-500/40 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-slate-100 transition shadow-inner"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-purple-300 uppercase tracking-wider mb-1">
                Album
              </label>
              <input
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="Album-Name eingeben..."
                className="w-full bg-slate-900/90 border border-pink-500/40 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 rounded-xl px-3.5 py-2 text-xs text-slate-100 transition shadow-inner"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-pink-500/30 flex items-center justify-end gap-3 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-bold transition"
            >
              Abbrechen
            </button>

            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 hover:from-pink-500 hover:to-cyan-400 text-white text-xs font-bold transition shadow-lg shadow-pink-500/20 flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 text-cyan-200" />
              )}
              <span>{saving ? 'Speichere...' : 'Speichern & Tags einbrennen'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
