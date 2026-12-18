'use client';

import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Check,
  ExternalLink,
  Globe,
  Heart,
  Home,
  Loader2,
  Music,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';

export interface RecommendationItem {
  title: string;
  artist: string;
  album: string;
  cover_url: string;
  youtube_query: string;
  preview_url?: string | null;
  can_download?: boolean;
  source?: 'library' | 'external';
  track_id?: number | null;
  reason?: string;
}

interface ArtistFeedbackSummary {
  artist: string;
  norm_artist: string;
  likes: number;
  dislikes: number;
  net_score: number;
}

interface RecentFeedbackItem {
  id: number;
  source: string;
  track_id?: number | null;
  artist: string;
  title: string;
  action: 'like' | 'dislike' | 'dismiss';
  created_at?: string | null;
}

interface FeedbackSummaryResponse {
  total_count: number;
  boosted_artists: ArtistFeedbackSummary[];
  muted_artists: ArtistFeedbackSummary[];
  recent_items: RecentFeedbackItem[];
}

interface UndoState {
  recKey: string;
  rec: RecommendationItem;
  action: 'like' | 'dislike' | 'dismiss';
  feedbackId: number | null;
}

interface RecommendationsSectionProps {
  recommendations: RecommendationItem[];
  mode: 'library' | 'external';
  loading?: boolean;
  isIosNative?: boolean;
  canImport?: boolean;
  favoritesSet?: Set<number>;
  onToggleFavoriteTrack?: (trackId: number) => void;
  onModeChange: (mode: 'library' | 'external') => void;
  onRefresh: () => void;
  onPlayLibraryTrack: (trackId: number) => void;
  onPlayInApp: (rec: RecommendationItem) => void;
  onDownload: (rec: RecommendationItem) => void;
  onLikeRec?: (rec: RecommendationItem) => Promise<number | null> | void;
  onDislikeRec?: (rec: RecommendationItem) => Promise<number | null> | void;
  onDismissRec?: (rec: RecommendationItem) => Promise<number | null> | void;
  onUndoRecFeedback?: (
    feedbackId: number,
    rec: RecommendationItem,
    action: 'like' | 'dislike' | 'dismiss'
  ) => Promise<void> | void;
  onResetDismissed?: () => void;
}

