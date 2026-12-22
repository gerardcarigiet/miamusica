'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import axios from 'axios';
import { Disc3, Loader2, Pause, Play, Share2, SkipBack, SkipForward } from 'lucide-react';

interface SharedTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  stream_url: string;
  cover_url?: string | null;
}

interface ShareInfo {
  kind: string;
  title: string;
  shared_by: string;
  expires_at: string;
  tracks: SharedTrack[];
}

function SharedListenContent() {
  const params = useSearchParams();
  const token = params.get('token') || '';
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Ungültiger Hörlink.');
      setLoading(false);
      return;
    }
    axios
      .get(`/api/extras/share/${encodeURIComponent(token)}`)
      .then((res) => setInfo(res.data))
      .catch((err) => setError(err?.response?.data?.detail || 'Dieser Hörlink ist ungültig oder abgelaufen.'))
      .finally(() => setLoading(false));
  }, [token]);

  const current = info?.tracks[idx] || null;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const playIndex = (nextIdx: number) => {
    if (!info || info.tracks.length === 0) return;
    const bounded = (nextIdx + info.tracks.length) % info.tracks.length;
    setIdx(bounded);
    setTimeout(() => {
      audioRef.current?.play().then(() => setPlaying(true)).catch(() => {});
    }, 60);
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
    <div className="w-full max-w-md mx-auto bg-[#0e071b] text-slate-100 border border-cyan-500/40 rounded-3xl p-6 space-y-5 shadow-2xl font-mono">
      <div className="text-center space-y-1">
        <span className="text-[10px] uppercase tracking-widest text-cyan-400 font-bold">
          🔗 MiaMusica · Geteilter Hörlink
        </span>
        {info && (
          <p className="text-[11px] text-slate-400">
            Geteilt von <strong className="text-pink-300">{info.shared_by}</strong> · gültig bis{' '}
            {new Date(info.expires_at).toLocaleDateString('de-CH')}
          </p>
        )}
      </div>

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs text-center">
          {error}
        </div>
      ) : current && info ? (
        <>
          {/* Cover / Spinning LP */}
          <div className="w-52 h-52 mx-auto rounded-2xl overflow-hidden bg-slate-900 border-2 border-pink-500/40 shadow-xl flex items-center justify-center">
            {current.cover_url ? (
              <img src={current.cover_url} alt={current.title} className="w-full h-full object-cover" />
            ) : (
              <Disc3 className={`w-20 h-20 text-cyan-400 ${playing ? 'animate-spin' : ''}`} />
            )}
          </div>

          <div className="text-center space-y-0.5">
            <h1 className="text-lg font-black text-white truncate">{current.title}</h1>
            <p className="text-xs text-pink-400 truncate">{current.artist}</p>
            <p className="text-[10px] text-slate-500 truncate">{current.album}</p>
          </div>

          <audio
            ref={audioRef}
            src={current.stream_url}
            controls
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              if (idx + 1 < info.tracks.length) playIndex(idx + 1);
              else setPlaying(false);
            }}
            className="w-full"
          />

          <div className="flex items-center justify-center gap-4">
            {info.tracks.length > 1 && (
              <button
                type="button"
                onClick={() => playIndex(idx - 1)}
                className="p-3 rounded-full bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-400"
              >
                <SkipBack className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={togglePlay}
              className="p-4 rounded-full bg-gradient-to-r from-pink-600 to-cyan-600 text-white shadow-lg hover:opacity-95"
            >
              {playing ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current" />}
            </button>
            {info.tracks.length > 1 && (
              <button
                type="button"
                onClick={() => playIndex(idx + 1)}
                className="p-3 rounded-full bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-400"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}
          </div>

          {info.tracks.length > 1 && (
            <div className="space-y-1 max-h-48 overflow-y-auto pt-2 border-t border-slate-800">
              {info.tracks.map((tr, i) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => playIndex(i)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between ${
                    i === idx ? 'bg-cyan-500/20 text-cyan-200 font-bold' : 'text-slate-400 hover:bg-slate-900'
                  }`}
                >
                  <span className="truncate">
                    {i + 1}. {tr.title} — {tr.artist}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : null}

      {/* Subtle Studio CTA Footer — promotes miamusica.io/festtage only, never private share tokens */}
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

export default function SharePage() {
  return (
    <Suspense fallback={<div className="text-xs text-slate-400">Lade Hörlink...</div>}>
      <SharedListenContent />
    </Suspense>
  );
}
