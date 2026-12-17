'use client';

import React from 'react';
import { Disc, Download, Loader2, Pause, Pencil, Play, Sparkles } from 'lucide-react';
import { Track } from '@/types';

export interface AlbumGroup {
  album: string;
  artist: string;
  cover?: string | null;
  tracks: Track[];
}

export interface AlbumBulkEditPayload {
  currentAlbum: string;
  newAlbum: string;
  albumArtist: string;
  genre: string;
  releaseYear: string;
}

interface AlbumsViewProps {
  albumList: AlbumGroup[];
  albumCoverProgress: string | null;
  fetchingAlbumCovers: boolean;
  onFetchAlbumCovers: () => void;
  batchOfflineStatus: string | null;
  offlineIds: number[];
  isPlaying: boolean;
  currentTrack: Track | null;
  onTogglePlay: () => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onEditAlbum: (payload: AlbumBulkEditPayload) => void;
  onBatchOfflineDownload: (tracks: Track[], label: string) => void;
}

export default function AlbumsView({
  albumList,
  albumCoverProgress,
  fetchingAlbumCovers,
  onFetchAlbumCovers,
  batchOfflineStatus,
  offlineIds,
  isPlaying,
  currentTrack,
  onTogglePlay,
  onPlayTrack,
  onEditAlbum,
  onBatchOfflineDownload,
}: AlbumsViewProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-cyan-300">Alben ({albumList.length})</h2>
          {albumCoverProgress && (
            <p className="text-[11px] text-amber-300 font-mono">{albumCoverProgress}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onFetchAlbumCovers}
          disabled={fetchingAlbumCovers}
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-200 text-xs font-bold px-3 py-1.5 rounded-lg transition disabled:opacity-50"
        >
          {fetchingAlbumCovers ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-400" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span>{fetchingAlbumCovers ? 'Lade Cover...' : 'Album-Cover laden'}</span>
        </button>
      </div>
      {batchOfflineStatus && (
        <div className="p-2.5 rounded-xl bg-cyan-950/60 border border-cyan-400/40 text-cyan-200 text-xs font-mono font-bold">
          {batchOfflineStatus}
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {albumList.map((alb, i) => {
          const allOffline = alb.tracks.length > 0 && alb.tracks.every((t) => offlineIds.includes(t.id));
          const isAlbPlaying = isPlaying && alb.tracks.some((t) => t.id === currentTrack?.id);

          return (
            <div
              key={i}
              className="scratchy-glass-card rounded-xl p-2.5 space-y-2 hover:border-cyan-400 transition group"
            >
              <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-900">
                {alb.cover ? (
                  <img
                    src={alb.cover.startsWith('/api/covers/') ? `${alb.cover}?thumb=1` : alb.cover}
                    alt={alb.album}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-600">
                    <Disc className="w-10 h-10 text-cyan-400" />
                  </div>
                )}
                <button
                  onClick={() => (isAlbPlaying ? onTogglePlay() : onPlayTrack(alb.tracks[0], alb.tracks))}
                  className="absolute bottom-2 right-2 p-2.5 bg-pink-600 hover:bg-pink-500 rounded-full text-white shadow-lg opacity-90 transition"
                  title={isAlbPlaying ? 'Pause' : 'Abspielen'}
                >
                  {isAlbPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                </button>
              </div>

              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0">
                  <p className="font-bold text-xs text-cyan-300 truncate">{alb.album}</p>
                  <p className="text-[10px] text-pink-400 truncate">{alb.artist}</p>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    onClick={() =>
                      onEditAlbum({
                        currentAlbum: alb.album,
                        newAlbum: alb.album,
                        albumArtist: alb.tracks[0]?.album_artist || alb.artist || '',
                        genre: alb.tracks[0]?.genre || '',
                        releaseYear: alb.tracks[0]?.release_year ? String(alb.tracks[0].release_year) : '',
                      })
                    }
                    className="p-1.5 rounded-lg border bg-slate-900/80 border-slate-700 hover:border-amber-400 text-slate-300 hover:text-amber-300 transition"
                    title="Album-Metadaten für alle Titel bearbeiten"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onBatchOfflineDownload(alb.tracks, alb.album)}
                    className={`p-1.5 rounded-lg border text-[10px] font-bold transition ${
                      allOffline
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'bg-slate-900/80 border-slate-700 hover:border-cyan-400 text-slate-300 hover:text-cyan-300'
                    }`}
                    title={allOffline ? 'Album ist komplett offline verfügbar' : 'Ganzes Album offline speichern'}
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