export default function RecommendationsSection({
  recommendations,
  mode,
  loading = false,
  isIosNative = false,
  canImport = false,
  favoritesSet,
  onToggleFavoriteTrack,
  onModeChange,
  onRefresh,
  onPlayLibraryTrack,
  onPlayInApp,
  onDownload,
  onLikeRec,
  onDislikeRec,
  onDismissRec,
  onUndoRecFeedback,
  onResetDismissed,
}: RecommendationsSectionProps) {
  const [likedRecKeys, setLikedRecKeys] = useState<string[]>([]);
  const [importedRecKeys, setImportedRecKeys] = useState<string[]>([]);
  const [dismissedRecKeys, setDismissedRecKeys] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('miamusica_dismissed_recs_v1');
        if (raw) return JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    return [];
  });

  const [hideRecsSection, setHideRecsSection] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('miamusica_hide_recs_v1') === '1';
    }
    return false;
  });

  const [swipeRec, setSwipeRec] = useState<{
    key: string;
    startX: number;
    startY: number;
    dx: number;
    locked?: boolean;
  } | null>(null);

  const [undoToast, setUndoToast] = useState<UndoState | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showTastePanel, setShowTastePanel] = useState(false);
  const [tasteLoading, setTasteLoading] = useState(false);
  const [tasteSummary, setTasteSummary] = useState<FeedbackSummaryResponse | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const fetchTasteSummary = async () => {
    setTasteLoading(true);
    try {
      const res = await axios.get('/api/recommendations/feedback/summary', { withCredentials: true });
      setTasteSummary(res.data);
    } catch {
      // ignore
    } finally {
      setTasteLoading(false);
    }
  };

  useEffect(() => {
    if (showTastePanel) {
      fetchTasteSummary();
    }
  }, [showTastePanel]);

  const dismissRecommendation = (recKey: string) => {
    setDismissedRecKeys((prev) => {
      if (prev.includes(recKey)) return prev;
      const next = [...prev, recKey];
      try {
        localStorage.setItem('miamusica_dismissed_recs_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const restoreRecommendation = (recKey: string) => {
    setDismissedRecKeys((prev) => {
      const next = prev.filter((k) => k !== recKey);
      try {
        localStorage.setItem('miamusica_dismissed_recs_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setLikedRecKeys((prev) => prev.filter((k) => k !== recKey));
  };

  const triggerUndoToast = (state: UndoState) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(state);
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 5500);
  };

  const handleFeedbackAction = async (
    rec: RecommendationItem,
    recKey: string,
    action: 'like' | 'dislike' | 'dismiss'
  ) => {
    if (action === 'like') {
      setLikedRecKeys((prev) => (prev.includes(recKey) ? prev : [...prev, recKey]));
    }
    dismissRecommendation(recKey);
    triggerUndoToast({ recKey, rec, action, feedbackId: null });

    let savedId: number | null = null;
    if (action === 'like' && onLikeRec) {
      savedId = (await onLikeRec(rec)) ?? null;
    } else if (action === 'dislike' && onDislikeRec) {
      savedId = (await onDislikeRec(rec)) ?? null;
    } else if (action === 'dismiss' && onDismissRec) {
      savedId = (await onDismissRec(rec)) ?? null;
    }

    if (savedId !== null) {
      setUndoToast((cur) => (cur && cur.recKey === recKey ? { ...cur, feedbackId: savedId } : cur));
    }
    if (showTastePanel) {
      fetchTasteSummary();
    }
  };

  const handleUndo = async () => {
    if (!undoToast) return;
    const current = undoToast;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(null);
    restoreRecommendation(current.recKey);
    if (current.feedbackId !== null && onUndoRecFeedback) {
      await onUndoRecFeedback(current.feedbackId, current.rec, current.action);
    }
    if (showTastePanel) {
      fetchTasteSummary();
    }
  };

  const handleRemoveArtistFeedback = async (artistName: string) => {
    try {
      await axios.delete(`/api/recommendations/feedback/artist/${encodeURIComponent(artistName)}`, {
        withCredentials: true,
      });
      await fetchTasteSummary();
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleDeleteRecentFeedback = async (item: RecentFeedbackItem) => {
    try {
      const qs =
        item.action === 'dislike'
          ? '?undo_track_dislike=true'
          : item.action === 'like'
            ? '?undo_track_like=true'
            : '';
      await axios.delete(`/api/recommendations/feedback/${item.id}${qs}`, { withCredentials: true });
      const recKey = `${item.source || 'library'}::${item.artist}::${item.title}`;
      restoreRecommendation(recKey);
      await fetchTasteSummary();
      onRefresh();
    } catch {
      // ignore
    }
  };

  const toggleHideRecsSection = () => {
    setHideRecsSection((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('miamusica_hide_recs_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const resetDismissedRecommendations = () => {
    setDismissedRecKeys([]);
    setLikedRecKeys([]);
    try {
      localStorage.removeItem('miamusica_dismissed_recs_v1');
    } catch {
      // ignore
    }
    onResetDismissed?.();
    if (showTastePanel) {
      setTimeout(fetchTasteSummary, 350);
    }
  };

  const visibleRecs = recommendations.filter(
    (rec) => !dismissedRecKeys.includes(`${rec.source || 'library'}::${rec.artist}::${rec.title}`)
  );

  const handlePlayRec = (rec: RecommendationItem) => {
    if (rec.source === 'library' && rec.track_id) {
      onPlayLibraryTrack(rec.track_id);
    } else {
      onPlayInApp(rec);
    }
  };

  return (
    <div className="space-y-3 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-black uppercase tracking-widest text-pink-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Empfehlungen ({visibleRecs.length})</span>
          </h2>

          {/* Mode Switcher: Eigene Sammlung vs. Ausserhalb entdecken */}
          <div className="inline-flex rounded-xl bg-slate-900/90 border border-slate-700/80 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onModeChange('library')}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                mode === 'library'
                  ? 'bg-gradient-to-r from-pink-600/80 to-purple-600/80 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Home className="w-3 h-3" />
              <span>Aus eurer Sammlung</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange('external')}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                mode === 'external'
                  ? 'bg-gradient-to-r from-cyan-600/80 to-blue-600/80 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-3 h-3" />
              <span>Neue Songs entdecken</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => setShowTastePanel((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 transition ${
              showTastePanel
                ? 'bg-purple-600/30 border-purple-400 text-purple-100'
                : 'bg-slate-900/80 border-slate-700 text-slate-300 hover:text-white hover:border-purple-400/60'
            }`}
            title="Geboostete & ausgeblendete Künstler verwalten"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Geschmack</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-cyan-500/40 text-cyan-300 hover:text-white hover:border-cyan-400 font-bold flex items-center gap-1 transition disabled:opacity-50"
            title="Empfehlungen neu mischen"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Neu mischen</span>
          </button>
          {dismissedRecKeys.length > 0 && (
            <button
              type="button"
              onClick={resetDismissedRecommendations}
              className="text-cyan-400 hover:text-cyan-300 font-bold transition"
            >
              Zurücksetzen ({dismissedRecKeys.length})
            </button>
          )}
          <button
            type="button"
            onClick={toggleHideRecsSection}
            className="px-2 py-1 rounded-lg bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white font-bold transition"
          >
            {hideRecsSection ? 'Einblenden' : 'Ausblenden'}
          </button>
        </div>
      </div>

      {/* 5-Second Undo Toast */}
      {undoToast && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-slate-900/95 border border-cyan-500/50 text-[11px] text-slate-200 shadow-lg">
          <span className="truncate">
            {undoToast.action === 'like' && `👍 Geschmacks-Like für «${undoToast.rec.title}» gespeichert (Favoriten ❤️ bleiben unverändert)`}
            {undoToast.action === 'dislike' && `👎 «${undoToast.rec.title}» ausgeblendet (Künstler wird erst ab 2 Dislikes stummgeschaltet)`}
            {undoToast.action === 'dismiss' && `✕ «${undoToast.rec.title}» ausgeblendet`}
          </span>
          <button
            type="button"
            onClick={handleUndo}
            className="px-2.5 py-1 rounded-lg bg-cyan-600/30 hover:bg-cyan-500/50 border border-cyan-400/50 text-cyan-100 font-bold flex items-center gap-1 flex-shrink-0 transition"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Rückgängig</span>
          </button>
        </div>
      )}

      {/* Taste Control Panel (Geschmacks-Steuerpult) */}
      {showTastePanel && (
        <div className="scratchy-glass-card rounded-xl p-3.5 space-y-3 border border-purple-500/40 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-black text-purple-200 uppercase tracking-wider">
                Mein Geschmacks-Steuerpult
              </p>
              <p className="text-[10px] text-slate-400">
                90-Tage-Gewichtung · 👍 stärkt Geschmack (ohne ❤️ Favoriten zu füllen) · Künstler erst ab ≥2 👎 stumm
              </p>
            </div>
            <button
              type="button"
              onClick={resetDismissedRecommendations}
              className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-[10px] transition flex-shrink-0"
            >
              Alles zurücksetzen
            </button>
          </div>

          {tasteLoading ? (
            <div className="flex items-center gap-2 text-slate-400 py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-300" />
              <span>Lade Geschmacksprofil…</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Boosted Artists */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-emerald-300 uppercase">
                  👍 Geboostete Künstler ({tasteSummary?.boosted_artists.length || 0})
                </p>
                {tasteSummary && tasteSummary.boosted_artists.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tasteSummary.boosted_artists.map((a) => (
                      <span
                        key={a.norm_artist}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-[10px]"
                      >
                        <span>{a.artist}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveArtistFeedback(a.artist)}
                          className="hover:text-white"
                          title="Boost entfernen"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500">Noch keine Künstler geboostet.</p>
                )}
              </div>

              {/* Muted Artists */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold text-rose-300 uppercase">
                  👎 Stummgeschaltete Künstler ({tasteSummary?.muted_artists.length || 0})
                </p>
                {tasteSummary && tasteSummary.muted_artists.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tasteSummary.muted_artists.map((a) => (
                      <span
                        key={a.norm_artist}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[10px]"
                      >
                        <span>{a.artist}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveArtistFeedback(a.artist)}
                          className="hover:text-white"
                          title="Stummschaltung aufheben"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-500">Keine Künstler stummgeschaltet.</p>
                )}
              </div>
            </div>
          )}

          {/* Recent Rated Items */}
          {!tasteLoading && tasteSummary && tasteSummary.recent_items.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-1">
              <p className="text-[10px] font-bold text-slate-300 uppercase">
                Letzte Bewertungen ({tasteSummary.recent_items.length})
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {tasteSummary.recent_items.slice(0, 10).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-950/70 border border-slate-800/80 text-[10px]"
                  >
                    <span className="truncate text-slate-200">
                      {item.action === 'like' ? '👍' : item.action === 'dislike' ? '👎' : '✕'}{' '}
                      <span className="text-cyan-300 font-bold">{item.title || 'Unbekannt'}</span>
                      {item.artist ? <span className="text-slate-400"> · {item.artist}</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecentFeedback(item)}
                      className="text-slate-400 hover:text-rose-300 flex-shrink-0"
                      title="Bewertung entfernen"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {!hideRecsSection && loading && (
        <div className="scratchy-glass-card rounded-xl p-8 flex items-center justify-center gap-2 text-xs text-cyan-300">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>
            {mode === 'external'
              ? 'Suche neue Songs passend zu deinen Lieblings-Künstlern…'
              : 'Stelle passende Schätze aus eurer Sammlung zusammen…'}
          </span>
        </div>
      )}

      {!hideRecsSection && !loading && visibleRecs.length === 0 && (
        <div className="scratchy-glass-card rounded-xl p-6 text-center text-xs text-slate-400">
          {mode === 'external'
            ? 'Aktuell keine neuen externen Vorschläge gefunden — probier „Neu mischen“ oder wechsle zu „Aus eurer Sammlung“.'
            : 'Noch keine Empfehlungen in eurer Sammlung verfügbar. Markiere ein paar Lieblingssongs mit ❤️ oder lade Titel hoch!'}
        </div>
      )}

      {!hideRecsSection && !loading && visibleRecs.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {visibleRecs.map((rec) => {
            const recKey = `${rec.source || 'library'}::${rec.artist}::${rec.title}`;
            const isSwiping = swipeRec?.key === recKey && swipeRec.locked;
            const dx = isSwiping ? swipeRec!.dx : 0;
            const isLocal = rec.source === 'library' && Boolean(rec.track_id);
            const isFav = Boolean(isLocal && rec.track_id && favoritesSet?.has(rec.track_id));

            return (
              <div
                key={recKey}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (!t) return;
                  setSwipeRec({ key: recKey, startX: t.clientX, startY: t.clientY, dx: 0, locked: false });
                }}
                onTouchMove={(e) => {
                  if (!swipeRec || swipeRec.key !== recKey) return;
                  const t = e.touches[0];
                  if (!t) return;
                  const deltaX = t.clientX - swipeRec.startX;
                  const deltaY = t.clientY - swipeRec.startY;
                  if (!swipeRec.locked) {
                    if (Math.abs(deltaX) > 12 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
                      setSwipeRec({ ...swipeRec, dx: deltaX, locked: true });
                    }
                  } else {
                    setSwipeRec({ ...swipeRec, dx: deltaX });
                  }
                }}
                onTouchEnd={() => {
                  if (swipeRec && swipeRec.key === recKey) {
                    if (swipeRec.locked && Math.abs(swipeRec.dx) > 75) {
                      handleFeedbackAction(rec, recKey, 'dismiss');
                    }
                    setSwipeRec(null);
                  }
                }}
                onTouchCancel={() => setSwipeRec(null)}
                style={{
                  transform: dx ? `translateX(${dx}px) rotate(${dx * 0.03}deg)` : undefined,
                  opacity: dx ? Math.max(0.25, 1 - Math.abs(dx) / 160) : 1,
                  transition: isSwiping ? 'none' : 'transform 0.2s ease, opacity 0.2s ease',
                }}
                className="relative scratchy-glass-card rounded-xl p-2.5 space-y-2 flex flex-col justify-between hover:border-pink-500 transition group"
              >
                <button
                  type="button"
                  onClick={() => handleFeedbackAction(rec, recKey, 'dismiss')}
                  className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-black/75 hover:bg-rose-600 text-slate-200 hover:text-white flex items-center justify-center transition shadow"
                  title="Empfehlung wegwischen / ausblenden"
                  aria-label="Empfehlung ausblenden"
                >
                  <X className="w-3.5 h-3.5" />
                </button>

                {isLocal && rec.track_id && onToggleFavoriteTrack && (
                  <button
                    type="button"
                    onClick={() => onToggleFavoriteTrack(rec.track_id!)}
                    className={`absolute top-1.5 left-1.5 z-10 w-6 h-6 rounded-full bg-black/75 flex items-center justify-center transition shadow ${
                      isFav ? 'text-pink-400 hover:text-pink-300' : 'text-slate-300 hover:text-pink-400'
                    }`}
                    title={isFav ? 'Aus Favoriten (❤️) entfernen' : 'Bewusst als Favorit (❤️) speichern'}
                    aria-label="Als Favorit speichern"
                  >
                    <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                )}

                <div className="space-y-1.5">
                  <div className="aspect-square rounded-lg overflow-hidden bg-gradient-to-br from-purple-950 via-slate-900 to-cyan-950 relative group/cover flex items-center justify-center">
                    {rec.cover_url ? (
                      <img
                        src={rec.cover_url}
                        alt={rec.title}
                        className="w-full h-full object-cover group-hover/cover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <Music className="w-10 h-10 text-pink-400/50" />
                    )}
                    <button
                      type="button"
                      onClick={() => handlePlayRec(rec)}
                      className="absolute inset-0 bg-black/50 hover:bg-black/30 flex flex-col items-center justify-center opacity-0 group-hover/cover:opacity-100 transition-opacity text-white gap-1"
                      title={isLocal ? 'Direkt im Hi-Fi-Player abspielen' : 'Auf YouTube suchen'}
                    >
                      <div className="p-3 bg-pink-600/90 rounded-full shadow-lg border border-pink-400/50 group-hover/cover:scale-110 transition-transform">
                        {isLocal ? (
                          <Play className="w-5 h-5 fill-current text-white ml-0.5" />
                        ) : (
                          <ExternalLink className="w-5 h-5 text-white" />
                        )}
                      </div>
                      <span className="text-[10px] font-bold bg-black/80 px-2 py-0.5 rounded-full border border-pink-500/40 text-cyan-300">
                        {isLocal ? 'Direkt abspielen' : 'Auf YouTube'}
                      </span>
                    </button>
                  </div>
                  <div>
                    {rec.reason && (
                      <p className="text-[9px] font-bold text-amber-300/95 truncate mb-0.5" title={rec.reason}>
                        {rec.reason}
                      </p>
                    )}
                    <h3 className="font-bold text-cyan-300 text-xs truncate" title={rec.title}>
                      {rec.title}
                    </h3>
                    <p className="text-[10px] text-pink-400 truncate" title={rec.artist}>
                      {rec.artist}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 pt-1">
                  <button
                    type="button"
                    onClick={() => handlePlayRec(rec)}
                    className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition ${
                      isLocal
                        ? 'bg-gradient-to-r from-pink-600/80 to-purple-600/80 hover:from-pink-500 hover:to-purple-500 text-white'
                        : 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40'
                    }`}
                    title={isLocal ? 'Direkt im Hi-Fi-Player abspielen' : 'Auf YouTube suchen'}
                  >
                    {isLocal ? <Play className="w-3 h-3 fill-current" /> : <ExternalLink className="w-3 h-3" />}
                    <span>{isLocal ? 'Abspielen' : 'YouTube'}</span>
                  </button>

                  {onLikeRec && (
                    <button
                      type="button"
                      onClick={() => handleFeedbackAction(rec, recKey, 'like')}
                      className={`p-1.5 rounded-lg border transition ${
                        likedRecKeys.includes(recKey)
                          ? 'bg-emerald-500/25 border-emerald-400/70 text-emerald-200'
                          : 'bg-slate-900/80 border-slate-700 text-slate-300 hover:text-emerald-300 hover:border-emerald-400/50'
                      }`}
                      title="Mehr davon (Geschmacksprofil stärken, ohne ❤️ Favorit)"
                      aria-label="Mehr davon"
                    >
                      <ThumbsUp className={`w-3 h-3 ${likedRecKeys.includes(recKey) ? 'fill-current' : ''}`} />
                    </button>
                  )}

                  {onDislikeRec && (
                    <button
                      type="button"
                      onClick={() => handleFeedbackAction(rec, recKey, 'dislike')}
                      className="p-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-rose-300 hover:border-rose-400/50 transition"
                      title="Weniger davon (Song ausblenden; Künstler erst ab 2 Dislikes stumm)"
                      aria-label="Weniger davon"
                    >
                      <ThumbsDown className="w-3 h-3" />
                    </button>
                  )}

                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
