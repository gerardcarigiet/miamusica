'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Check, Globe2, Loader2, Play, Plus, Radio, Search } from 'lucide-react';
import { Track } from '@/types';

export interface DiscoveredStation {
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
}

interface RadioDiscoverSectionProps {
  savedStreamUrls: string[];
  onPlayPreview: (track: Track) => void;
  onStationSaved: () => void;
}

const COUNTRIES = [
  { code: 'CH', label: '🇨🇭 Schweiz' },
  { code: 'DE', label: '🇩🇪 DE' },
  { code: 'AT', label: '🇦🇹 AT' },
  { code: 'IT', label: '🇮🇹 IT' },
  { code: 'FR', label: '🇫🇷 FR' },
  { code: 'GB', label: '🇬🇧 UK' },
  { code: 'US', label: '🇺🇸 USA' },
  { code: 'ALL', label: '🌍 Alle' },
];

const GENRE_TAGS = [
  { tag: '', label: 'Alle' },
  { tag: 'pop', label: 'Pop' },
  { tag: 'rock', label: 'Rock' },
  { tag: '80s', label: '80s' },
  { tag: '90s', label: '90s' },
  { tag: 'jazz', label: 'Jazz' },
  { tag: 'chill', label: 'Chill' },
  { tag: 'classical', label: 'Klassik' },
  { tag: 'electronic', label: 'Electro' },
  { tag: 'kids', label: 'Kinder' },
  { tag: 'news', label: 'News' },
];

export default function RadioDiscoverSection({
  savedStreamUrls,
  onPlayPreview,
  onStationSaved,
}: RadioDiscoverSectionProps) {
  const [country, setCountry] = useState('CH');
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [stations, setStations] = useState<DiscoveredStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingUuid, setSavingUuid] = useState<string | null>(null);
  const [justSavedUrls, setJustSavedUrls] = useState<string[]>([]);

  const fetchStations = async (c: string, t: string, q: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/radios/discover', {
        params: {
          country: c,
          tag: t || undefined,
          q: q.trim() || undefined,
          limit: 24,
        },
        withCredentials: true,
      });
      setStations(res.data?.stations || []);
    } catch {
      setError('Radio-Verzeichnis konnte gerade nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchStations(country, tag, query);
    }, query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [country, tag, query]);

  const handleSave = async (st: DiscoveredStation) => {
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

  const handlePreview = (st: DiscoveredStation) => {
    const hashId = 995000 + Math.abs(st.uuid.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % 4000);
    onPlayPreview({
      id: hashId,
      title: st.name,
      artist: `Live Stream • ${st.genre || 'Web Radio'}`,
      album: st.country || 'Web Radio',
      duration: 0,
      file_path: st.stream_url,
      cover_path: st.logo_url || undefined,
      file_format: 'mp3',
      created_at: new Date().toISOString(),
    });
  };

  return (
    <div className="scratchy-glass-card rounded-2xl p-4 space-y-3.5 font-mono border-cyan-500/30">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="text-sm font-black uppercase tracking-wide text-cyan-200">
              🌍 Radio-Entdecker (40&apos;000+ Sender weltweit)
            </h2>
            <p className="text-[10px] text-slate-400">
              Nach Land, Genre oder Name filtern — direkt probehören oder mit 1 Klick zu euren Sendern speichern.
            </p>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-56">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sender suchen (z. B. SRF, Lofi)..."
            className="w-full bg-slate-950/85 border border-slate-700/80 focus:border-cyan-400 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Country Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {COUNTRIES.map((c) => (
          <button
            key={c.code}
            type="button"
            onClick={() => setCountry(c.code)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition border ${
              country === c.code
                ? 'bg-cyan-500/25 border-cyan-400/70 text-cyan-200'
                : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Genre Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {GENRE_TAGS.map((g) => (
          <button
            key={g.tag || 'all'}
            type="button"
            onClick={() => setTag(g.tag)}
            className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition border ${
              tag === g.tag
                ? 'bg-pink-500/25 border-pink-400/70 text-pink-200'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-cyan-300">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Suche funktionierende HTTPS-Streams...</span>
        </div>
      ) : error ? (
        <p className="text-xs text-rose-400 py-4 text-center">{error}</p>
      ) : stations.length === 0 ? (
        <p className="text-xs text-slate-400 py-6 text-center">
          Keine Sender für diese Filter-Kombination gefunden. Probiere «🌍 Alle» oder ein anderes Genre.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {stations.map((st) => {
            const isSaved =
              savedStreamUrls.includes(st.stream_url) || justSavedUrls.includes(st.stream_url);
            const isSaving = savingUuid === st.uuid;

            return (
              <div
                key={st.uuid}
                className="p-2.5 rounded-xl bg-slate-950/75 border border-slate-800/90 hover:border-cyan-400/50 transition flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {st.logo_url ? (
                    <img
                      src={st.logo_url}
                      alt={st.name}
                      loading="lazy"
                      className="w-9 h-9 rounded-lg object-cover bg-slate-900 border border-slate-700 flex-shrink-0"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 flex-shrink-0">
                      <Radio className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-100 truncate" title={st.name}>
                      {st.name}
                    </p>
                    <p className="text-[10px] text-pink-300 truncate">{st.genre}</p>
                    <p className="text-[9px] text-slate-500 truncate">
                      {st.countrycode || 'INT'}
                      {st.bitrate ? ` · ${st.bitrate}k` : ''}
                      {st.codec ? ` ${st.codec}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePreview(st)}
                    className="p-2 rounded-full bg-pink-600 hover:bg-pink-500 text-white transition"
                    title="Direkt probehören"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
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
                    title={isSaved ? 'Bereits in euren Sendern' : 'Zu unseren Familien-Sendern speichern'}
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
            );
          })}
        </div>
      )}
    </div>
  );
}
