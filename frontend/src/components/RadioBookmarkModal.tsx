'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Bookmark, Sparkles, X, Check, Loader2, History, Radio } from 'lucide-react';

interface RadioStationItem {
  id: number;
  name: string;
  stream_url: string;
  genre?: string;
  logo_url?: string;
}

interface RadioHistoryItem {
  id: number;
  station_name: string;
  title: string;
  artist: string;
  played_at: string;
}

interface RadioBookmarkModalProps {
  initialTitle?: string;
  initialArtist?: string;
  stationName?: string;
  stations?: RadioStationItem[];
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

function formatRelativeTime(isoString: string): string {
  try {
    const played = new Date(isoString).getTime();
    const now = Date.now();
    const diffMins = Math.floor((now - played) / (1000 * 60));
    if (diffMins < 1) return 'Gerade eben';
    if (diffMins === 1) return 'vor 1 Min.';
    if (diffMins < 60) return `vor ${diffMins} Min.`;
    const diffHours = Math.floor(diffMins / 60);
    return `vor ${diffHours} Std.`;
  } catch (e) {
    return 'kürzlich';
  }
}

export const RadioBookmarkModal: React.FC<RadioBookmarkModalProps> = ({
  initialTitle = '',
  initialArtist = '',
  stationName = 'Radio SRF 3',
  stations = [],
  isOpen,
  onClose,
  onSaved,
}) => {
  const [mounted, setMounted] = useState(false);
  const [availableStations, setAvailableStations] = useState<RadioStationItem[]>(stations);
  const [selectedStation, setSelectedStation] = useState<string>(stationName || 'Radio SRF 3');
  
  const [title, setTitle] = useState(initialTitle || '');
  const [artist, setArtist] = useState(initialArtist || '');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  // History State
  const [historyItems, setHistoryItems] = useState<RadioHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [downloadingHistId, setDownloadingHistId] = useState<number | null>(null);
  const [bookmarkingHistId, setBookmarkingHistId] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Update selected station when stationName prop changes
  useEffect(() => {
    if (stationName) {
      setSelectedStation(stationName);
    }
  }, [stationName]);

  // Load available radio stations if list is empty
  useEffect(() => {
    if (!isOpen) return;
    if (availableStations.length === 0) {
      axios
        .get('/api/radios', { withCredentials: true })
        .then((res) => {
          if (Array.isArray(res.data) && res.data.length > 0) {
            setAvailableStations(res.data);
            if (!stationName) {
              setSelectedStation(res.data[0].name);
            }
          }
        })
        .catch((err) => console.warn('Could not fetch radio stations list:', err));
    }
  }, [isOpen, availableStations.length, stationName]);

  // Fetch station history whenever open or selectedStation changes
  useEffect(() => {
    if (!isOpen) return;

    const fetchHistory = async () => {
      try {
        setLoadingHistory(true);
        const res = await axios.get('/api/radios/history', {
          params: { station: selectedStation },
          withCredentials: true,
        });
        const history: RadioHistoryItem[] = res.data || [];
        setHistoryItems(history);

        // Pre-fill track details if empty or default generic text
        let curTitle = initialTitle || '';
        let curArtist = initialArtist || '';

        const isGenericTitle = !curTitle || curTitle === selectedStation || curTitle === 'Web Radio';
        const isGenericArtist = !curArtist || curArtist.toLowerCase().includes('live stream') || curArtist === 'Unknown Artist';

        if ((isGenericTitle || isGenericArtist) && history.length > 0) {
          setTitle(history[0].title);
          setArtist(history[0].artist);
        } else {
          setTitle(curTitle);
          setArtist(curArtist || 'Unknown Artist');
        }
      } catch (err) {
        console.warn('Could not fetch radio history:', err);
      } finally {
        setLoadingHistory(false);
      }
    };

    fetchHistory();
  }, [isOpen, selectedStation, initialTitle, initialArtist]);

  if (!isOpen || !mounted) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setSaving(true);
    setError('');

    try {
      await axios.post(
        '/api/radios/bookmarks',
        {
          title: title.trim(),
          artist: artist.trim() || 'Unknown Artist',
          station_name: selectedStation || 'Web Radio',
        },
        { withCredentials: true }
      );
      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        if (onSaved) onSaved();
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Failed to bookmark radio track:', err);
      setError(err.response?.data?.detail || 'Fehler beim Speichern des Gemerkten Songs.');
    } finally {
      setSaving(false);
    }
  };

