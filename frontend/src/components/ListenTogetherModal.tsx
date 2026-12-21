'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { X, Radio, Users, Play, LogOut, Plus, Loader2, SkipBack, SkipForward, Pause, Sliders, RotateCcw, Wifi } from 'lucide-react';
import { usePlayerStore, isVirtualRadioTrack } from '@/store/usePlayerStore';

export const DEVICE_LATENCY_STORAGE_KEY = 'miamusica_device_latency_ms';

export function readDeviceLatencyMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = Number(localStorage.getItem(DEVICE_LATENCY_STORAGE_KEY) || '0');
    if (Number.isFinite(raw)) return Math.max(-150, Math.min(150, Math.round(raw)));
  } catch {
    // ignore
  }
  return 0;
}

export interface TogetherSessionInfo {
  code: string;
  name: string;
  host_username: string;
  track_id?: number | null;
  track?: any;
  is_playing: boolean;
  position: number;
  listeners: string[];
  listener_count: number;
  server_time?: number;
  server_time_ms?: number;
}

export interface ActiveTogetherState {
  code: string;
  name: string;
  role: 'host' | 'listener';
  host_username: string;
  listeners: string[];
  transport?: 'ws' | 'http';
  rttMs?: number | null;
  driftMs?: number | null;
}

interface ListenTogetherModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSession: ActiveTogetherState | null;
  onSessionChange: (session: ActiveTogetherState | null) => void;
}

