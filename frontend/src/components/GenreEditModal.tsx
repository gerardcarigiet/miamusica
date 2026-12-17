'use client';

import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { showToast } from '@/lib/appFeedback';
import { Tag, X, Save, Sparkles, Loader2, Check } from 'lucide-react';
import { Track } from '@/types';

interface GenreEditModalProps {
  track: Track | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: (updatedTrack: Track) => void;
}

const PRESET_GENRES = [
  'Pop',
  'Rock',
  'Bluegrass',
  'Country',
  'Jazz',
  'Klassik',
  'Schlager',
  'Kinderlieder',
  'Hip-Hop',
  'Metal',
  'Electronic',
  'Acoustic',
  'Folk',
  'Soundtrack',
  'Unbekannt',
];

export const GenreEditModal: React.FC<GenreEditModalProps> = ({
  track,
  isOpen,
  onClose,
  onUpdated,
}) => {
  const [selectedGenre, setSelectedGenre] = useState('');
  const [customGenre, setCustomGenre] = useState('');
  const [saving, setSaving] = useState(false);
  const [autoDetecting, setAutoDetecting] = useState(false);

  useEffect(() => {
    if (track) {
      const g = track.genre || 'Unbekannt';
      setSelectedGenre(g);
      setCustomGenre(PRESET_GENRES.includes(g) ? '' : g);
    }
  }, [track, isOpen]);

  if (!isOpen || !track) return null;

  const handleSave = async (genreToSave: string) => {
    const finalGenre = genreToSave ? genreToSave.trim() : genreToSave;
    if (!finalGenre) return;

    try {
      setSaving(true);
      const res = await axios.patch(
        `/api/tracks/${track.id}`,
        { genre: finalGenre },
        { withCredentials: true }
      );
      onUpdated(res.data);
      onClose();
    } catch (err) {
      console.error('Failed to update genre:', err);
      showToast('Fehler beim Speichern des Genres.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoDetect = async () => {
    try {
      setAutoDetecting(true);
      // Query iTunes Search API on client side for quick suggestion
      const res = await axios.get(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          `${track.artist} ${track.title}`
        )}&entity=song&limit=1`
      );
      if (res.data.results && res.data.results.length > 0) {
        const detected = res.data.results[0].primaryGenreName;
        if (detected) {
          setSelectedGenre(detected);
          setCustomGenre(PRESET_GENRES.includes(detected) ? '' : detected);
        } else {
          showToast('Kein eindeutiges Genre bei iTunes gefunden.', 'warning');
        }
      } else {
        showToast('Kein eindeutiges Genre bei iTunes gefunden.', 'warning');
      }
    } catch (err) {
      console.error('Auto detect error:', err);
    } finally {
      setAutoDetecting(false);
    }
  };

  const currentActiveGenre = customGenre.trim() || selectedGenre;

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-[#0b0517] border border-cyan-500/40 rounded-3xl p-6 w-full max-w-md space-y-5 shadow-[0_0_40px_rgba(6,182,212,0.25)] relative overflow-hidden font-mono">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-purple-500/30 pb-3">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-gradient-to-tr from-cyan-600 to-pink-500 rounded-xl text-white shadow-lg">
              <Tag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-100">Genre anpassen</h2>
              <p className="text-xs text-cyan-400 font-semibold truncate max-w-[240px]">
                {track.artist} — "{track.title}"
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Auto Detect Button */}
        <div className="flex items-center justify-between bg-[#130927] border border-cyan-500/20 rounded-2xl p-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>Automatisch via iTunes erkennen</span>
          </div>
          <button
            onClick={handleAutoDetect}
            disabled={autoDetecting}
            className="px-3 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 text-xs font-bold rounded-xl border border-cyan-500/40 transition flex items-center gap-1.5 disabled:opacity-50"
          >
            {autoDetecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Erkennen'}
          </button>
        </div>

        {/* Preset Chips Grid */}
        <div className="space-y-2">
          <label className="text-xs text-slate-400 font-semibold block">
            Schnellauswahl Genres:
          </label>
          <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pr-1">
            {PRESET_GENRES.map((g) => {
              const isSelected = selectedGenre === g && !customGenre.trim();
              return (
                <button
                  key={g}
                  onClick={() => {
                    setSelectedGenre(g);
                    setCustomGenre('');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 ${
                    isSelected
                      ? 'bg-gradient-to-r from-pink-600 to-purple-600 text-white shadow-md border border-pink-400'
                      : 'bg-[#180d30] text-slate-300 hover:bg-[#221445] border border-purple-500/20'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3" />}
                  {g}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Input */}
        <div className="space-y-1.5">
          <label className="text-xs text-slate-400 font-semibold block">
            Eigenes Genre eingeben:
          </label>
          <input
            type="text"
            value={customGenre}
            onChange={(e) => {
              setCustomGenre(e.target.value);
            }}
            placeholder="z.B. Indie Pop, Swiss Folk..."
            className="w-full bg-[#130927] border border-purple-500/40 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400 transition"
          />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-purple-500/30">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold rounded-xl transition"
          >
            Abbrechen
          </button>
          <button
            onClick={() => handleSave(currentActiveGenre)}
            disabled={saving || !currentActiveGenre.trim()}
            className="px-5 py-2 bg-gradient-to-r from-pink-600 to-cyan-600 hover:from-pink-500 hover:to-cyan-500 text-white text-xs font-bold rounded-xl shadow-lg transition flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
};
