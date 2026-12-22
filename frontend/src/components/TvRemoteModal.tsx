'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Tv,
  X,
  Plus,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Trash2,
  Sparkles,
  ListMusic,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { usePlayerStore } from '@/store/usePlayerStore';

interface TvDeviceItem {
  id: number;
  name: string;
  online: boolean;
  last_seen_at?: string | null;
  state?: {
    is_playing?: boolean;
    track_id?: number | null;
    title?: string;
    artist?: string;
    visual?: string;
    volume?: number;
  };
}

interface SimplePlaylist {
  id: number;
  name: string;
  track_count?: number;
}

interface TvRemoteModalProps {
  isOpen: boolean;
  initialCode?: string;
  onClose: () => void;
}

const TV_VISUALS = [
  { id: 'cover', label: 'Vinyl-Bühne' },
  { id: 'fireplace', label: '🔥 Kamin' },
  { id: 'orbit', label: '🌍 Orbit' },
  { id: 'aurora', label: '🌌 Aurora' },
  { id: 'synthwave', label: '🌆 Synthwave' },
];

export default function TvRemoteModal({ isOpen, initialCode = '', onClose }: TvRemoteModalProps) {
  useEscapeClose(isOpen, onClose);
  const [mounted, setMounted] = useState(false);
  const [devices, setDevices] = useState<TvDeviceItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [playlists, setPlaylists] = useState<SimplePlaylist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');

  const [code, setCode] = useState(initialCode);
  const [deviceName, setDeviceName] = useState('Wohnzimmer TV');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (initialCode) {
      setCode(initialCode.toUpperCase());
    }
  }, [initialCode]);

  const loadDevices = useCallback(async () => {
    try {
      const res = await axios.get<TvDeviceItem[]>('/api/tv/devices', { withCredentials: true });
      const list = Array.isArray(res.data) ? res.data : [];
      setDevices(list);
      setSelectedId((prev) => {
        if (prev && list.some((d) => d.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // ignore
    }
  }, []);

  const loadPlaylists = useCallback(async () => {
    try {
      const res = await axios.get<SimplePlaylist[]>('/api/playlists', { withCredentials: true });
      const list = Array.isArray(res.data) ? res.data : [];
      setPlaylists(list);
      if (list.length > 0 && !selectedPlaylistId) {
        setSelectedPlaylistId(String(list[0].id));
      }
    } catch {
      // ignore
    }
  }, [selectedPlaylistId]);

  useEffect(() => {
    if (!isOpen) return;
    setMsg('');
    setErr('');
    loadDevices();
    loadPlaylists();
    const timer = setInterval(loadDevices, 4000);
    return () => clearInterval(timer);
  }, [isOpen, loadDevices, loadPlaylists]);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setPairingBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await axios.post(
        '/api/tv/pair',
        { code: code.trim(), name: deviceName.trim() || 'Wohnzimmer TV' },
        { withCredentials: true }
      );
      setCode('');
      setMsg(`„${res.data?.name || deviceName}“ erfolgreich gekoppelt!`);
      await loadDevices();
      if (res.data?.id) setSelectedId(res.data.id);
    } catch (e: any) {
      setErr(e?.response?.data?.detail || 'Koppelung fehlgeschlagen. Bitte Code prüfen.');
    } finally {
      setPairingBusy(false);
    }
  };

  const sendCommand = async (payload: Record<string, any>, successHint?: string) => {
    if (!selectedId) return;
    setErr('');
    try {
      await axios.post(`/api/tv/devices/${selectedId}/command`, payload, { withCredentials: true });
      if (successHint) setMsg(successHint);
      setTimeout(loadDevices, 800);
    } catch (e: any) {
      setErr(e?.response?.data?.detail || 'Befehl konnte nicht gesendet werden.');
    }
  };

  const handleSendCurrentQueue = () => {
    const playable = queue.filter((t) => t.id < 998000);
    const ids = playable.length > 0 ? playable.map((t) => t.id) : currentTrack && currentTrack.id < 998000 ? [currentTrack.id] : [];
    if (!ids.length) {
      setErr('Bitte zuerst einen Song oder eine Playlist in MiaMusica auswählen.');
      return;
    }
    const startIdx = currentTrack ? Math.max(0, ids.indexOf(currentTrack.id)) : 0;
    sendCommand({ action: 'play_tracks', track_ids: ids, start_index: startIdx }, 'Wiedergabe an TV gesendet!');
  };

  const handlePlayPlaylistOnTv = () => {
    if (!selectedPlaylistId) return;
    sendCommand({ action: 'play_playlist', playlist_id: Number(selectedPlaylistId) }, 'Playlist auf TV gestartet!');
  };

  const handleRevoke = async (id: number) => {
    try {
      await axios.delete(`/api/tv/devices/${id}`, { withCredentials: true });
      setMsg('TV-Gerät entkoppelt.');
      await loadDevices();
    } catch {
      setErr('Konnte TV-Gerät nicht entkoppeln.');
    }
  };

  if (!isOpen || !mounted) return null;

  const activeDevice = devices.find((d) => d.id === selectedId) || null;

  return createPortal(
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-sans sm:font-mono"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col bg-[#0e071b]/95 border border-cyan-500/40 rounded-3xl shadow-[0_0_40px_rgba(34,211,238,0.22)] overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 bg-gradient-to-r from-cyan-950/50 via-purple-950/40 to-pink-950/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-cyan-500/30 to-pink-500/30 border border-cyan-400/40 flex items-center justify-center">
              <Tv className="w-5 h-5 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-white">
                Fire TV &amp; TV-Remote
              </h2>
              <p className="text-[11px] text-slate-400">
                Per Koppelungscode verbinden &amp; Musik remote auf dem TV abspielen
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
            aria-label="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {/* Status feedback */}
          {msg && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{msg}</span>
            </div>
          )}
          {err && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{err}</span>
            </div>
          )}

          {/* Pair a new Fire TV / Smart TV */}
          <form onSubmit={handlePair} className="space-y-2.5 p-3.5 rounded-2xl bg-slate-950/75 border border-white/10">
            <p className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Neuen Firestick / TV koppeln
            </p>
            <p className="text-[11px] text-slate-400 leading-snug">
              Öffne auf dem Fire TV Stick die MiaMusica TV-App (oder <code className="text-cyan-300">/tv</code>) und gib den 6-stelligen Code ein:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Code z. B. K7M-49P"
                maxLength={10}
                className="bg-black/60 border border-cyan-500/35 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest uppercase text-white focus:outline-none focus:border-cyan-400"
                required
              />
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Name (z. B. Wohnzimmer TV)"
                maxLength={40}
                className="bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <button
              type="submit"
              disabled={pairingBusy || !code.trim()}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-pink-600 hover:opacity-95 text-white text-xs font-bold transition disabled:opacity-50"
            >
              {pairingBusy ? 'Kopple...' : 'TV jetzt koppeln'}
            </button>
          </form>

          {/* Paired TVs List + Remote Control */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-200">Gekoppelte Bildschirme ({devices.length})</p>
              <button
                type="button"
                onClick={loadDevices}
                className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/5 transition"
                title="Status aktualisieren"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {devices.length === 0 ? (
              <p className="text-xs text-slate-400 bg-white/[0.03] border border-white/10 rounded-2xl p-4 text-center">
                Noch kein Fire TV Stick oder Fernseher gekoppelt.
              </p>
            ) : (
              <div className="space-y-2">
                {devices.map((d) => {
                  const selected = d.id === selectedId;
                  return (
                    <div
                      key={d.id}
                      onClick={() => setSelectedId(d.id)}
                      className={`p-3 rounded-2xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                        selected
                          ? 'bg-cyan-500/15 border-cyan-400/50'
                          : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              d.online ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                            }`}
                          />
                          <p className="text-xs font-bold text-white truncate">{d.name}</p>
                          <span className="text-[10px] text-slate-400">
                            {d.online ? 'Online' : 'Standby'}
                          </span>
                        </div>
                        {d.state?.title && (
                          <p className="text-[11px] text-cyan-200/85 truncate mt-0.5">
                            {d.state.is_playing ? '▶ ' : '⏸ '}
                            {d.state.title} {d.state.artist ? `· ${d.state.artist}` : ''}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRevoke(d.id);
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition"
                        title="Entkoppeln"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Active TV Remote Controls */}
            {activeDevice && (
              <div className="p-4 rounded-2xl bg-slate-950/85 border border-cyan-500/30 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-cyan-200">
                    Fernbedienung · {activeDevice.name}
                  </span>
                  <button
                    type="button"
                    onClick={handleSendCurrentQueue}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 text-white text-[11px] font-bold hover:opacity-95 transition"
                  >
                    <Send className="w-3 h-3" />
                    Aktuelle Musik an TV senden
                  </button>
                </div>

                {/* Playlist Quick Launcher */}
                {playlists.length > 0 && (
                  <div className="flex items-center gap-2">
                    <ListMusic className="w-4 h-4 text-purple-300 shrink-0" />
                    <select
                      value={selectedPlaylistId}
                      onChange={(e) => setSelectedPlaylistId(e.target.value)}
                      className="flex-1 bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                    >
                      {playlists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handlePlayPlaylistOnTv}
                      className="px-3 py-1.5 rounded-xl bg-purple-600/80 hover:bg-purple-500 text-white text-xs font-bold transition shrink-0"
                    >
                      Auf TV starten
                    </button>
                  </div>
                )}

                {/* Transport & Volume */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => sendCommand({ action: 'prev' })}
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-white transition"
                      title="Vorheriger Song"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCommand({ action: 'toggle_play' })}
                      className="p-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-500 text-white transition"
                      title="Play / Pause"
                    >
                      {activeDevice.state?.is_playing ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCommand({ action: 'next' })}
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-white transition"
                      title="Nächster Song"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-1 max-w-[160px]">
                    <Volume2 className="w-4 h-4 text-cyan-300 shrink-0" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      defaultValue={activeDevice.state?.volume ?? 0.85}
                      onMouseUp={(e) =>
                        sendCommand({ action: 'set_volume', volume: parseFloat((e.target as HTMLInputElement).value) })
                      }
                      onTouchEnd={(e) =>
                        sendCommand({ action: 'set_volume', volume: parseFloat((e.target as HTMLInputElement).value) })
                      }
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Live Visual Switcher on TV */}
                <div className="space-y-1.5 pt-2 border-t border-white/10">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-300" /> TV-Visual live umschalten
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {TV_VISUALS.map((v) => {
                      const active = (activeDevice.state?.visual || 'cover') === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => sendCommand({ action: 'set_visual', visual: v.id })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                            active
                              ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                              : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {v.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
