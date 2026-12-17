'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { X, Tag, Sparkles } from 'lucide-react';
import { Track } from '@/types';

interface TrackOrganizeModalProps {
  isOpen: boolean;
  track: Track | null;
  onClose: () => void;
  onUpdated?: (updated: Track) => void;
}

const QUICK_TAGS = ['Weihnachten', 'Autofahrt', 'Kochen', 'Ferien', 'Party', 'Entspannung', 'Hörspiel'];

export default function TrackOrganizeModal({
  isOpen,
  track,
  onClose,
  onUpdated,
}: TrackOrganizeModalProps) {
  const [mounted, setMounted] = useState(false);
  const [yearInput, setYearInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [excludeShuffle, setExcludeShuffle] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen && track) {
      setYearInput(track.release_year ? String(track.release_year) : '');
      setTagsInput(track.tags || '');
      setExcludeShuffle(Boolean(track.exclude_from_shuffle));
      setSaveMsg('');
    }
  }, [isOpen, track]);

  const toggleQuickTag = (tag: string) => {
    const parts = tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = parts.some((p) => p.toLowerCase() === tag.toLowerCase());
    const next = exists
      ? parts.filter((p) => p.toLowerCase() !== tag.toLowerCase())
      : [...parts, tag];
    setTagsInput(next.join(', '));
    if (tag === 'Weihnachten' || tag === 'Hörspiel') {
      if (!exists) setExcludeShuffle(true);
    }
  };

  const handleSaveOrganize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!track) return;
    setSaveMsg('');
    try {
      const parsedYear = yearInput.trim() ? parseInt(yearInput.trim(), 10) : 0;
      const res = await axios.patch(
        `/api/tracks/${track.id}/organize`,
        {
          release_year: isNaN(parsedYear) ? 0 : parsedYear,
          exclude_from_shuffle: excludeShuffle,
          tags: tagsInput,
        },
        { withCredentials: true }
      );
      setSaveMsg('Gespeichert!');
      if (onUpdated && res.data) {
        onUpdated(res.data);
      }
    } catch {
      setSaveMsg('Fehler beim Speichern.');
    }
  };

  if (!isOpen || !mounted || !track) return null;

  return createPortal(
    <div className="fixed inset-0 z-[215] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="w-full max-w-lg bg-[#0e071b]/95 border border-pink-500/40 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.24)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-pink-500/25 bg-gradient-to-r from-pink-950/50 via-purple-950/40 to-cyan-950/40 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-cyan-300 font-bold mb-0.5">
              <Tag className="w-3 h-3" />
              <span>Jahr &amp; Tags</span>
            </div>
            <h2 className="text-sm font-black text-cyan-200 truncate">{track.title}</h2>
            <p className="text-[11px] text-pink-300 truncate">{track.artist}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5">
          <form onSubmit={handleSaveOrganize} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Erscheinungsjahr</label>
                <input
                  type="number"
                  min={1900}
                  max={2035}
                  value={yearInput}
                  onChange={(e) => setYearInput(e.target.value)}
                  placeholder="z. B. 1984"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Anlass-Tags (kommagetrennt)</label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="z. B. Weihnachten, Autofahrt, Ferien"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_TAGS.map((tag) => {
                const active = tagsInput.toLowerCase().includes(tag.toLowerCase());
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleQuickTag(tag)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${
                      active
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-950/80 border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeShuffle}
                onChange={(e) => setExcludeShuffle(e.target.checked)}
                className="accent-pink-500 w-4 h-4"
              />
              <div>
                <p className="text-xs font-bold text-slate-200">
                  🎄 Im Shuffle &amp; Auto-DJ überspringen
                </p>
                <p className="text-[10px] text-slate-400">
                  Ideal für Weihnachtslieder oder Hörspiele — spielt nur gezielt.
                </p>
              </div>
            </label>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ordnung speichern</span>
            </button>
            {saveMsg && <p className="text-xs text-emerald-300 text-center">{saveMsg}</p>}
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
}
