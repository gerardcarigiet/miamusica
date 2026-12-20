'use client';

import React from 'react';
import { Loader2, Pause, Play, Sparkles } from 'lucide-react';
import { Track } from '@/types';

export interface ArtistGroup {
  artist: string;
  tracks: Track[];
}

interface ArtistsViewProps {
  artistList: ArtistGroup[];
  artistPhotos: Record<string, string>;
  artistPhotoProgress: string | null;
  fetchingArtistPhotos: boolean;
  onFetchArtistPhotos: () => void;
  isPlaying: boolean;
  currentTrack: Track | null;
  onTogglePlay: () => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
}

export default function ArtistsView({
  artistList,
  artistPhotos,
  artistPhotoProgress,
  fetchingArtistPhotos,
  onFetchArtistPhotos,
  isPlaying,
  currentTrack,
  onTogglePlay,
  onPlayTrack,
}: ArtistsViewProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-cyan-300">Künstler ({artistList.length})</h2>
          {artistPhotoProgress && (
            <p className="text-[11px] text-amber-300 font-mono">{artistPhotoProgress}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onFetchArtistPhotos}
          disabled={fetchingArtistPhotos}
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 border border-pink-500/40 text-pink-200 text-xs font-bold px-3 py-1.5 rounded-lg transition disabled:opacity-50"
        >
          {fetchingArtistPhotos ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span>{fetchingArtistPhotos ? 'Lade Fotos...' : 'Künstler-Fotos laden'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        {artistList.map((art, i) => {
          const photoUrl = artistPhotos[art.artist];
          const fallbackCover = art.tracks.find((t) => t.cover_path)?.cover_path;
          const isArtPlaying = isPlaying && art.tracks.some((t) => t.id === currentTrack?.id);

          return (
            <div key={i} className="scratchy-glass-card rounded-xl p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={art.artist}
                    loading="lazy"
                    className="w-12 h-12 rounded-full object-cover border border-pink-500/50 shadow-md flex-shrink-0 bg-slate-900"
                  />
                ) : fallbackCover ? (
                  <img
                    src={
                      fallbackCover.startsWith('/api/covers/') || fallbackCover.startsWith('http')
                        ? `${fallbackCover}${fallbackCover.includes('?') ? '&' : '?'}thumb=1`
                        : `/api/covers/${fallbackCover}?thumb=1`
                    }
                    alt={art.artist}
                    loading="lazy"
                    className="w-12 h-12 rounded-full object-cover border border-purple-500/40 flex-shrink-0 opacity-85 bg-slate-900"
                  />
                ) : (
                  <div className="w-12 h-12 bg-pink-500/20 border border-pink-500/40 text-pink-400 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0">
                    {art.artist.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-bold text-xs text-slate-100 truncate">{art.artist}</h3>
                  <p className="text-[10px] text-cyan-400">{art.tracks.length} Titel</p>
                </div>
              </div>

              <button
                onClick={() => (isArtPlaying ? onTogglePlay() : onPlayTrack(art.tracks[0], art.tracks))}
                className="p-2 bg-pink-600 hover:bg-pink-500 rounded-full text-white transition flex-shrink-0"
                title={isArtPlaying ? 'Pause' : 'Abspielen'}
              >
                {isArtPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
