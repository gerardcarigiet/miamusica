'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import axios from 'axios';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import { Mic, X, Loader2, Music, Sparkles, Flame, RefreshCw } from 'lucide-react';

interface LyricsModalProps {
  track: Track;
  onClose: () => void;
}

interface ParsedLine {
  time: number;
  text: string;
}

function parseLRC(lrcText: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  const timestampRegex = /\[(\d{1,2}):(\d{2}(?:\.\d+)?)\]/g;

  lrcText.split('\n').forEach((rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed || /^\[(ar|ti|al|by|offset|length):/i.test(trimmed)) return;

    const timestamps: number[] = [];
    let match;

    timestampRegex.lastIndex = 0;
    while ((match = timestampRegex.exec(trimmed)) !== null) {
      const minutes = parseFloat(match[1]);
      const seconds = parseFloat(match[2]);
      timestamps.push(minutes * 60 + seconds);
    }

    const text = trimmed.replace(/\[\d{1,2}:\d{2}(?:\.\d+)?\]/g, '').trim();
    if (text && timestamps.length > 0) {
      timestamps.forEach((time) => {
        lines.push({ time, text });
      });
    }
  });

  return lines.sort((a, b) => a.time - b.time);
}

export default function LyricsModal({ track, onClose }: LyricsModalProps) {
  useEscapeClose(Boolean(track), onClose);
  const [lyricsText, setLyricsText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncedLines, setSyncedLines] = useState<ParsedLine[]>([]);
  const { currentTime, requestSeek } = usePlayerStore();
  const activeLineRef = useRef<HTMLParagraphElement | null>(null);

  const fetchLyrics = (force = false) => {
    setLoading(true);
    axios
      .get(`/api/tracks/${track.id}/lyrics${force ? '?force=true' : ''}`, { withCredentials: true })
      .then((res) => {
        const text = res.data.lyrics;
        setLyricsText(text);

        if (text && text.includes('[')) {
          const parsed = parseLRC(text);
          setSyncedLines(parsed);
        } else {
          setSyncedLines([]);
        }
      })
      .catch((err) => {
        console.error('Error fetching lyrics:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchLyrics(false);
  }, [track]);

  // Determine current active line index for karaoke synced highlighting
  let activeIndex = -1;
  if (syncedLines.length > 0) {
    for (let i = 0; i < syncedLines.length; i++) {
      if (currentTime >= syncedLines[i].time) {
        activeIndex = i;
      } else {
        break;
      }
    }
  }

  // Smooth auto-scroll active karaoke line into center of modal view
  useEffect(() => {
    if (activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIndex]);

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-[100] p-4 animate-in fade-in duration-200 font-mono">
      <div className="bg-[#0e071b] border border-pink-500/40 rounded-3xl w-full max-w-xl max-h-[85vh] flex flex-col shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden relative">
        {/* Header */}
        <div className="p-4 border-b border-pink-500/30 flex items-center justify-between bg-gradient-to-r from-[#0e071b] via-[#1a0a2e] to-[#0e071b]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-pink-600 to-purple-600 flex items-center justify-center text-white shadow-[0_0_12px_#ff007f]">
              <Mic className="w-5 h-5 animate-pulse text-cyan-300" />
            </div>
            <div className="truncate max-w-[320px]">
              <div className="flex items-center gap-2">
                <h3 className="font-mono font-bold text-cyan-300 text-xs tracking-wide truncate">
                  {track.title}
                </h3>
                {syncedLines.length > 0 ? (
                  <span className="text-[9px] font-mono bg-pink-500/20 text-pink-300 border border-pink-500/40 px-1.5 py-0.5 rounded uppercase font-bold flex items-center gap-1 animate-pulse">
                    <Flame className="w-3 h-3 text-pink-400" />
                    Karaoke Live
                  </span>
                ) : (
                  <span className="text-[9px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/40 px-1.5 py-0.5 rounded uppercase font-bold">
                    Text
                  </span>
                )}
              </div>
              <p className="text-[10px] font-mono text-slate-400 truncate">
                {track.artist} • {track.album}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => fetchLyrics(true)}
              disabled={loading}
              className="p-1.5 text-slate-400 hover:text-cyan-300 transition rounded-xl hover:bg-slate-900 disabled:opacity-50"
              title="Songtext über LRCLIB neu laden"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-pink-400 transition rounded-xl hover:bg-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-center scrollbar-thin scrollbar-thumb-pink-500/30">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-cyan-400 font-mono text-xs">
              <Loader2 className="w-8 h-8 animate-spin text-pink-500" />
              <span className="font-bold tracking-wider">Lade Synchronisierte Lyrics...</span>
            </div>
          ) : !lyricsText ? (
            <div className="py-16 text-slate-500 font-mono text-xs space-y-2">
              <Music className="w-10 h-10 mx-auto text-slate-600 mb-2" />
              <p className="text-slate-300 font-bold text-sm">Kein Songtext gefunden</p>
              <p className="text-[11px] text-slate-500">
                Für diesen Song sind derzeit noch keine Songtexte verfügbar.
              </p>
            </div>
          ) : syncedLines.length > 0 ? (
            <div className="space-y-4 py-8">
              {syncedLines.map((line, idx) => {
                const isActive = idx === activeIndex;
                const isPast = idx < activeIndex;

                return (
                  <p
                    key={idx}
                    ref={isActive ? activeLineRef : null}
                    onClick={() => requestSeek(line.time)}
                    title="Klicken, um zu dieser Zeile zu springen"
                    className={`font-mono text-sm sm:text-base leading-relaxed transition-all duration-300 cursor-pointer px-3 py-1 rounded-xl ${
                      isActive
                        ? 'text-cyan-300 font-extrabold text-base sm:text-lg scale-105 bg-pink-500/10 border border-pink-500/30 drop-shadow-[0_0_15px_#ff007f] shadow-[0_0_20px_rgba(255,0,127,0.3)] animate-pulse'
                        : isPast
                        ? 'text-slate-500/50 scale-95 hover:text-slate-300'
                        : 'text-slate-400/80 hover:text-slate-200 hover:bg-slate-900/50'
                    }`}
                  >
                    {isActive && <span className="mr-2 text-pink-400">🎤</span>}
                    {line.text}
                  </p>
                );
              })}
            </div>
          ) : (
            <pre className="font-mono text-xs sm:text-sm text-slate-300 whitespace-pre-wrap leading-relaxed py-4 text-left px-2">
              {lyricsText.replace(/\[\d{1,2}:\d{2}(?:\.\d+)?\]/g, '').trim()}
            </pre>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-purple-500/30 bg-[#0a0512] text-center text-[10px] font-mono text-slate-400 flex items-center justify-between px-4">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-pink-400" />
            <span className="font-bold text-cyan-300">LRCLIB Synced Karaoke Engine</span>
          </div>
          {syncedLines.length > 0 && (
            <span className="text-[9px] text-pink-400 font-bold bg-pink-500/10 px-2 py-0.5 rounded-full border border-pink-500/30">
              {syncedLines.length} Zeilen synchronisiert
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
