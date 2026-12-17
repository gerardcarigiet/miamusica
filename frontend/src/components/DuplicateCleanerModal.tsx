'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { askConfirm, showToast } from '@/lib/appFeedback';
import { Sparkles, Trash2, X, Check, Loader2, Music, AlertTriangle, RefreshCw } from 'lucide-react';

interface DuplicateTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  file_path: string;
  cover_path?: string;
  file_format: string;
  created_at?: string;
  is_generic: boolean;
}

interface DuplicateGroup {
  group_key: string;
  title: string;
  recommended_keep_id: number;
  tracks: DuplicateTrack[];
}

interface DuplicateCleanerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCleaned?: () => void;
}

export const DuplicateCleanerModal: React.FC<DuplicateCleanerModalProps> = ({
  isOpen,
  onClose,
  onCleaned,
}) => {
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [statusMsg, setStatusMsg] = useState('');

  const fetchDuplicates = async () => {
    setLoading(true);
    setStatusMsg('');
    try {
      const res = await axios.get('/api/tracks/duplicates', { withCredentials: true });
      const duplicateGroups: DuplicateGroup[] = res.data.duplicate_groups || [];
      setGroups(duplicateGroups);

      // Pre-select tracks for deletion (all tracks except recommended_keep_id)
      const toDelete: number[] = [];
      duplicateGroups.forEach((g) => {
        g.tracks.forEach((t) => {
          if (t.id !== g.recommended_keep_id) {
            toDelete.push(t.id);
          }
        });
      });
      setSelectedIds(toDelete);
    } catch (err) {
      console.error('Failed to fetch duplicate tracks:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchDuplicates();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const toggleSelectTrack = (trackId: number) => {
    setSelectedIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
    );
  };

  const handleCleanDuplicates = async () => {
    if (selectedIds.length === 0) return;

    const ok = await askConfirm(
      `Möchtest du wirklich ${selectedIds.length} ausgewählte doppelte Datei(en) dauerhaft löschen?`,
      { title: 'Dubletten bereinigen', confirmLabel: 'Dauerhaft löschen' }
    );
    if (!ok) {
      return;
    }

    setCleaning(true);
    setStatusMsg('');

    try {
      const res = await axios.post(
        '/api/tracks/duplicates/clean',
        { track_ids: selectedIds },
        { withCredentials: true }
      );
      setStatusMsg(`Erfolgreich ${res.data.deleted_count} Dublette(n) gelöscht!`);
      setTimeout(() => {
        if (onCleaned) onCleaned();
        fetchDuplicates();
      }, 1500);
    } catch (err: any) {
      showToast(`Fehler beim Bereinigen: ${err.response?.data?.detail || err.message}`, 'error');
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-[100] p-4 animate-in fade-in duration-200 font-mono">
      <div className="bg-[#0e061c] border border-pink-500/40 rounded-3xl p-6 w-full max-w-3xl max-h-[85vh] flex flex-col shadow-[0_0_35px_rgba(255,0,127,0.25)] relative overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-purple-500/30 pb-4 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-gradient-to-tr from-pink-600 to-purple-600 rounded-xl text-white shadow-md">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-100 flex items-center gap-2">
                <span>🧹 Akustischer Dubletten-Cleaner</span>
                <Sparkles className="w-4 h-4 text-cyan-300 animate-pulse" />
              </h3>
              <p className="text-[11px] text-cyan-400 font-medium">
                Audio-Fingerprint (fpcalc) basierter Wellenform-Vergleich
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={fetchDuplicates}
              disabled={loading}
              className="p-1.5 rounded-xl text-cyan-400 hover:bg-cyan-500/20 transition border border-cyan-500/30"
              title="Erneut scannen"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-cyan-400 font-mono text-xs">
              <Loader2 className="w-8 h-8 animate-spin text-pink-500" />
              <span className="font-bold tracking-wider">
                Berechne Audio-Fingerabdrücke & vergleiche Wellenformen...
              </span>
            </div>
          ) : groups.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-2">
              <Check className="w-12 h-12 text-emerald-400 mx-auto mb-2 animate-bounce" />
              <h4 className="font-bold text-sm text-slate-200">Keine akustischen Dubletten gefunden!</h4>
              <p className="text-xs text-slate-500">Deine Musikbibliothek ist perfekt aufgeräumt.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {statusMsg && (
                <div className="p-3 bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 text-xs rounded-xl font-bold flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {groups.map((g, gIdx) => (
                <div
                  key={gIdx}
                  className="bg-slate-900/80 border border-purple-500/30 rounded-2xl p-4 space-y-3 shadow-md"
                >
                  <div className="flex items-center justify-between border-b border-purple-500/20 pb-2">
                    <div className="flex items-center gap-2">
                      <Music className="w-4 h-4 text-pink-400" />
                      <h4 className="font-bold text-xs text-cyan-300">{g.title}</h4>
                    </div>
                    <span className="text-[10px] bg-pink-500/20 text-pink-300 border border-pink-500/40 px-2 py-0.5 rounded-full font-bold">
                      {g.tracks.length} Versionen
                    </span>
                  </div>

                  <div className="space-y-2">
                    {g.tracks.map((t) => {
                      const isKeep = t.id === g.recommended_keep_id;
                      const isSelected = selectedIds.includes(t.id);

                      return (
                        <div
                          key={t.id}
                          onClick={() => toggleSelectTrack(t.id)}
                          className={`flex items-center justify-between p-3 rounded-xl border transition cursor-pointer ${
                            isKeep
                              ? 'bg-emerald-950/30 border-emerald-500/40 hover:border-emerald-400'
                              : isSelected
                              ? 'bg-pink-950/40 border-pink-500/60 shadow-[0_0_10px_rgba(255,0,127,0.2)]'
                              : 'bg-slate-950/50 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center gap-3 truncate pr-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectTrack(t.id)}
                              className="w-4 h-4 accent-pink-500 rounded cursor-pointer"
                            />
                            <div className="truncate">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-slate-100 truncate">
                                  {t.title}
                                </span>
                                {isKeep ? (
                                  <span className="text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.2 rounded font-bold uppercase">
                                    ✓ Empfohlen (Behalten)
                                  </span>
                                ) : t.is_generic ? (
                                  <span className="text-[9px] bg-rose-950 text-rose-300 border border-rose-500/40 px-1.5 py-0.2 rounded font-bold uppercase">
                                    Generische Tags (Löschen)
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[10px] text-pink-400 truncate">
                                {t.artist} • {Math.floor(t.duration / 60)}:
                                {Math.floor(t.duration % 60)
                                  .toString()
                                  .padStart(2, '0')}{' '}
                                min • <span className="text-slate-500">{t.file_path.split('/').pop()}</span>
                              </p>
                            </div>
                          </div>

                          <span className="text-[10px] font-mono text-slate-500 flex-shrink-0">
                            ID #{t.id}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-purple-500/30 pt-4 mt-2 flex items-center justify-between flex-shrink-0">
          <div className="text-xs text-slate-400 font-bold">
            {selectedIds.length > 0 ? (
              <span className="text-pink-400 font-extrabold">{selectedIds.length} Dublette(n) zum Löschen markiert</span>
            ) : (
              <span>Keine Dateien markiert</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl hover:bg-slate-700 transition"
            >
              Abbrechen
            </button>
            <button
              type="button"
              onClick={handleCleanDuplicates}
              disabled={cleaning || selectedIds.length === 0}
              className="px-5 py-1.5 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold rounded-xl shadow-lg transition flex items-center gap-1.5 disabled:opacity-50"
            >
              {cleaning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Bereinige...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>🧹 {selectedIds.length} Dubletten bereinigen</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