  const handleBookmarkHistoryItem = async (item: RadioHistoryItem) => {
    try {
      setBookmarkingHistId(item.id);
      await axios.post(`/api/radios/history/${item.id}/bookmark`, {}, { withCredentials: true });
      if (onSaved) onSaved();
      setBookmarkingHistId(null);
    } catch (e) {
      console.error('Failed to bookmark history item:', e);
      setBookmarkingHistId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl animate-fade-in font-mono">
      <div className="relative w-full max-w-lg max-h-[85vh] bg-[#0e071b]/95 border border-pink-500/50 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300 flex items-center gap-1.5">
                <span>Radio Merkzettel & Historie</span>
                <Sparkles className="w-4 h-4 text-cyan-300 animate-pulse" />
              </h2>
              <p className="text-[10px] text-slate-400 truncate max-w-[200px] sm:max-w-[280px]">
                {selectedStation}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Container */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Station Selector Dropdown */}
          <div className="bg-slate-900/60 border border-slate-800 p-3 rounded-2xl space-y-1.5">
            <label className="text-[10px] text-cyan-300 font-bold uppercase tracking-wider block">
              Sender auswählen
            </label>
            <select
              value={selectedStation}
              onChange={(e) => setSelectedStation(e.target.value)}
              className="w-full bg-[#07030e] border border-pink-500/30 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400 transition"
            >
              {availableStations.map((st) => (
                <option key={st.id || st.name} value={st.name}>
                  {st.name} {st.genre ? `(${st.genre})` : ''}
                </option>
              ))}
              {!availableStations.some((st) => st.name === selectedStation) && (
                <option value={selectedStation}>{selectedStation}</option>
              )}
            </select>
          </div>

          {/* Current Song Form */}
          <form onSubmit={handleSave} className="space-y-3 bg-slate-900/60 border border-slate-800 p-4 rounded-2xl">
            <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-pink-400" />
              <span>Aktueller Song auf Merkzettel</span>
            </h4>

            <div>
              <label className="text-[10px] text-pink-300 font-bold uppercase tracking-wider block mb-1">
                Song-Titel
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z.B. Angels in Heaven"
                className="w-full bg-[#07030e] border border-pink-500/30 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400 transition"
                required
              />
            </div>

            <div>
              <label className="text-[10px] text-cyan-300 font-bold uppercase tracking-wider block mb-1">
                Künstler / Gruppe
              </label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="z.B. Chris Rodrigues"
                className="w-full bg-[#07030e] border border-pink-500/30 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400 transition"
              />
            </div>

            {error && <p className="text-xs text-rose-400 font-bold">{error}</p>}

            {success && (
              <div className="flex items-center gap-1.5 p-2.5 bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 text-xs rounded-xl font-bold">
                <Check className="w-4 h-4" />
                <span>Auf dem Merkzettel gespeichert!</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold rounded-xl shadow-lg transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Speichere...</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Jetzt auf Merkzettel speichern</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Radio Song History */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-cyan-300 flex items-center gap-1.5 uppercase tracking-wider">
                <History className="w-3.5 h-3.5 text-pink-400" />
                <span>Song-Historie (Letzte Titel im Radio)</span>
              </h4>
              <span className="text-[10px] text-slate-400">Automatisch erfasst</span>
            </div>

            {loadingHistory ? (
              <div className="py-6 text-center space-y-1">
                <Loader2 className="w-5 h-5 text-cyan-400 animate-spin mx-auto" />
                <p className="text-[11px] text-slate-400">Lade Song-Historie für {selectedStation}...</p>
              </div>
            ) : historyItems.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 text-center text-xs text-slate-400">
                Noch keine Historie für diesen Sender vorhanden. (Wird im Hintergrund erfasst)
              </div>
            ) : (
              <div className="space-y-1.5">
                {historyItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-pink-500/40 transition flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="truncate flex-1">
                      <p className="font-bold text-slate-100 truncate">{item.title}</p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400">
                        <span className="text-pink-400 font-semibold truncate">{item.artist}</span>
                        <span>•</span>
                        <span className="text-cyan-400">{formatRelativeTime(item.played_at)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => handleBookmarkHistoryItem(item)}
                        disabled={bookmarkingHistId === item.id}
                        className="p-1.5 bg-slate-800 hover:bg-purple-900/50 text-slate-300 hover:text-cyan-300 rounded-lg transition border border-slate-700"
                        title="Auf Merkzettel setzen"
                      >
                        {bookmarkingHistId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5 text-cyan-300" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default RadioBookmarkModal;
