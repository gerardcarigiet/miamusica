'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { askConfirm, showToast } from '@/lib/appFeedback';
import { createPortal } from 'react-dom';
import axios from 'axios';
import QRCode from 'qrcode';
import {
  X,
  Sparkles,
  Users,
  Trophy,
  Activity,
  Play,
  Trash2,
  RefreshCw,
  Loader2,
  HardDrive,
  Disc3,
  AlertTriangle,
  CheckCircle2,
  BarChart3,
  Download,
  Flame,
} from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useAuthStore } from '@/store/useAuthStore';
import { getOfflineStorageStats, clearAllOfflineTracks } from '@/utils/offlineStorage';

export type FamilyHubTab = 'smart' | 'party' | 'wrapped' | 'trends' | 'health' | 'kpis';

interface GamificationData {
  me: {
    username: string;
    xp: number;
    level_number: number;
    level_name: string;
    next_level_xp: number;
    progress_pct: number;
    streak_days: number;
    total_plays: number;
    badges: { id: string; emoji: string; title: string; desc: string; unlocked: boolean }[];
  };
  trends: {
    tracks: { plays: number; track: Track }[];
    artists: { artist: string; plays: number }[];
    top_mood?: string | null;
  };
  leaderboard: { username: string; plays_7d: number; minutes_7d: number; is_me: boolean }[];
}

interface GlobalTrendsData {
  opt_in: boolean;
  window_days: number;
  top_tracks: { title: string; artist: string; plays: number }[];
  top_skins: { skin: string; uses: number }[];
  top_radios: { name: string; plays: number }[];
}

interface AdminKpiData {
  release_mode: string;
  push_configured?: boolean;
  users: { total: number; dau: number; wau: number; mau: number };
  plays: {
    last_24h: number;
    last_7d: number;
    last_30d: number;
    total: number;
    top_tracks_7d: { id: number; title: string; artist: string; plays: number }[];
  };
  features: {
    total_events_30d: number;
    top_30d: { feature: string; uses: number }[];
  };
  library: {
    total_tracks: number;
    cover_pct: number;
    year_pct: number;
    analysis_pct: number;
    track_num_pct: number;
    failed_imports_24h: number;
    audio_storage_mb: number;
    cover_storage_mb: number;
    capacity?: {
      status: 'ok' | 'warning' | 'critical';
      disk_total_gb: number;
      disk_used_gb: number;
      disk_free_gb: number;
      disk_used_pct: number;
      warn_pct: number;
      crit_pct: number;
      target_provider: string;
      recommendation: string;
    };
  };
  github: {
    repo: string;
    repo_public: boolean;
    stars: number;
    forks: number;
    open_issues: number;
    total_downloads: number;
    by_platform: { mac: number; windows: number; linux: number; other: number };
    latest_tag?: string | null;
  };
}

interface SmartPlaylist {
  id: string;
  name: string;
  description: string;
  emoji: string;
  accent: string;
  tracks: Track[];
}

interface PartyItem {
  id: number;
  track_id: number;
  added_by: string;
  created_at: string;
  track: Track;
}

interface WrappedData {
  period: string;
  scope: string;
  username: string;
  total_plays: number;
  total_minutes: number;
  unique_tracks_played: number;
  library_total_tracks: number;
  top_format: string;
  top_tracks: {
    id: number;
    title: string;
    artist: string;
    album: string;
    cover_path?: string;
    plays: number;
  }[];
  top_artists: { artist: string; plays: number }[];
  top_genres: { genre: string; plays: number }[];
}

interface BackupInfo {
  filename: string;
  size_kb: number;
  created_at: string;
}

interface HealthData {
  total_tracks: number;
  lossless_tracks: number;
  lossy_tracks: number;
  formats: Record<string, number>;
  missing_covers: number;
  missing_genres: number;
  missing_files: number;
  audio_storage_mb: number;
  cover_storage_mb: number;
  is_docker: boolean;
  backups?: BackupInfo[];
}

interface FamilyHubModalProps {
  isOpen: boolean;
  initialTab?: FamilyHubTab;
  onClose: () => void;
}

