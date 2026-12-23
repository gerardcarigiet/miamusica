'use client';

import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import {
  Check,
  Globe2,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { Track } from '@/types';

export interface RecommendedRadioStation {
  uuid: string;
  name: string;
  stream_url: string;
  genre: string;
  logo_url?: string | null;
  country?: string;
  countrycode?: string;
  bitrate?: number;
  codec?: string;
  votes?: number;
  matched_tags?: string[];
  reason: string;
  score?: number;
}

export interface RadioTastePill {
  tag: string;
  label: string;
  kind: 'genre' | 'decade' | 'mood';
  weight: number;
}

export interface SavedRadioMatch {
  score: number;
  reason: string;
  matched_tags?: string[];
  matched_artists?: string[];
}

interface RadioRecommendedSectionProps {
  savedStreamUrls: string[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayPreview: (track: Track) => void;
  onTogglePlay: () => void;
  onStationSaved: () => void;
  onSavedMatchesLoaded?: (matches: Record<number, SavedRadioMatch>) => void;
}

const COUNTRY_FLAGS: Record<string, string> = {
  CH: '🇨🇭',
  DE: '🇩🇪',
  AT: '🇦🇹',
  IT: '🇮🇹',
  FR: '🇫🇷',
  GB: '🇬🇧',
  UK: '🇬🇧',
  US: '🇺🇸',
  NL: '🇳🇱',
  SE: '🇸🇪',
  ES: '🇪🇸',
  CA: '🇨🇦',
  AU: '🇦🇺',
  JP: '🇯🇵',
};

function pillIcon(kind: RadioTastePill['kind'], tag: string): string {
  if (kind === 'decade') return '📼';
  if (kind === 'mood') return '🌙';
  if (tag.includes('rock') || tag === 'metal' || tag === 'punk') return '🎸';
  if (tag === 'jazz' || tag === 'blues' || tag === 'soul' || tag === 'funk') return '🎷';
  if (tag === 'classical') return '🎻';
  if (tag === 'electronic' || tag === 'house' || tag === 'techno' || tag === 'synthwave') return '🎛️';
  if (tag === 'hiphop' || tag === 'rnb') return '🎤';
  if (tag === 'swiss') return '🇨🇭';
  return '🎵';
}

function stationPreviewId(uuid: string): number {
  return 991000 + Math.abs(uuid.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % 3900);
}

export default function RadioRecommendedSection({
  savedStreamUrls,
  currentTrack,
  isPlaying,
  onPlayPreview,
  onTogglePlay,
  onStationSaved,
  onSavedMatchesLoaded,
}: RadioRecommendedSectionProps) {
  const [scope, setScope] = useState<'dach' | 'world'>('dach');
  const [focusTag, setFocusTag] = useState<string>('');
  const [refreshSeed, setRefreshSeed] = useState<string>('');
  const [stations, setStations] = useState<RecommendedRadioStation[]>([]);
  const [tastePills, setTastePills] = useState<RadioTastePill[]>([]);
  const [personalized, setPersonalized] = useState<boolean>(false);
  const [basedOn, setBasedOn] = useState<string>('starter');
  const [offlineFallback, setOfflineFallback] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingUuid, setSavingUuid] = useState<string | null>(null);
  const [justSavedUrls, setJustSavedUrls] = useState<string[]>([]);
  const [dismissingUuid, setDismissingUuid] = useState<string | null>(null);

  const fetchRecommended = useCallback(
    async (nextScope: 'dach' | 'world', nextTag: string, nextSeed: string) => {
      setLoading(true);
      try {
        const res = await axios.get('/api/radios/recommended', {
          params: {
            scope: nextScope,
            tag: nextTag || undefined,
            refresh_token: nextSeed || undefined,
            limit: 6,
          },
          withCredentials: true,
        });
        const data = res.data || {};
        setStations(Array.isArray(data.stations) ? data.stations : []);
        setTastePills(Array.isArray(data.taste_pills) ? data.taste_pills : []);
        setPersonalized(Boolean(data.personalized));
        setBasedOn(String(data.based_on || 'starter'));
        setOfflineFallback(Boolean(data.offline_fallback));
        if (onSavedMatchesLoaded && data.saved_matches && typeof data.saved_matches === 'object') {
          onSavedMatchesLoaded(data.saved_matches);
        }
      } catch {
        setOfflineFallback(true);
      } finally {
        setLoading(false);
      }
    },
    [onSavedMatchesLoaded]
  );

  useEffect(() => {
    fetchRecommended(scope, focusTag, refreshSeed);
  }, [scope, focusTag, refreshSeed, fetchRecommended]);

  const handleShuffle = () => {
    setRefreshSeed(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  };

  const handleSave = async (st: RecommendedRadioStation) => {
    setSavingUuid(st.uuid);
    try {
      await axios.post(
        '/api/radios',
        {
          name: st.name,
          stream_url: st.stream_url,
          genre: st.genre || 'Web Radio',
          logo_url: st.logo_url || null,
        },
        { withCredentials: true }
      );
      setJustSavedUrls((prev) => [...prev, st.stream_url]);
      onStationSaved();
    } catch {
      // ignore
    } finally {
      setSavingUuid(null);
    }
  };

  const handleDismiss = async (st: RecommendedRadioStation) => {
    setDismissingUuid(st.uuid);
    try {
      await axios.post(
        '/api/radios/recommended/dismiss',
        { stream_url: st.stream_url, name: st.name },
        { withCredentials: true }
      );
      setStations((prev) => prev.filter((item) => item.uuid !== st.uuid));
    } catch {
      // ignore
    } finally {
      setDismissingUuid(null);
    }
  };

  const handlePlayOrPause = (st: RecommendedRadioStation) => {
    const previewId = stationPreviewId(st.uuid);
    const isThisStation = currentTrack?.id === previewId || currentTrack?.file_path === st.stream_url;
    if (isThisStation && isPlaying) {
      onTogglePlay();
      return;
    }
    onPlayPreview({
      id: previewId,
      title: st.name,
      artist: `Live Radio • ${st.genre || 'Web Radio'}`,
      album: st.country || 'Empfohlener Sender',
      duration: 0,
      file_path: st.stream_url,
      cover_path: st.logo_url || undefined,
      file_format: 'mp3',
      created_at: new Date().toISOString(),
    });
  };

  const subtitle = personalized
    ? 'Abgestimmt auf deine Musik-Favoriten, Stimmungen & Lieblingsjahrzehnte.'
    : basedOn === 'family'
      ? 'Inspiriert von euren Familien-Favoriten — markiere Songs mit ♥ für deinen eigenen Radio-Mix.'
      : 'Kultige Starter-Auswahl — markiere Lieblingssongs mit ♥ für persönliche Radio-Empfehlungen.';

  return (
    <div className="scratchy-glass-card rounded-2xl p-4 space-y-3.5 font-mono border-fuchsia-500/40 bg-gradient-to-br from-fuchsia-950/30 via-slate-950/75 to-cyan-950/30">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-fuchsia-500/30 to-cyan-500/30 border border-fuchsia-400/50 flex items-center justify-center text-fuchsia-200 flex-shrink-0 shadow-inner">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-black uppercase tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-fuchsia-300 via-pink-200 to-cyan-300">
              ✨ Dein persönlicher Radio-Tuner
            </h2>
            <p className="text-[10px] text-slate-300/80">{subtitle}</p>
          </div>
        </div>

        {/* Scope Toggle & Shuffle */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div className="inline-flex rounded-xl bg-slate-950/85 border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setScope('dach')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition ${
                scope === 'dach'
                  ? 'bg-fuchsia-500/30 text-fuchsia-200 border border-fuchsia-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Schweizer & DACH-Sender bevorzugt + internationale Kult-Tipps"
            >
              🇨🇭 DACH-Mix
            </button>
            <button
              type="button"
              onClick={() => setScope('world')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition flex items-center gap-1 ${
                scope === 'world'
                  ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Weltweite Sender ohne regionale Bevorzugung"
            >
              <Globe2 className="w-3 h-3" />
              <span>Weltweit</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleShuffle}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-fuchsia-500/40 hover:border-fuchsia-400 text-fuchsia-200 text-[10px] font-bold flex items-center gap-1.5 transition disabled:opacity-50"
            title="Frische Sender-Auswahl mischen"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Neu mischen</span>
          </button>
        </div>
      </div>

      {/* Interactive Taste DNA Pills */}
      {tastePills.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider mr-1">
            Deine DNA:
          </span>
          <button
            type="button"
            onClick={() => setFocusTag('')}
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold transition border ${
              focusTag === ''
                ? 'bg-gradient-to-r from-fuchsia-500/30 to-cyan-500/30 border-fuchsia-400/70 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
            }`}
          >
            ✨ Mix
          </button>
          {tastePills.map((pill) => {
            const active = focusTag === pill.tag;
            return (
              <button
                key={pill.tag}
                type="button"
                onClick={() => setFocusTag(active ? '' : pill.tag)}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold transition border ${
                  active
                    ? 'bg-pink-500/30 border-pink-400/80 text-pink-100'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:text-white hover:border-fuchsia-500/50'
                }`}
              >
                {pillIcon(pill.kind, pill.tag)} {pill.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-7 text-xs text-fuchsia-300">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Stimme deinen persönlichen Radio-Tuner ab...</span>
        </div>
      ) : stations.length === 0 ? (
        <div className="text-xs text-slate-400 py-5 text-center space-y-1">
          <p>
            {offlineFallback
              ? 'Das weltweite Radio-Verzeichnis ist gerade nicht erreichbar — deine gespeicherten Sender oben laufen aber ganz normal weiter.'
              : 'Für diesen Filter wurden gerade keine neuen Sender gefunden. Probier «Weltweit» oder «Neu mischen».'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {stations.map((st) => {
            const isSaved =
              savedStreamUrls.includes(st.stream_url) || justSavedUrls.includes(st.stream_url);
            const isSaving = savingUuid === st.uuid;
            const isDismissing = dismissingUuid === st.uuid;
            const previewId = stationPreviewId(st.uuid);
            const isThisPlaying =
              isPlaying &&
              (currentTrack?.id === previewId || currentTrack?.file_path === st.stream_url);
            const flag = st.countrycode ? COUNTRY_FLAGS[st.countrycode] || '🌐' : '🌐';
            const isHiFi = st.codec === 'FLAC' || (st.bitrate || 0) >= 192;

            return (
              <div
                key={st.uuid}
                className={`p-3 rounded-xl bg-slate-950/80 border transition flex flex-col justify-between gap-2.5 ${
                  isThisPlaying
                    ? 'border-pink-400/80 shadow-[0_0_16px_rgba(236,72,153,0.22)]'
                    : 'border-slate-800/90 hover:border-fuchsia-400/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {st.logo_url ? (
                      <img
                        src={st.logo_url}
                        alt={st.name}
                        loading="lazy"
                        className="w-10 h-10 rounded-lg object-cover bg-slate-900 border border-slate-700 flex-shrink-0"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-fuchsia-500/15 border border-fuchsia-500/35 flex items-center justify-center text-fuchsia-300 flex-shrink-0">
                        <Radio className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-slate-100 truncate" title={st.name}>
                          {st.name}
                        </p>
                        {isThisPlaying && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-pink-500/25 border border-pink-400/60 text-[8px] font-black text-pink-200 uppercase flex-shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-pink-400 animate-pulse" />
                            Live
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-cyan-300/90 truncate">{st.genre}</p>
                      <p className="text-[9px] text-slate-400 truncate mt-0.5">
                        {flag} {st.countrycode || 'INT'}
                        {st.bitrate ? ` · ${st.bitrate}k` : ''}
                        {st.codec ? ` ${st.codec}` : ''}
                        {isHiFi ? ' · Hi-Fi' : ''}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isDismissing}
                    onClick={() => handleDismiss(st)}
                    className="p-1 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-slate-900 transition flex-shrink-0"
                    title="Nicht mein Geschmack (dauerhaft ausblenden)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Reason + Actions */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                  <span
                    className="text-[10px] text-fuchsia-200/90 bg-fuchsia-500/15 border border-fuchsia-500/30 rounded-lg px-2 py-0.5 truncate"
                    title={st.reason}
                  >
                    {st.reason}
                  </span>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePlayOrPause(st)}
                      className={`p-2 rounded-full text-white transition shadow ${
                        isThisPlaying
                          ? 'bg-cyan-500 hover:bg-cyan-400'
                          : 'bg-pink-600 hover:bg-pink-500'
                      }`}
                      title={isThisPlaying ? 'Stream stoppen' : 'Direkt reinhören'}
                    >
                      {isThisPlaying ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isSaved || isSaving}
                      onClick={() => handleSave(st)}
                      className={`p-2 rounded-full border transition ${
                        isSaved
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-slate-900 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/20'
                      }`}
                      title={isSaved ? 'Bereits in euren Sendern' : 'Zu unseren Sendern speichern'}
                    >
                      {isSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isSaved ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
