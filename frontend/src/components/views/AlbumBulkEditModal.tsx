'use client';

import React, { useState } from 'react';
import axios from 'axios';
import { X } from 'lucide-react';
import { AlbumBulkEditPayload } from './AlbumsView';

interface AlbumBulkEditModalProps {
  editingAlbum: AlbumBulkEditPayload | null;
  onChange: (updated: AlbumBulkEditPayload | null) => void;
  onSaved: () => void;
}

export default function AlbumBulkEditModal({
  editingAlbum,
  onChange,
  onSaved,
}: AlbumBulkEditModalProps) {
  const [saving, setSaving] = useState(false);

  if (!editingAlbum) return null;

  return (
    <div className="fixed inset-0 z-[215] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="w-full max-w-md bg-[#0e071b]/95 border border-cyan-500/40 rounded-3xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase text-cyan-200">✏️ Album bearbeiten (Alle Titel)</h2>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await axios.patch(
                '/api/tracks/album-bulk',
                {
                  current_album: editingAlbum.currentAlbum,
                  new_album: editingAlbum.newAlbum,
                  album_artist: editingAlbum.albumArtist,
                  genre: editingAlbum.genre,
                  release_year: editingAlbum.releaseYear ? parseInt(editingAlbum.releaseYear, 10) : undefined,
                },
                { withCredentials: true }
              );
              onChange(null);
              onSaved();
            } catch {
              // ignore
            } finally {
              setSaving(false);
            }
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Album-Name</label>
            <input
              type="text"
              value={editingAlbum.newAlbum}
              onChange={(e) => onChange({ ...editingAlbum, newAlbum: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              required
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Album-Interpret (z. B. Various Artists)</label>
            <input
              type="text"
              value={editingAlbum.albumArtist}
              onChange={(e) => onChange({ ...editingAlbum, albumArtist: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Genre</label>
              <input
                type="text"
                value={editingAlbum.genre}
                onChange={(e) => onChange({ ...editingAlbum, genre: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Jahr</label>
              <input
                type="number"
                min={1900}
                max={2035}
                value={editingAlbum.releaseYear}
                onChange={(e) => onChange({ ...editingAlbum, releaseYear: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {saving ? 'Speichere...' : 'Auf alle Album-Titel anwenden'}
          </button>
        </form>
      </div>
    </div>
  );
}