export default function ListenTogetherModal({
  isOpen,
  onClose,
  activeSession,
  onSessionChange,
}: ListenTogetherModalProps) {
  const [mounted, setMounted] = useState(false);
  const [sessions, setSessions] = useState<TogetherSessionInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [roomName, setRoomName] = useState('Wohnzimmer');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [deviceLatencyMs, setDeviceLatencyMs] = useState<number>(0);

  const { currentTrack, isPlaying, currentTime, playTrack, setIsPlaying } = usePlayerStore();

  useEffect(() => {
    setMounted(true);
    setDeviceLatencyMs(readDeviceLatencyMs());
  }, []);

  const updateDeviceLatency = (nextMs: number) => {
    const clamped = Math.max(-150, Math.min(150, Math.round(nextMs)));
    setDeviceLatencyMs(clamped);
    try {
      localStorage.setItem(DEVICE_LATENCY_STORAGE_KEY, String(clamped));
      window.dispatchEvent(new CustomEvent('miamusica:device-latency-changed', { detail: clamped }));
    } catch {
      // ignore
    }
  };

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/together/sessions', { withCredentials: true });
      setSessions(Array.isArray(res.data) ? res.data : []);
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadSessions();
      const iv = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        loadSessions();
      }, 4000);
      const onVisibility = () => {
        if (!document.hidden) loadSessions();
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        clearInterval(iv);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }
  }, [isOpen, loadSessions]);

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const res = await axios.post(
        '/api/together/sessions',
        {
          name: roomName.trim() || 'Wohnzimmer',
          track_id: currentTrack && !isVirtualRadioTrack(currentTrack) ? currentTrack.id : null,
          is_playing: isPlaying,
          position: currentTime || 0,
        },
        { withCredentials: true }
      );
      const data: TogetherSessionInfo = res.data;
      onSessionChange({
        code: data.code,
        name: data.name,
        role: 'host',
        host_username: data.host_username,
        listeners: data.listeners || [],
      });
      loadSessions();
    } catch (e: any) {
      setErr(e.response?.data?.detail || 'Session konnte nicht gestartet werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSession = async (s: TogetherSessionInfo) => {
    setBusy(true);
    setErr('');
    try {
      const res = await axios.post(`/api/together/sessions/${s.code}/join`, {}, { withCredentials: true });
      const data: TogetherSessionInfo = res.data;
      if (data.track) {
        playTrack(data.track, [data.track]);
        setIsPlaying(Boolean(data.is_playing));
      }
      onSessionChange({
        code: data.code,
        name: data.name,
        role: 'listener',
        host_username: data.host_username,
        listeners: data.listeners || [],
      });
      onClose();
    } catch (e: any) {
      setErr(e.response?.data?.detail || 'Beitritt fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveSession = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      await axios.post(`/api/together/sessions/${activeSession.code}/leave`, {}, { withCredentials: true });
    } catch {
      // ignore
    } finally {
      onSessionChange(null);
      setBusy(false);
      loadSessions();
    }
  };

  const sendConnectCommand = async (action: 'toggle' | 'next' | 'prev') => {
    if (!activeSession) return;
    try {
      await axios.post(
        `/api/together/sessions/${activeSession.code}/command`,
        { action },
        { withCredentials: true }
      );
    } catch {
      // ignore
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[215] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="w-full max-w-md bg-[#0e071b]/95 border border-emerald-500/40 rounded-3xl shadow-[0_0_35px_rgba(16,185,129,0.22)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-emerald-500/25 bg-gradient-to-r from-emerald-950/60 via-cyan-950/40 to-purple-950/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-emerald-200">
                Gemeinsam hören
              </h2>
              <p className="text-[10px] text-slate-400">
                Synchron auf mehreren Geräten in der Familie
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {err && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
              {err}
            </div>
          )}

          {/* Active Session Banner */}
          {activeSession ? (
            <div className="p-4 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-sm font-black text-emerald-200">{activeSession.name}</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 uppercase font-bold">
                  {activeSession.role === 'host' ? 'Host (Du steuerst)' : `Synchron mit ${activeSession.host_username}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                {activeSession.listeners.map((uname) => (
                  <span
                    key={uname}
                    className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] text-cyan-300"
                  >
                    {uname}
                  </span>
                ))}
              </div>

              {/* Live Precision Sync Telemetry Pill */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/75 border border-emerald-500/25 text-[10px]">
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold">
                  <Wifi className="w-3 h-3" />
                  {activeSession.transport === 'ws' ? 'Echtzeit-Sync (WebSocket)' : 'Standard-Sync (HTTP)'}
                </span>
                <span className="text-slate-400">
                  {typeof activeSession.rttMs === 'number' ? `RTT ${activeSession.rttMs} ms` : 'Kalibriere...'}
                  {activeSession.role === 'listener' && typeof activeSession.driftMs === 'number'
                    ? ` · Drift ${activeSession.driftMs >= 0 ? '+' : ''}${activeSession.driftMs} ms`
                    : ''}
                </span>
              </div>

              {/* Per-Device Latency Calibration Slider (Listeners: Bluetooth / Speaker offset) */}
              {activeSession.role === 'listener' && (
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                      <Sliders className="w-3 h-3" />
                      Geräte-Latenz (z. B. Bluetooth)
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-200">
                        {deviceLatencyMs > 0 ? `+${deviceLatencyMs}` : deviceLatencyMs} ms
                      </span>
                      {deviceLatencyMs !== 0 && (
                        <button
                          type="button"
                          onClick={() => updateDeviceLatency(0)}
                          className="text-slate-400 hover:text-cyan-300"
                          title="Auf 0 ms zurücksetzen"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={-150}
                    max={150}
                    step={5}
                    value={deviceLatencyMs}
                    onChange={(e) => updateDeviceLatency(Number(e.target.value))}
                    className="w-full accent-emerald-400 h-1 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              )}

              {/* MiaMusica Connect: Remote Control for Listeners */}
              {activeSession.role === 'listener' && (
                <div className="pt-2 border-t border-emerald-500/25 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-cyan-300 font-bold text-center">
                    📱 Fernsteuerung für {activeSession.name}
                  </p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => sendConnectCommand('prev')}
                      className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition"
                      title="Vorheriger Titel am Host"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => sendConnectCommand('toggle')}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
                      title="Play / Pause am Host"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => sendConnectCommand('next')}
                      className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition"
                      title="Nächster Titel am Host"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleLeaveSession}
                disabled={busy}
                className="w-full py-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{activeSession.role === 'host' ? 'Session beenden' : 'Session verlassen'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Start New Session */}
              <form onSubmit={handleStartSession} className="space-y-2.5">
                <p className="text-xs font-bold text-cyan-300">Neue Synchron-Session starten</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="z. B. Wohnzimmer, Küche, Zug..."
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                    required
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Starten</span>
                  </button>
                </div>
              </form>

              {/* Running Family Sessions */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <p className="text-xs font-bold text-slate-300">Laufende Familien-Sessions</p>
                {loading && sessions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">Suche Sessions...</p>
                ) : sessions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">
                    Gerade keine Session aktiv — starte oben einfach eine!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <div
                        key={s.code}
                        className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-100 truncate">
                            {s.name}{' '}
                            <span className="text-[10px] text-slate-400 font-normal">
                              · Host: {s.host_username}
                            </span>
                          </p>
                          <p className="text-[10px] text-cyan-400 truncate">
                            {s.track ? `🎵 ${s.track.artist} – ${s.track.title}` : 'Wartet auf Song...'} · {s.listener_count} Hörer
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleJoinSession(s)}
                          disabled={busy}
                          className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1 flex-shrink-0 transition"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Mithören</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
