'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import axios from 'axios';
import { Flame, Loader2, Music, Plus, Search, Share2, ThumbsUp } from 'lucide-react';

interface QueueItem {
  id: number;
  track_id: number;
  title: string;
  artist: string;
  album: string;
  added_by: string;
  votes: number;
}

interface CatalogTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
}

function GuestPartyContent() {
  const params = useSearchParams();
  const token = params.get('token') || '';

  const [label, setLabel] = useState('Familien-Party');
  const [guestName, setGuestName] = useState('');
  const [query, setQuery] = useState('');
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const loadParty = async (searchQ: string) => {
    if (!token) {
      setError('Kein gültiger Party-Code im Link.');
      setLoading(false);
      return;
    }
    try {
      const res = await axios.get(`/api/extras/guest-party/${encodeURIComponent(token)}`, {
        params: { q: searchQ.trim() || undefined },
      });
      setLabel(res.data.label || 'Familien-Party');
      setQueue(res.data.queue || []);
      setCatalog(res.data.catalog || []);
      setError(null);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Party-Pass ungültig oder abgelaufen.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem('miamusica_guest_name');
      if (saved) setGuestName(saved);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => loadParty(query), query ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, query]);

  const handleRequest = async (tr: CatalogTrack) => {
    const cleanName = guestName.trim() || 'Gast';
    try {
      localStorage.setItem('miamusica_guest_name', cleanName);
    } catch {
      // ignore
    }
    try {
      const res = await axios.post(`/api/extras/guest-party/${encodeURIComponent(token)}/request`, {
        track_id: tr.id,
        guest_name: cleanName,
      });
      setFeedback(
        res.data.status === 'upvoted'
          ? `👍 Stimme für „${tr.title}“ gezählt!`
          : `🎉 „${tr.title}“ zur Party-Queue hinzugefügt!`
      );
      loadParty(query);
    } catch {
      setFeedback('Wunsch konnte nicht gesendet werden.');
    }
  };

  const handleVote = async (itemId: number) => {
    try {
      await axios.post(`/api/extras/guest-party/${encodeURIComponent(token)}/vote/${itemId}`);
      loadParty(query);
    } catch {
      // ignore
    }
  };

  const handleRecommendApp = async () => {
    const appUrl = 'https://miamusica.io/festtage';
    const text = 'Schau dir mal MiaMusica an — deine eigene CD-, Vinyl- & MP3-Sammlung als 50s-Jukebox ohne Abo:';
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: 'MiaMusica — Deine eigene Musik', text, url: appUrl });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${appUrl}`)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="w-full max-w-lg mx-auto bg-[#0e071b] text-slate-100 border border-pink-500/40 rounded-3xl p-5 space-y-5 shadow-2xl font-mono">
      <div className="text-center space-y-1">
        <span className="text-[10px] uppercase tracking-widest text-cyan-400 font-bold">
          🎉 MiaMusica · Gast-Party-Modus
        </span>
        <h1 className="text-xl font-black text-white">{label}</h1>
        <p className="text-xs text-slate-400">
          Kein Login nötig — wünsch dir Songs oder vote deine Favoriten nach oben!
        </p>
      </div>

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs text-center">
          {error}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Dein Vorname (z. B. Marco)"
              className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-pink-400"
            />
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Song oder Künstler suchen..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {feedback && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs text-center font-bold">
              {feedback}
            </div>
          )}

          {/* Active Party Queue */}
          <div className="space-y-2">
            <h2 className="text-xs font-black uppercase text-amber-300 flex items-center gap-1.5">
              <Flame className="w-4 h-4" />
              Aktuelle Party-Wunschliste ({queue.length})
            </h2>
            {queue.length === 0 ? (
              <p className="text-xs text-slate-500">Noch leer — wünsch dir unten den ersten Song!</p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {item.artist} · {item.added_by}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleVote(item.id)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-600/25 hover:bg-pink-600/45 border border-pink-400/50 text-pink-200 text-xs font-bold flex-shrink-0"
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>{item.votes}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Searchable Catalog */}
          <div className="space-y-2">
            <h2 className="text-xs font-black uppercase text-cyan-300 flex items-center gap-1.5">
              <Music className="w-4 h-4" />
              Song wünschen ({catalog.length})
            </h2>
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {catalog.map((tr) => (
                <div
                  key={tr.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900/70 border border-slate-800"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-100 truncate">{tr.title}</p>
                    <p className="text-[10px] text-slate-400 truncate">{tr.artist}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRequest(tr)}
                    className="p-2 rounded-full bg-cyan-600 hover:bg-cyan-500 text-white flex-shrink-0"
                    title="Zur Party-Queue wünschen"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Subtle Studio CTA Footer — promotes miamusica.io/festtage only, never private party tokens */}
      <div className="pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
        <a
          href="https://miamusica.io/festtage"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] text-slate-400 hover:text-cyan-300 transition"
        >
          Läuft mit <strong className="text-slate-200">MiaMusica</strong> · Deine eigene Musik ohne Abo — kostenlos testen →
        </a>
        <button
          type="button"
          onClick={handleRecommendApp}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold flex-shrink-0 transition"
          title="MiaMusica per WhatsApp oder Teilen-Menü empfehlen"
        >
          <Share2 className="w-3 h-3" />
          <span>App empfehlen</span>
        </button>
      </div>
    </div>
  );
}

export default function GuestPartyPage() {
  return (
    <Suspense fallback={<div className="text-xs text-slate-400">Lade Party-Modus...</div>}>
      <GuestPartyContent />
    </Suspense>
  );
}
