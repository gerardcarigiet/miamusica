'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Disc3,
  Loader2,
  Play,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';

interface CdTrackItem {
  track_number: number;
  filename: string;
  source_path: string;
  title: string;
  artist: string;
  duration: number;
}

interface DetectedCd {
  volume_name: string;
  mount_path: string;
  discid?: string | null;
  disc_type?: 'audio' | 'data';
  metadata_matched?: boolean;
  album: string;
  artist: string;
  year?: string;
  genre?: string;
  cover_url?: string | null;
  track_count: number;
  tracks: CdTrackItem[];
}

interface SearchRelease {
  id: string;
  title: string;
  artist: string;
  year?: string;
  country?: string;
  track_count?: number;
}

function playSuccessChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880.0]; // D5 -> A5 gentle warm chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.46);
    });
  } catch {
    // ignore audio chime errors
  }
}

export default function CdRetterAutoOverlay() {
  const router = useRouter();
  const [disc, setDisc] = useState<DetectedCd | null>(null);
  const [format, setFormat] = useState<'m4a' | 'flac'>('m4a');
  const [autoRipMode, setAutoRipMode] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [ripping, setRipping] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    title: string;
    stage: string;
    percent: number;
  } | null>(null);
  const [doneSummary, setDoneSummary] = useState<{
    album: string;
    uploaded: number;
    skipped: number;
    failed: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionStats, setSessionStats] = useState<{ discs: number; tracks: number }>({
    discs: 0,
    tracks: 0,
  });

  // Fallback MusicBrainz search state
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchRelease[]>([]);
  const [applyingReleaseId, setApplyingReleaseId] = useState<string | null>(null);

  const rippingRef = useRef(false);
  const discRef = useRef<DetectedCd | null>(null);
  discRef.current = disc;

  const startRip = useCallback(
    async (targetDisc: DetectedCd, chosenFormat: 'm4a' | 'flac') => {
      const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
      if (!bridge?.ripAndUploadCD || rippingRef.current) return;

      rippingRef.current = true;
      setRipping(true);
      setCountdown(null);
      setErrorMsg(null);
      setDoneSummary(null);
      setProgress({
        current: 1,
        total: targetDisc.tracks.length,
        title: targetDisc.tracks[0]?.title || 'Starte…',
        stage: 'ripping',
        percent: 2,
      });

      try {
        const res = await bridge.ripAndUploadCD({
          album: targetDisc.album,
          artist: targetDisc.artist,
          genre: targetDisc.genre || 'Unbekannt',
          year: targetDisc.year || '',
          cover_url: targetDisc.cover_url || null,
          format: chosenFormat,
          mount_path: targetDisc.mount_path,
          auto_eject: true,
          tracks: targetDisc.tracks.map((t) => ({
            track_number: t.track_number,
            source_path: t.source_path,
            title: t.title,
            artist: t.artist || targetDisc.artist,
            duration: t.duration,
          })),
        });

        if (res?.ok) {
          const uploaded = Number(res.uploaded || 0);
          const skipped = Number(res.skipped || 0);
          const failed = Number(res.failed || 0);
          setDoneSummary({
            album: targetDisc.album,
            uploaded,
            skipped,
            failed,
          });
          setSessionStats((prev) => ({
            discs: prev.discs + 1,
            tracks: prev.tracks + uploaded,
          }));
          playSuccessChime();
          window.dispatchEvent(new CustomEvent('miamusica:library-updated'));
        } else {
          setErrorMsg(res?.error || 'CD-Import fehlgeschlagen.');
        }
      } catch {
        setErrorMsg('Unerwarteter Fehler beim CD-Import.');
      } finally {
        rippingRef.current = false;
        setRipping(false);
        setProgress(null);
      }
    },
    []
  );

  // Subscribe to Desktop IPC events
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (!bridge?.isDesktop) return;

    bridge.getCdAutoRipMode?.().then((res: any) => {
      if (res && typeof res.enabled === 'boolean') {
        setAutoRipMode(res.enabled);
      }
    });

    const unsubInsert = bridge.onCdInserted?.((data: any) => {
      const inserted: DetectedCd | undefined = data?.disc;
      if (!inserted || !inserted.tracks?.length) return;
      setDisc(inserted);
      setDoneSummary(null);
      setErrorMsg(null);
      setShowSearch(!inserted.metadata_matched);
      setSearchResults([]);
      setSearchQuery(inserted.metadata_matched ? '' : inserted.album !== 'Audio CD' ? inserted.album : '');

      const autoOn = Boolean(data?.autoRipEnabled);
      setAutoRipMode(autoOn);
      if (autoOn && inserted.metadata_matched && !rippingRef.current) {
        setCountdown(3);
      } else {
        setCountdown(null);
      }
    });

    const unsubRemove = bridge.onCdRemoved?.((data: any) => {
      if (discRef.current && data?.mount_path === discRef.current.mount_path && !rippingRef.current) {
        setCountdown(null);
        // Keep doneSummary visible so the user sees the celebration + "Nächste CD einlegen"
        if (!doneSummary) {
          setDisc(null);
        }
      }
    });

    const unsubProgress = bridge.onCdRipProgress?.((p: any) => {
      if (rippingRef.current && p) {
        setProgress(p);
      }
    });

    return () => {
      if (typeof unsubInsert === 'function') unsubInsert();
      if (typeof unsubRemove === 'function') unsubRemove();
      if (typeof unsubProgress === 'function') unsubProgress();
    };
  }, [doneSummary]);

  // Countdown tick for Fließband-Modus
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      if (discRef.current && !rippingRef.current) {
        startRip(discRef.current, format);
      }
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [countdown, format, startRip]);

  const toggleAutoRipMode = async () => {
    const next = !autoRipMode;
    setAutoRipMode(next);
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    try {
      await bridge?.setCdAutoRipMode?.(next);
    } catch {
      // ignore
    }
    if (!next) {
      setCountdown(null);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (!bridge?.searchCdMetadata) return;
    setSearching(true);
    try {
      const res = await bridge.searchCdMetadata(q);
      setSearchResults(res?.releases || []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleApplyRelease = async (rel: SearchRelease) => {
    if (!disc) return;
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (!bridge?.loadCdRelease) return;
    setApplyingReleaseId(rel.id);
    try {
      const detail = await bridge.loadCdRelease(rel.id);
      if (detail?.ok) {
        setDisc((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            metadata_matched: true,
            album: detail.album || rel.title,
            artist: detail.artist || rel.artist,
            year: detail.year || rel.year || '',
            genre: detail.genre || prev.genre || 'Unbekannt',
            cover_url: detail.cover_url || prev.cover_url || null,
            tracks: prev.tracks.map((tr) => {
              const matched = detail.tracks?.[tr.track_number];
              return matched
                ? { ...tr, title: matched.title || tr.title, artist: matched.artist || detail.artist || tr.artist }
                : { ...tr, artist: detail.artist || tr.artist };
            }),
          };
        });
        setShowSearch(false);
        setSearchResults([]);
      }
    } finally {
      setApplyingReleaseId(null);
    }
  };

  if (!disc && !doneSummary) return null;

  return (
    <div className="fixed bottom-24 right-4 z-[95] w-[370px] max-w-[calc(100vw-2rem)] rounded-2xl border border-amber-400/45 bg-slate-950/95 backdrop-blur-xl shadow-2xl shadow-black/60 p-4 text-slate-100 font-sans space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {disc?.cover_url ? (
            <img
              src={disc.cover_url}
              alt={disc.album}
              className={`w-12 h-12 rounded-xl object-cover border border-amber-400/40 shrink-0 ${
                ripping ? 'animate-pulse' : ''
              }`}
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500/25 to-pink-500/25 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Disc3 className={`w-6 h-6 text-amber-300 ${ripping ? 'animate-spin' : ''}`} />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              {doneSummary ? 'CD gerettet!' : ripping ? 'CD-Retter aktiv…' : 'Audio-CD erkannt'}
            </p>
            <h3 className="text-sm font-bold text-white truncate">
              {doneSummary ? doneSummary.album : disc?.album}
            </h3>
            {!doneSummary && disc && (
              <p className="text-xs text-slate-300 truncate">
                {disc.artist}
                {disc.year ? ` · ${disc.year}` : ''} · {disc.track_count} Titel
              </p>
            )}
          </div>
        </div>
        {!ripping && (
          <button
            type="button"
            onClick={() => {
              setCountdown(null);
              setDisc(null);
              setDoneSummary(null);
            }}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Schliessen"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Session Gamification Counter */}
      {sessionStats.discs > 0 && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3 py-1.5 text-[11px] text-emerald-200 flex items-center justify-between">
          <span>
            🎉 Heute gerettet: <strong>{sessionStats.discs} CD{sessionStats.discs > 1 ? 's' : ''}</strong> · {sessionStats.tracks} Songs
          </span>
          {autoRipMode && <span className="text-amber-300 font-bold">⚡ Fließband</span>}
        </div>
      )}

      {/* Done Celebration */}
      {doneSummary && (
        <div className="space-y-2.5">
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-xs text-emerald-100 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                {doneSummary.uploaded} Titel in deiner Family Cloud gespeichert!
              </p>
              <p className="text-[11px] text-emerald-200/80 mt-0.5">
                {doneSummary.skipped > 0 ? `${doneSummary.skipped} bereits vorhanden · ` : ''}
                CD wurde ausgeworfen — leg einfach die nächste ein.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDoneSummary(null);
                setDisc(null);
                router.push('/');
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-pink-500 hover:from-amber-300 hover:to-pink-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>In Sammlung öffnen</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Ripping Progress */}
      {ripping && progress && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span className="truncate">
              {progress.stage === 'uploading' ? '☁️ Lade hoch' : '💿 Rippe'} ({progress.current}/{progress.total}): {progress.title}
            </span>
            <span className="font-mono text-amber-300 shrink-0 ml-2">{progress.percent}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-pink-500 transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, progress.percent || 0))}%` }}
            />
          </div>
        </div>
      )}

      {/* Pre-Rip Controls */}
      {!ripping && !doneSummary && disc && (
        <>
          {/* Fallback MusicBrainz Search when DiscID didn't match or user wants to adjust */}
          {showSearch ? (
            <div className="space-y-2 rounded-xl bg-slate-900/90 border border-slate-800 p-2.5">
              <p className="text-[11px] text-amber-200 font-semibold">
                🔍 Album &amp; Cover per 1 Klick zuordnen:
              </p>
              <form onSubmit={handleSearch} className="flex gap-1.5">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Album oder Künstler…"
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold hover:bg-cyan-500/30 transition"
                >
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                </button>
              </form>
              {searchResults.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {searchResults.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      disabled={applyingReleaseId !== null}
                      onClick={() => handleApplyRelease(rel)}
                      className="w-full text-left px-2 py-1.5 rounded-lg bg-slate-950/80 hover:bg-cyan-500/20 border border-slate-800 hover:border-cyan-400/50 transition text-[11px]"
                    >
                      <p className="font-bold text-slate-100 truncate">
                        {applyingReleaseId === rel.id ? 'Lade Trackliste…' : rel.title}
                      </p>
                      <p className="text-slate-400 truncate">
                        {rel.artist}
                        {rel.year ? ` · ${rel.year}` : ''}
                        {rel.track_count ? ` · ${rel.track_count} Titel` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowSearch(true)}
              className="text-[11px] text-slate-400 hover:text-cyan-300 underline underline-offset-2 transition"
            >
              Anderes Album / Cover suchen
            </button>
          )}

          {/* Format + Fließband Toggle */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setFormat('m4a')}
                className={`px-2 py-1 rounded-md font-bold transition ${
                  format === 'm4a' ? 'bg-amber-400/25 text-amber-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                M4A 256k
              </button>
              <button
                type="button"
                onClick={() => setFormat('flac')}
                className={`px-2 py-1 rounded-md font-bold transition ${
                  format === 'flac' ? 'bg-cyan-400/25 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                FLAC Hi-Fi
              </button>
            </div>

            <button
              type="button"
              onClick={toggleAutoRipMode}
              className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 transition ${
                autoRipMode
                  ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
              title="Fließband-Modus: Jede eingelegte CD automatisch rippen, hochladen & auswerfen"
            >
              <Zap className="w-3 h-3" />
              <span>Fließband {autoRipMode ? 'AN' : 'AUS'}</span>
            </button>
          </div>

          {/* Countdown or 1-Click Action */}
          {countdown !== null ? (
            <div className="flex items-center gap-2">
              <div className="flex-1 py-2 px-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-100 text-xs font-bold text-center">
                ⚡ Startet automatisch in {countdown}s…
              </div>
              <button
                type="button"
                onClick={() => setCountdown(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition"
              >
                Stopp
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => startRip(disc, format)}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-pink-500 hover:from-amber-300 hover:to-pink-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20 transition"
            >
              <Sparkles className="w-4 h-4" />
              <span>✨ Jetzt in 1 Klick retten ({format.toUpperCase()})</span>
            </button>
          )}
        </>
      )}

      {errorMsg && (
        <p className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-2.5 py-1.5">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