export default function FamilyHubModal({
  isOpen,
  initialTab = 'smart',
  onClose,
}: FamilyHubModalProps) {
  const { playTrack } = usePlayerStore();
  useEscapeClose(isOpen, onClose);
  const { user } = useAuthStore();
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<FamilyHubTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [adminKpis, setAdminKpis] = useState<AdminKpiData | null>(null);
  const [pushTesting, setPushTesting] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');
  const [gamification, setGamification] = useState<GamificationData | null>(null);
  const [globalTrends, setGlobalTrends] = useState<GlobalTrendsData | null>(null);
  const [togglingGlobalOptIn, setTogglingGlobalOptIn] = useState(false);
  const [guestPartyUrl, setGuestPartyUrl] = useState('');
  const [guestPartyQr, setGuestPartyQr] = useState('');
  const [creatingPartyPass, setCreatingPartyPass] = useState(false);

  // Smart Playlists
  const [smartPlaylists, setSmartPlaylists] = useState<SmartPlaylist[]>([]);

  // Party Queue
  const [partyItems, setPartyItems] = useState<PartyItem[]>([]);

  // Wrapped
  const [wrappedPeriod, setWrappedPeriod] = useState<'all' | 'year' | 'month'>('all');
  const [wrappedScope, setWrappedScope] = useState<'family' | 'me'>('family');
  const [wrapped, setWrapped] = useState<WrappedData | null>(null);

  // Health
  const [health, setHealth] = useState<HealthData | null>(null);
  const [fetchingCovers, setFetchingCovers] = useState(false);
  const [coverFetchMsg, setCoverFetchMsg] = useState('');
  const [coverProgress, setCoverProgress] = useState<{
    running: boolean;
    cancel_requested?: boolean;
    total: number;
    processed: number;
    updated: number;
    failed: number;
    current_title?: string;
    current_track?: string;
    message?: string;
  } | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const [offlineStats, setOfflineStats] = useState<{ count: number; totalMB: number }>({ count: 0, totalMB: 0 });
  const [clearingOffline, setClearingOffline] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const loadTabData = useCallback(async (forceRefresh = false) => {
    if (!isOpen) return;
    setLoading(true);
    try {
      if (activeTab === 'smart') {
        const url = forceRefresh
          ? `/api/extras/smart-playlists?refresh=${Date.now()}`
          : '/api/extras/smart-playlists';
        const res = await axios.get(url, { withCredentials: true });
        setSmartPlaylists(res.data?.playlists || []);
      } else if (activeTab === 'party') {
        const res = await axios.get('/api/extras/party-queue', { withCredentials: true });
        setPartyItems(res.data?.items || []);
      } else if (activeTab === 'wrapped') {
        const res = await axios.get(
          `/api/extras/wrapped?period=${wrappedPeriod}&scope=${wrappedScope}`,
          { withCredentials: true }
        );
        setWrapped(res.data);
      } else if (activeTab === 'health') {
        const [res, stats, coverRes] = await Promise.all([
          axios.get('/api/extras/health', { withCredentials: true }),
          getOfflineStorageStats(),
          axios.get('/api/extras/fetch-missing-covers/status', { withCredentials: true }).catch(() => null),
        ]);
        setHealth(res.data);
        setOfflineStats(stats);
        if (coverRes?.data) {
          setCoverProgress(coverRes.data);
          setFetchingCovers(Boolean(coverRes.data.running));
          if (coverRes.data.message) {
            setCoverFetchMsg(coverRes.data.message);
          }
        }
      } else if (activeTab === 'trends') {
        const [gamRes, globRes] = await Promise.all([
          axios.get('/api/extras/gamification', { withCredentials: true }),
          axios.get('/api/extras/global-trends', { withCredentials: true }).catch(() => null),
        ]);
        setGamification(gamRes.data);
        if (globRes?.data) setGlobalTrends(globRes.data);
      } else if (activeTab === 'kpis' && user?.role === 'admin') {
        const res = await axios.get('/api/extras/admin-kpis', { withCredentials: true });
        setAdminKpis(res.data);
      }
    } catch (err) {
      console.error('Failed to load FamilyHub data:', err);
    } finally {
      setLoading(false);
    }
  }, [isOpen, activeTab, wrappedPeriod, wrappedScope, user?.role]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  const handlePlaySmartPlaylist = (pl: SmartPlaylist) => {
    if (!pl.tracks.length) return;
    playTrack(pl.tracks[0], pl.tracks);
    onClose();
  };

  const handlePlayPartyQueue = () => {
    if (!partyItems.length) return;
    const queueTracks = partyItems.map((i) => i.track);
    playTrack(queueTracks[0], queueTracks);
    onClose();
  };

  const handleRemovePartyItem = async (id: number) => {
    try {
      await axios.delete(`/api/extras/party-queue/${id}`, { withCredentials: true });
      setPartyItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      console.error('Failed to remove party item:', err);
    }
  };

  const handleClearPartyQueue = async () => {
    try {
      await axios.delete('/api/extras/party-queue', { withCredentials: true });
      setPartyItems([]);
    } catch (err) {
      console.error('Failed to clear party queue:', err);
    }
  };

  // Poll background cover fetcher status while running
  useEffect(() => {
    if (!isOpen || activeTab !== 'health' || !fetchingCovers) return;
    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await axios.get('/api/extras/fetch-missing-covers/status', { withCredentials: true });
        const st = res.data;
        setCoverProgress(st);
        if (!st.running) {
          setFetchingCovers(false);
          setCoverFetchMsg(st.message || `Fertig: ${st.updated} Cover geladen.`);
          await loadTabData();
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => clearInterval(interval);
  }, [isOpen, activeTab, fetchingCovers, loadTabData]);

  const handleFetchMissingCovers = async () => {
    setFetchingCovers(true);
    setCoverFetchMsg('Starte Cover-Suche im Hintergrund...');
    try {
      const res = await axios.post('/api/extras/fetch-missing-covers', {}, { withCredentials: true });
      const st = res.data;
      if (st) {
        setCoverProgress(st);
        if (st.message) setCoverFetchMsg(st.message);
        setFetchingCovers(Boolean(st.running));
        if (!st.running) {
          await loadTabData();
        }
      }
    } catch (err: unknown) {
      console.error('Failed to start missing covers job:', err);
      const detail =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : axios.isAxiosError(err) && err.message
            ? err.message
            : '';
      setCoverFetchMsg(
        detail
          ? `Cover-Suche konnte nicht gestartet werden: ${detail}`
          : 'Cover-Suche konnte nicht gestartet werden.'
      );
      setFetchingCovers(false);
    }
  };

  const handleCancelCoverFetch = async () => {
    try {
      const res = await axios.post('/api/extras/fetch-missing-covers/cancel', {}, { withCredentials: true });
      if (res.data) {
        setCoverProgress(res.data);
        if (res.data.message) setCoverFetchMsg(res.data.message);
      }
    } catch (err) {
      console.error('Failed to cancel cover fetch:', err);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    setBackupMsg('');
    try {
      const res = await axios.post('/api/extras/backup', {}, { withCredentials: true });
      setBackupMsg(res.data?.message || 'Backup erstellt!');
      await loadTabData();
    } catch (err) {
      console.error('Failed to create backup:', err);
      setBackupMsg('Backup konnte nicht erstellt werden.');
    } finally {
      setCreatingBackup(false);
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="relative w-full max-w-2xl max-h-[86vh] bg-[#0e071b]/95 border border-purple-500/50 rounded-3xl shadow-[0_0_40px_rgba(168,85,247,0.3)] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-purple-500/30 bg-gradient-to-r from-purple-950/60 via-pink-950/40 to-cyan-950/40 flex-shrink-0">
          <div>
            <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
              MiaMusica Studio Hub
            </h2>
            <p className="text-[10px] text-slate-400">
              Smart Mixe · Familien-Party-Queue · Wrapped · Mediathek-Status
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => loadTabData(true)}
              className="p-1.5 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-slate-800/60 transition"
              title="Aktualisieren"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 px-4 pt-3 pb-2 border-b border-slate-800/80 overflow-x-auto flex-shrink-0">
          {[
            { id: 'smart' as const, label: 'Smart Mixe', icon: Sparkles },
            { id: 'party' as const, label: 'Party-Queue', icon: Users },
            { id: 'wrapped' as const, label: 'Wrapped', icon: Trophy },
            { id: 'trends' as const, label: 'Trends & Badges', icon: Flame },
            { id: 'health' as const, label: 'Gesundheit', icon: Activity },
            ...(user?.role === 'admin'
              ? [{ id: 'kpis' as const, label: 'Admin KPIs', icon: BarChart3 }]
              : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-pink-600/30 to-cyan-600/30 border border-cyan-400/50 text-cyan-200'
                    : 'bg-slate-900/60 border border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && (
            <div className="flex items-center justify-center py-12 text-cyan-300 gap-2 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-pink-400" />
              <span>Lade Daten...</span>
            </div>
          )}

          {/* TAB 1: SMART PLAYLISTS */}
          {!loading && activeTab === 'smart' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-400">
                  Mixe rotieren automatisch alle 4 Stunden passend zu deinem Geschmack.
                </p>
                <button
                  type="button"
                  onClick={() => loadTabData(true)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1.5 flex-shrink-0 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Neu mischen</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {smartPlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-cyan-400/50 transition flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xl">{pl.emoji}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 border border-slate-700 font-bold">
                          {pl.tracks.length} Titel
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-100 mt-2">{pl.name}</h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">{pl.description}</p>
                    </div>
                    <button
                      onClick={() => handlePlaySmartPlaylist(pl)}
                      disabled={pl.tracks.length === 0}
                      className="w-full py-2 rounded-xl bg-gradient-to-r from-pink-600/80 to-purple-600/80 hover:from-pink-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Mix abspielen</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: FAMILY PARTY QUEUE */}
          {!loading && activeTab === 'party' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/60 border border-slate-800 rounded-2xl p-3.5">
                <div>
                  <p className="text-xs font-bold text-slate-100">Gemeinsame Familien-Warteschlange</p>
                  <p className="text-[10px] text-slate-400">
                    Jedes Familienmitglied kann über das „•••“-Menü Songs in die Party-Queue werfen.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      setCreatingPartyPass(true);
                      try {
                        const res = await axios.post(
                          '/api/extras/party-pass',
                          { label: 'MiaMusica Party', hours: 12 },
                          { withCredentials: true }
                        );
                        const url = `${window.location.origin}/party?token=${res.data.token}`;
                        setGuestPartyUrl(url);
                        const dataUrl = await QRCode.toDataURL(url, { width: 180, margin: 1 });
                        setGuestPartyQr(dataUrl);
                      } catch {
                        // ignore
                      } finally {
                        setCreatingPartyPass(false);
                      }
                    }}
                    disabled={creatingPartyPass}
                    className="px-3 py-1.5 rounded-xl bg-pink-600/25 hover:bg-pink-600/40 border border-pink-400/50 text-pink-200 text-xs font-bold transition"
                  >
                    {creatingPartyPass ? 'Erstelle...' : '🎉 Gast-QR'}
                  </button>
                  <button
                    onClick={handlePlayPartyQueue}
                    disabled={partyItems.length === 0}
                    className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Abspielen ({partyItems.length})</span>
                  </button>
                  {partyItems.length > 0 && (
                    <button
                      onClick={handleClearPartyQueue}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-rose-300 text-xs font-bold transition"
                    >
                      Leeren
                    </button>
                  )}
                </div>
              </div>

              {guestPartyUrl && (
                <div className="p-4 rounded-2xl bg-slate-950/85 border border-pink-500/45 flex flex-col sm:flex-row items-center gap-4">
                  {guestPartyQr && (
                    <img
                      src={guestPartyQr}
                      alt="Gast Party QR"
                      className="w-32 h-32 rounded-xl bg-white p-1.5 flex-shrink-0"
                    />
                  )}
                  <div className="space-y-2 min-w-0 flex-1 text-center sm:text-left">
                    <p className="text-xs font-black text-pink-300 uppercase">
                      🎉 Gast-Party-Pass aktiv (12 Std., ohne Login!)
                    </p>
                    <p className="text-[11px] text-slate-300">
                      Gäste scannen den QR-Code mit der Handykamera und wünschen &amp; voten Songs direkt im Browser.
                    </p>
                    <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(guestPartyUrl)}
                        className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold"
                      >
                        Link kopieren
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const text = '🎉 MiaMusica Gast-Party-Pass (ohne Login) — wünsch dir Songs & vote mit:';
                          if (typeof navigator !== 'undefined' && navigator.share) {
                            try {
                              await navigator.share({ title: 'MiaMusica Party-Pass', text, url: guestPartyUrl });
                              return;
                            } catch (err: any) {
                              if (err?.name === 'AbortError') return;
                            }
                          }
                          window.open(
                            `https://wa.me/?text=${encodeURIComponent(`${text} ${guestPartyUrl}`)}`,
                            '_blank',
                            'noopener,noreferrer'
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/45 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold"
                      >
                        💬 1-Tap teilen
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGuestPartyUrl('');
                          setGuestPartyQr('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-bold"
                      >
                        Schliessen
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {partyItems.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs bg-slate-950/50 rounded-2xl border border-dashed border-slate-800">
                  <Users className="w-8 h-8 mx-auto text-slate-600 mb-2" />
                  <p className="font-bold text-slate-300">Die Party-Queue ist noch leer</p>
                  <p className="text-[11px] mt-1">Füge Songs über das „•••“-Menü → „In Party-Queue“ hinzu!</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 bg-slate-950/60 border border-slate-800 rounded-2xl overflow-hidden">
                  {partyItems.map((item, idx) => (
                    <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-bold text-slate-500 w-5">{idx + 1}.</span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-100 truncate">{item.track.title}</p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {item.track.artist} · hinzugefügt von <span className="text-pink-300">{item.added_by}</span>
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => handleRemovePartyItem(item.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-400 transition"
                        title="Entfernen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MIAMUSICA WRAPPED */}
          {!loading && activeTab === 'wrapped' && wrapped && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {[
                    { id: 'all' as const, label: 'Gesamt' },
                    { id: 'year' as const, label: 'Letztes Jahr' },
                    { id: 'month' as const, label: '30 Tage' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setWrappedPeriod(p.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                        wrappedPeriod === p.id
                          ? 'bg-pink-500/25 border-pink-400 text-pink-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  {[
                    { id: 'family' as const, label: 'Familie' },
                    { id: 'me' as const, label: wrapped.username },
                  ].map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setWrappedScope(s.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                        wrappedScope === s.id
                          ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-gradient-to-br from-pink-950/60 to-purple-950/40 border border-pink-500/30">
                  <p className="text-[10px] text-slate-400">Abgespielt</p>
                  <p className="text-xl font-black text-pink-300">{wrapped.total_plays}x</p>
                </div>
                <div className="p-3 rounded-2xl bg-gradient-to-br from-cyan-950/60 to-slate-900 border border-cyan-500/30">
                  <p className="text-[10px] text-slate-400">Hörzeit</p>
                  <p className="text-xl font-black text-cyan-300">{wrapped.total_minutes} min</p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] text-slate-400">Gehörte Titel</p>
                  <p className="text-xl font-black text-purple-300">{wrapped.unique_tracks_played}</p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] text-slate-400">Top-Format</p>
                  <p className="text-xl font-black text-emerald-300">{wrapped.top_format}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Top 5 Tracks */}
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                  <h3 className="text-xs font-bold text-pink-300 uppercase tracking-wider">🏆 Top 5 Songs</h3>
                  {wrapped.top_tracks.length === 0 ? (
                    <p className="text-[11px] text-slate-500">Noch keine Wiedergaben in diesem Zeitraum.</p>
                  ) : (
                    wrapped.top_tracks.map((t, i) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="truncate">
                          <span className="text-slate-500 mr-1.5">{i + 1}.</span>
                          <span className="text-slate-100 font-bold">{t.title}</span>
                          <span className="text-slate-400 ml-1">– {t.artist}</span>
                        </div>
                        <span className="text-cyan-300 font-bold flex-shrink-0">{t.plays}x</span>
                      </div>
                    ))
                  )}
                </div>

                {/* Top Artists & Genres */}
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                  <div>
                    <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">🎤 Top Künstler</h3>
                    {wrapped.top_artists.length === 0 ? (
                      <p className="text-[11px] text-slate-500">Noch keine Daten.</p>
                    ) : (
                      wrapped.top_artists.map((a, i) => (
                        <div key={a.artist} className="flex items-center justify-between text-xs py-0.5">
                          <span className="truncate text-slate-200">{i + 1}. {a.artist}</span>
                          <span className="text-pink-300 font-bold">{a.plays}x</span>
                        </div>
                      ))
                    )}
                  </div>
                  {wrapped.top_genres.length > 0 && (
                    <div className="pt-2 border-t border-slate-800">
                      <h3 className="text-xs font-bold text-purple-300 uppercase tracking-wider mb-2">🏷️ Top Genres</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {wrapped.top_genres.map((g) => (
                          <span
                            key={g.genre}
                            className="px-2 py-0.5 rounded-full bg-purple-950/70 border border-purple-500/40 text-purple-200 text-[10px] font-bold"
                          >
                            {g.genre} ({g.plays}x)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: LIBRARY HEALTH DASHBOARD */}
          {!loading && activeTab === 'health' && health && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] text-slate-400">Titel gesamt</p>
                  <p className="text-xl font-black text-white">{health.total_tracks}</p>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-950/50 border border-emerald-500/30">
                  <p className="text-[10px] text-emerald-300">Verlustfrei (Hi-Fi)</p>
                  <p className="text-xl font-black text-emerald-300">{health.lossless_tracks}</p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] text-slate-400 flex items-center gap-1">
                    <HardDrive className="w-3 h-3" /> Audio-Speicher
                  </p>
                  <p className="text-xl font-black text-cyan-300">{health.audio_storage_mb} MB</p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800">
                  <p className="text-[10px] text-slate-400">Cover-Abdeckung</p>
                  <p className="text-xl font-black text-emerald-300">
                    {health.total_tracks > 0
                      ? `${Math.round(((health.total_tracks - health.missing_covers) / health.total_tracks) * 100)}%`
                      : '100%'}
                  </p>
                </div>
              </div>

              {/* Formats Distribution */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Disc3 className="w-4 h-4" /> Format-Verteilung
                </h3>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(health.formats).map(([fmt, cnt]) => (
                    <span
                      key={fmt}
                      className="px-3 py-1 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200"
                    >
                      {fmt}: <span className="text-cyan-300">{cnt}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Health Checks */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
                <h3 className="text-xs font-bold text-pink-300 uppercase tracking-wider mb-1">Mediathek-Check</h3>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">Fehlende Cover-Bilder</span>
                  <div className="flex items-center gap-2">
                    <span className={health.missing_covers > 0 ? 'text-amber-300 font-bold' : 'text-emerald-400 font-bold'}>
                      {health.missing_covers === 0 ? '✓ Alle vorhanden' : `${health.missing_covers} Titel`}
                    </span>
                    {health.missing_covers > 0 && !fetchingCovers && (
                      <button
                        type="button"
                        onClick={handleFetchMissingCovers}
                        className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold transition"
                      >
                        🖼️ Jetzt laden
                      </button>
                    )}
                    {fetchingCovers && (
                      <button
                        type="button"
                        onClick={handleCancelCoverFetch}
                        disabled={Boolean(coverProgress?.cancel_requested)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[10px] font-bold transition"
                      >
                        {coverProgress?.cancel_requested ? 'Stoppt...' : 'Abbrechen'}
                      </button>
                    )}
                  </div>
                </div>
                {coverProgress && coverProgress.running && (
                  <div className="space-y-1.5 bg-cyan-950/40 border border-cyan-500/30 rounded-xl p-2.5">
                    <div className="flex items-center justify-between text-[11px] text-cyan-200 font-bold">
                      <span className="truncate max-w-[70%]">
                        🔍 {coverProgress.current_track || coverProgress.message || 'Suche Cover...'}
                      </span>
                      <span>
                        {coverProgress.processed} / {coverProgress.total} ({coverProgress.updated} ✓)
                      </span>
                    </div>
                    <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-cyan-400 h-full transition-all duration-300"
                        style={{
                          width: `${
                            coverProgress.total > 0
                              ? Math.round((coverProgress.processed / coverProgress.total) * 100)
                              : 10
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}
                {coverFetchMsg && (!coverProgress || !coverProgress.running) && (
                  <p className="text-[11px] text-cyan-300 bg-cyan-950/50 border border-cyan-500/30 rounded-lg px-2.5 py-1.5">
                    {coverFetchMsg}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Fehlende Genres</span>
                  <span className={health.missing_genres > 0 ? 'text-amber-300 font-bold' : 'text-emerald-400 font-bold'}>
                    {health.missing_genres === 0 ? '✓ Alle zugeordnet' : `${health.missing_genres} Titel`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Verwaiste / fehlende Audiodateien</span>
                  <span className={health.missing_files > 0 ? 'text-rose-400 font-bold flex items-center gap-1' : 'text-emerald-400 font-bold flex items-center gap-1'}>
                    {health.missing_files > 0 ? (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" /> {health.missing_files} fehlend
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Alles intakt
                      </>
                    )}
                  </span>
                </div>
              </div>

              {/* Automatic & 1-Click DB Backups */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                    💾 Datenbank-Backups (Auto + 1-Klick)
                  </h3>
                  <button
                    type="button"
                    onClick={handleCreateBackup}
                    disabled={creatingBackup}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-bold transition"
                  >
                    {creatingBackup ? 'Sichere...' : '💾 Backup jetzt'}
                  </button>
                </div>
                {backupMsg && (
                  <p className="text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
                    {backupMsg}
                  </p>
                )}
                {health.backups && health.backups.length > 0 ? (
                  <div className="space-y-1 text-[11px] text-slate-300">
                    {health.backups.map((b) => (
                      <div key={b.filename} className="flex items-center justify-between">
                        <span className="truncate font-mono text-slate-300">{b.filename}</span>
                        <span className="text-slate-500 flex-shrink-0">{b.size_kb} KB</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">Noch keine Backups vorhanden – klicke auf „Backup jetzt“.</p>
                )}
              </div>

              {/* Local Device Offline Storage Manager */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3 text-xs">
                <div>
                  <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
                    📱 Offline-Speicher auf diesem Gerät
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {offlineStats.count} Offline-Titel gespeichert ({offlineStats.totalMB} MB belegt)
                  </p>
                </div>
                {offlineStats.count > 0 && (
                  <button
                    type="button"
                    disabled={clearingOffline}
                    onClick={async () => {
                      if (!(await askConfirm('Alle Offline-Songs auf diesem Gerät löschen? (Auf dem Server bleiben alle Songs erhalten.)', { title: 'Offline-Cache leeren', confirmLabel: 'Alle löschen' }))) return;
                      setClearingOffline(true);
                      await clearAllOfflineTracks();
                      setOfflineStats({ count: 0, totalMB: 0 });
                      setClearingOffline(false);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-rose-300 text-[10px] font-bold transition flex-shrink-0"
                  >
                    {clearingOffline ? 'Leere...' : 'Speicher leeren'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 4b: FAMILY TRENDS & GAMIFICATION */}
          {!loading && activeTab === 'trends' && gamification && (
            <div className="space-y-4">
              {/* Personal Level & Streak Hero */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-pink-500/15 to-cyan-500/15 border border-amber-400/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">
                      Level {gamification.me.level_number} · {gamification.me.username}
                    </p>
                    <h3 className="text-lg font-black text-white">{gamification.me.level_name}</h3>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-500/20 border border-orange-400/50 text-orange-200 text-xs font-black">
                      🔥 {gamification.me.streak_days} Tage Serie
                    </span>
                    <p className="text-[10px] text-slate-300 mt-1">{gamification.me.xp} XP gesamt</p>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="h-2.5 rounded-full bg-slate-950/80 overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-amber-400 via-pink-500 to-cyan-400"
                      style={{ width: `${gamification.me.progress_pct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Fortschritt zum nächsten Rang</span>
                    <span className="text-cyan-300 font-bold">{gamification.me.progress_pct}%</span>
                  </div>
                </div>
              </div>

              {/* Badges Grid */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  🏅 Deine Abzeichen ({gamification.me.badges.filter((b) => b.unlocked).length}/
                  {gamification.me.badges.length})
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {gamification.me.badges.map((b) => (
                    <div
                      key={b.id}
                      className={`p-3 rounded-xl border transition ${
                        b.unlocked
                          ? 'bg-emerald-500/10 border-emerald-400/45 text-white'
                          : 'bg-slate-950/60 border-slate-800 text-slate-500 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{b.emoji}</span>
                        <span className="text-xs font-bold truncate">{b.title}</span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1">{b.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Family Trending Tracks (7d) */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-pink-300">
                    🔥 Was gerade in der Familie trendet (7 Tage)
                  </h3>
                  {gamification.trends.top_mood && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/40 text-purple-200 font-bold">
                      Mood: {gamification.trends.top_mood}
                    </span>
                  )}
                </div>
                {gamification.trends.tracks.length === 0 ? (
                  <p className="text-xs text-slate-500">Spiele ein paar Songs ab, um die Wochen-Charts zu füllen!</p>
                ) : (
                  <div className="space-y-1.5">
                    {gamification.trends.tracks.map((item, idx) => (
                      <div
                        key={item.track.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-900/80 border border-slate-800/80"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-5 text-center text-xs font-black text-amber-400">#{idx + 1}</span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{item.track.title}</p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {item.track.artist} · {item.plays}× gespielt
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            playTrack(item.track, [item.track]);
                            onClose();
                          }}
                          className="p-1.5 rounded-full bg-pink-600 hover:bg-pink-500 text-white flex-shrink-0"
                          title="Abspielen"
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Friendly Family Leaderboard */}
              {gamification.leaderboard.length > 0 && (
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    🥇 Familien-Rangliste (diese Woche)
                  </h3>
                  <div className="space-y-1.5">
                    {gamification.leaderboard.map((entry, idx) => (
                      <div
                        key={entry.username}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs border ${
                          entry.is_me
                            ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200 font-bold'
                            : 'bg-slate-900/70 border-slate-800 text-slate-300'
                        }`}
                      >
                        <span>
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`} {entry.username}
                        </span>
                        <span className="text-[11px] text-slate-300">
                          {entry.plays_7d} Plays · ~{entry.minutes_7d} Min.
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Stage 2: Privacy-First Opt-In Global MiaMusica Trends */}
              {globalTrends && (
                <div className="p-4 rounded-2xl bg-slate-950/75 border border-cyan-500/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                        🌍 Globale MiaMusica-Trends (7 Tage)
                      </h3>
                      <p className="text-[10px] text-slate-400">
                        100 % anonym per Opt-In — nur Song-, Skin- &amp; Radio-Zähler, niemals Namen oder IPs.
                      </p>
                    </div>
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        disabled={togglingGlobalOptIn}
                        onClick={async () => {
                          setTogglingGlobalOptIn(true);
                          try {
                            await axios.post(
                              '/api/extras/global-trends/settings',
                              { opt_in: !globalTrends.opt_in },
                              { withCredentials: true }
                            );
                            const refreshed = await axios.get('/api/extras/global-trends', { withCredentials: true });
                            setGlobalTrends(refreshed.data);
                          } catch {
                            // ignore
                          } finally {
                            setTogglingGlobalOptIn(false);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                          globalTrends.opt_in
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-400'
                        }`}
                      >
                        {togglingGlobalOptIn
                          ? 'Speichere...'
                          : globalTrends.opt_in
                          ? '✓ Anonymes Teilen: AN'
                          : 'Anonymes Teilen: AUS'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase text-pink-300">🎵 Global Top Songs</p>
                      {globalTrends.top_tracks.length === 0 ? (
                        <p className="text-[10px] text-slate-500">Aktiviere Opt-In, um globale Trends zu füllen.</p>
                      ) : (
                        globalTrends.top_tracks.slice(0, 5).map((t, i) => (
                          <div key={i} className="flex justify-between gap-1 text-[11px]">
                            <span className="truncate text-slate-200">{t.title}</span>
                            <span className="text-pink-300 font-bold flex-shrink-0">{t.plays}×</span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase text-cyan-300">🎨 Beliebteste Skins</p>
                      {globalTrends.top_skins.length === 0 ? (
                        <p className="text-[10px] text-slate-500">Noch keine Skin-Stimmen.</p>
                      ) : (
                        globalTrends.top_skins.slice(0, 5).map((s, i) => (
                          <div key={i} className="flex justify-between gap-1 text-[11px]">
                            <span className="truncate text-slate-200 capitalize">{s.skin}</span>
                            <span className="text-cyan-300 font-bold flex-shrink-0">{s.uses}×</span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase text-amber-300">📻 Top Radiosender</p>
                      {globalTrends.top_radios.length === 0 ? (
                        <p className="text-[10px] text-slate-500">Noch keine Radio-Trends.</p>
                      ) : (
                        globalTrends.top_radios.slice(0, 5).map((r, i) => (
                          <div key={i} className="flex justify-between gap-1 text-[11px]">
                            <span className="truncate text-slate-200">{r.name}</span>
                            <span className="text-amber-300 font-bold flex-shrink-0">{r.plays}×</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: ADMIN / FOUNDER KPIs */}
          {!loading && activeTab === 'kpis' && adminKpis && (
            <div className="space-y-4">
              {/* Release Mode & Mobile Push Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-950/80 border border-cyan-500/35 text-xs">
                <div>
                  <span className="text-[10px] uppercase tracking-widest text-slate-400 block">
                    Aktiver Release-Modus
                  </span>
                  <span className="font-black text-cyan-300 uppercase">
                    {adminKpis.release_mode === 'open_beta'
                      ? '🎉 Open Beta (Alle Features kostenlos)'
                      : '☁️ Regulär (Open Source + Family Cloud)'}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={pushTesting}
                    onClick={async () => {
                      setPushTesting(true);
                      setPushFeedback('');
                      try {
                        const r = await axios.post('/api/extras/admin-test-push', {}, { withCredentials: true });
                        setPushFeedback(r.data?.message || 'Test-Push gesendet!');
                      } catch {
                        setPushFeedback('Test-Push fehlgeschlagen.');
                      } finally {
                        setPushTesting(false);
                      }
                    }}
                    className={`text-[10px] px-2.5 py-1 rounded-full border font-bold transition ${
                      adminKpis.push_configured
                        ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/25'
                        : 'bg-slate-800/80 border-slate-700 text-slate-400'
                    }`}
                  >
                    {pushTesting ? 'Sende Push...' : adminKpis.push_configured ? '📱 Handy-Push testen' : '📱 Push inaktiv'}
                  </button>
                  <span className="text-[10px] px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-bold">
                    Admin-Ansicht
                  </span>
                </div>
                {pushFeedback && (
                  <p className="w-full text-[11px] text-emerald-300 font-bold pt-1 border-t border-slate-800/80">
                    {pushFeedback}
                  </p>
                )}
              </div>

              {/* Core KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase">Nutzer gesamt</p>
                  <p className="text-xl font-black text-white mt-0.5">{adminKpis.users.total}</p>
                  <p className="text-[10px] text-cyan-300 mt-0.5">
                    DAU {adminKpis.users.dau} · WAU {adminKpis.users.wau} · MAU {adminKpis.users.mau}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase">Plays (24h / 7d)</p>
                  <p className="text-xl font-black text-pink-300 mt-0.5">
                    {adminKpis.plays.last_24h} / {adminKpis.plays.last_7d}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    30d: {adminKpis.plays.last_30d} · Total: {adminKpis.plays.total}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase flex items-center gap-1">
                    <Download className="w-3 h-3 text-emerald-400" />
                    GitHub Downloads
                  </p>
                  <p className="text-xl font-black text-emerald-300 mt-0.5">
                    {adminKpis.github.repo_public ? adminKpis.github.total_downloads : 'Privat'}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {adminKpis.github.repo_public
                      ? `⭐ ${adminKpis.github.stars} · Issues ${adminKpis.github.open_issues}`
                      : 'Repo noch privat'}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-950/75 border border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase">Fehler (24h)</p>
                  <p
                    className={`text-xl font-black mt-0.5 ${
                      adminKpis.library.failed_imports_24h === 0 ? 'text-emerald-300' : 'text-rose-400'
                    }`}
                  >
                    {adminKpis.library.failed_imports_24h}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Speicher: {adminKpis.library.audio_storage_mb} MB
                  </p>
                </div>
              </div>

              {/* VPS Storage Capacity & Early Infomaniak Alert */}
              {adminKpis.library.capacity && (() => {
                const cap = adminKpis.library.capacity;
                const isCrit = cap.status === 'critical';
                const isWarn = cap.status === 'warning';
                const borderClass = isCrit
                  ? 'border-rose-500/50 bg-rose-950/35'
                  : isWarn
                  ? 'border-amber-500/50 bg-amber-950/30'
                  : 'border-slate-800 bg-slate-950/70';
                const barClass = isCrit
                  ? 'bg-gradient-to-r from-rose-500 to-red-400'
                  : isWarn
                  ? 'bg-gradient-to-r from-amber-500 to-orange-400'
                  : 'bg-gradient-to-r from-emerald-500 to-cyan-400';

                return (
                  <div className={`p-4 rounded-2xl border space-y-2 text-xs ${borderClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold uppercase text-[11px] text-white flex items-center gap-1.5">
                        <span>{isCrit ? '🚨' : isWarn ? '⚠️' : '💾'}</span>
                        <span>VPS-Speicher & Frühwarnung</span>
                      </h3>
                      <span
                        className={`text-[11px] font-black ${
                          isCrit ? 'text-rose-300' : isWarn ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        {cap.disk_used_pct}% ({cap.disk_used_gb} / {cap.disk_total_gb} GB)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                      <div
                        className={`h-full transition-all ${barClass}`}
                        style={{ width: `${Math.min(100, Math.max(2, cap.disk_used_pct))}%` }}
                      />
                    </div>
                    <p
                      className={`text-[11px] leading-snug ${
                        isCrit ? 'text-rose-200 font-semibold' : isWarn ? 'text-amber-200' : 'text-slate-300'
                      }`}
                    >
                      {cap.recommendation}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Schwellen: Warnung ab {cap.warn_pct}% · Kritisch ab {cap.crit_pct}% · Push via ntfy.sh (24h Cooldown) · Bevorzugter Ausbau: {cap.target_provider}
                    </p>
                  </div>
                );
              })()}

              {/* GitHub Downloads by OS */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-cyan-300 uppercase text-[11px]">
                    📦 Desktop-Downloads nach Plattform ({adminKpis.github.latest_tag || 'v1.0.0'})
                  </h3>
                  <span className="text-[10px] text-slate-500">{adminKpis.github.repo}</span>
                </div>
                {adminKpis.github.repo_public ? (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-center">
                      <p className="text-[10px] text-slate-400">🍎 macOS</p>
                      <p className="text-base font-black text-white">{adminKpis.github.by_platform.mac}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-center">
                      <p className="text-[10px] text-slate-400">🪟 Windows</p>
                      <p className="text-base font-black text-white">{adminKpis.github.by_platform.windows}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-center">
                      <p className="text-[10px] text-slate-400">🐧 Linux</p>
                      <p className="text-base font-black text-white">{adminKpis.github.by_platform.linux}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-300">
                    Sobald du dein GitHub-Repo auf <strong>Public</strong> stellst, erscheinen hier automatisch Live-Downloadzahlen pro Betriebssystem.
                  </p>
                )}
              </div>

              {/* Library Completeness Bars */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2.5 text-xs">
                <h3 className="font-bold text-cyan-300 uppercase text-[11px]">
                  🩺 Mediathek-Qualität ({adminKpis.library.total_tracks} Titel)
                </h3>
                {[
                  { label: 'Album-Cover', pct: adminKpis.library.cover_pct, color: 'bg-pink-500' },
                  { label: 'Erscheinungsjahre', pct: adminKpis.library.year_pct, color: 'bg-cyan-500' },
                  { label: 'Audio-Analyse (BPM/Mood)', pct: adminKpis.library.analysis_pct, color: 'bg-purple-500' },
                  { label: 'Tracknummern', pct: adminKpis.library.track_num_pct, color: 'bg-emerald-500' },
                ].map((row) => (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{row.label}</span>
                      <span className="font-bold text-white">{row.pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                      <div className={`h-full ${row.color}`} style={{ width: `${row.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Feature Usage & Top Songs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <h3 className="font-bold text-amber-300 uppercase text-[11px]">
                    🔥 Beliebteste Features (30d)
                  </h3>
                  {adminKpis.features.top_30d.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Noch keine Feature-Events erfasst — Daten sammeln sich ab sofort automatisch lokal.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {adminKpis.features.top_30d.map((f) => (
                        <div key={f.feature} className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-200">{f.feature}</span>
                          <span className="font-bold text-amber-300">{f.uses}×</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <h3 className="font-bold text-pink-300 uppercase text-[11px]">
                    🎵 Top Songs (7 Tage)
                  </h3>
                  {adminKpis.plays.top_tracks_7d.length === 0 ? (
                    <p className="text-[11px] text-slate-500">Noch keine Plays in den letzten 7 Tagen.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {adminKpis.plays.top_tracks_7d.map((tr) => (
                        <div key={tr.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-200 truncate">
                            {tr.artist} – {tr.title}
                          </span>
                          <span className="font-bold text-pink-300 flex-shrink-0">{tr.plays}×</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
