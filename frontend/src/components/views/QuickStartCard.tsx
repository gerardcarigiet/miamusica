'use client';

import React from 'react';
import { CheckCircle2, Circle, Disc3, ListMusic, Sparkles, Users, X } from 'lucide-react';

interface QuickStartCardProps {
  trackCount: number;
  playlistCount: number;
  onDismiss: () => void;
  onOpenIntro: () => void;
  onGoToImport: () => void;
  onCreatePlaylist: () => void;
  onOpenJukebox: () => void;
}

export default function QuickStartCard({
  trackCount,
  playlistCount,
  onDismiss,
  onOpenIntro,
  onGoToImport,
  onCreatePlaylist,
  onOpenJukebox,
}: QuickStartCardProps) {
  const hasTracks = trackCount > 0;
  const hasPlaylists = playlistCount > 0;

  return (
    <div className="scratchy-glass-card rounded-2xl p-4 border border-cyan-500/35 bg-gradient-to-r from-slate-950/90 via-[#120824]/90 to-slate-950/90 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-black uppercase tracking-wider text-cyan-200">
            Schnellstart für eure Familie
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenIntro}
            className="text-[11px] font-bold text-pink-300 hover:text-pink-200 underline underline-offset-2 transition"
          >
            3-Schritt-Intro
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 text-slate-500 hover:text-slate-200 transition"
            title="Checkliste ausblenden"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={onGoToImport}
          className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-cyan-400/60 text-left flex items-start gap-2.5 transition"
        >
          {hasTracks ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
          ) : (
            <Circle className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
              <Disc3 className="w-3.5 h-3.5 text-pink-400" />
              1. Musik &amp; CDs importieren
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {hasTracks ? `${trackCount} Titel bereit — weitere hinzufügen` : 'Ordner hochladen oder CD einlegen'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onCreatePlaylist}
          className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-pink-400/60 text-left flex items-start gap-2.5 transition"
        >
          {hasPlaylists ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
          ) : (
            <Circle className="w-4 h-4 text-pink-400 flex-shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
              <ListMusic className="w-3.5 h-3.5 text-cyan-400" />
              2. Erste Playlist anlegen
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {hasPlaylists ? `${playlistCount} Playlists vorhanden` : 'Für Autofahrt, Party oder Familie'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenJukebox}
          className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-amber-400/60 text-left flex items-start gap-2.5 transition"
        >
          <Users className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-100">3. Jukebox &amp; Familie einladen</p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Jukebox testen · QR-Einladungen findest du oben im Profil
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
