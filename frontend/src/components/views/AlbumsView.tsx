'use client';

import React, { useMemo } from 'react';
import { Download, Loader2, Pause, Pencil, Play, Sparkles } from 'lucide-react';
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

// Curated ECM / Blue Note archival sleeve tones for albums without artwork
const SLEEVE_PALETTES = [
  { bg: '#1D2226', accent: '#C8A96E' }, // Slate / Brass
  { bg: '#231D1A', accent: '#E84A27' }, // Espresso / Vermilion
  { bg: '#1A221E', accent: '#86B39A' }, // Alpine Moss / Sage
  { bg: '#211E24', accent: '#B8A9C9' }, // Graphite Plum / Lavender
  { bg: '#24211A', accent: '#D99B26' }, // Warm Umber / Ochre
  { bg: '#1A1F24', accent: '#8AA4B8' }, // Glacier / Steel
];

function sleevePaletteFor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return SLEEVE_PALETTES[Math.abs(hash) % SLEEVE_PALETTES.length];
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
  const offlineSet = useMemo(() => new Set(offlineIds), [offlineIds]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#F5F2EB]">
            Alben <span className="font-mono tabular-nums text-[#A8A196] font-normal">({albumList.length})</span>
          </h2>
          {albumCoverProgress && (
            <p className="text-[11px] text-[#C9A96E] font-mono tabular-nums mt-0.5">{albumCoverProgress}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onFetchAlbumCovers}
          disabled={fetchingAlbumCovers}
          className="flex items-center gap-1.5 bg-[#201D19] hover:bg-[#2A2621] border border-white/10 text-[#F5F2EB] text-xs font-medium px-3 py-1.5 rounded-lg transition disabled:opacity-50"
        >
          {fetchingAlbumCovers ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C9A96E]" strokeWidth={1.75} />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-[#C9A96E]" strokeWidth={1.75} />
          )}
          <span>{fetchingAlbumCovers ? 'Lade Cover...' : 'Album-Cover laden'}</span>
        </button>
      </div>

      {batchOfflineStatus && (
        <div className="p-2.5 rounded-lg bg-[#1B1B1E] border border-white/10 text-[#F4F3EF] text-xs font-mono tabular-nums">
          {batchOfflineStatus}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {albumList.map((alb, i) => {
          const allOffline = alb.tracks.length > 0 && alb.tracks.every((t) => offlineSet.has(t.id));
          const isAlbPlaying = isPlaying && alb.tracks.some((t) => t.id === currentTrack?.id);
          const palette = sleevePaletteFor(`${alb.artist}::${alb.album}`);
          const releaseYear = alb.tracks[0]?.release_year;

          return (
            <div
              key={`${alb.artist}-${alb.album}-${i}`}
              className="scratchy-glass-card rounded-xl p-3 space-y-2.5 transition group"
            >
              {/* Tactile Vinyl-Sleeve Stage: LP disc peeks out on hover / while playing */}
              <div className="relative pr-3">
                {/* Sliding Black Vinyl Disc with Brushed Brass Center Label */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-[6%] right-0 w-[86%] aspect-square rounded-full vinyl-grooves border border-white/10 shadow-[0_8px_22px_rgba(0,0,0,0.65)] flex items-center justify-center transition-transform duration-300 ease-out ${
                    isAlbPlaying
                      ? 'translate-x-1.5 animate-[spin_9s_linear_infinite]'
                      : '-translate-x-3 group-hover:translate-x-1'
                  }`}
                >
                  <div className="w-[34%] h-[34%] rounded-full bg-[#C9A96E] border-2 border-[#0F0E0C] flex items-center justify-center shadow-inner">
                    <div className="w-1.5 h-1.5 rounded-full bg-[#0F0E0C]" />
                  </div>
                </div>

                {/* Sacred Square Gallery Sleeve */}
                <div className="relative z-10 aspect-square rounded-[6px] overflow-hidden bg-[#171512] border border-white/[0.09] shadow-[0_10px_28px_rgba(0,0,0,0.55)]">
                  {alb.cover ? (
                    <img
                      src={alb.cover.startsWith('/api/covers/') ? `${alb.cover}?thumb=1` : alb.cover}
                      alt={alb.album}
                      width={300}
                      height={300}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    /* Curated Swiss / ECM Archival Typography Sleeve */
                    <div
                      className="w-full h-full p-3.5 flex flex-col justify-between text-left select-none"
                      style={{ backgroundColor: palette.bg }}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: '#C9A96E' }}
                          aria-hidden="true"
                        />
                        <span className="text-[10px] font-mono tabular-nums uppercase tracking-[0.14em] text-white/40">
                          {releaseYear || `NO.${String(i + 1).padStart(2, '0')}`}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-[11px] uppercase tracking-[0.12em] text-white/55 truncate">
                          {alb.artist}
                        </p>
                        <p className="text-sm font-semibold leading-snug text-[#F5F2EB] line-clamp-2 tracking-tight">
                          {alb.album}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Hover / Active-only Precision Brass Play Control */}
                  <button
                    type="button"
                    onClick={() => (isAlbPlaying ? onTogglePlay() : onPlayTrack(alb.tracks[0], alb.tracks))}
                    className={`absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full flex items-center justify-center shadow-lg transition-all duration-200 ${
                      isAlbPlaying
                        ? 'bg-[#C9A96E] text-[#14120E] opacity-100 scale-100'
                        : 'bg-[#0F0E0C]/85 hover:bg-[#C9A96E] text-[#F5F2EB] hover:text-[#14120E] border border-white/15 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 translate-y-1 group-hover:translate-y-0'
                    }`}
                    title={isAlbPlaying ? 'Pausieren' : 'Album abspielen'}
                    aria-label={isAlbPlaying ? `${alb.album} pausieren` : `${alb.album} abspielen`}
                  >
                    {isAlbPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-start justify-between gap-1.5 px-0.5">
                <div className="min-w-0">
                  <p className="font-semibold text-[13px] text-[#F5F2EB] truncate leading-snug flex items-center gap-1.5">
                    {isAlbPlaying && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#C9A96E] shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{alb.album}</span>
                  </p>
                  <p className="text-[11px] text-[#A8A196] truncate mt-0.5">{alb.artist}</p>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() =>
                      onEditAlbum({
                        currentAlbum: alb.album,
                        newAlbum: alb.album,
                        albumArtist: alb.tracks[0]?.album_artist || alb.artist || '',
                        genre: alb.tracks[0]?.genre || '',
                        releaseYear: alb.tracks[0]?.release_year ? String(alb.tracks[0].release_year) : '',
                      })
                    }
                    className="p-1.5 rounded-md border bg-[#1B1B1E] border-white/10 hover:border-white/25 text-[#A3A19C] hover:text-[#F4F3EF] transition"
                    title="Album-Metadaten für alle Titel bearbeiten"
                    aria-label="Album-Metadaten bearbeiten"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onBatchOfflineDownload(alb.tracks, alb.album)}
                    className={`p-1.5 rounded-md border transition ${
                      allOffline
                        ? 'bg-[#3FB97A]/15 border-[#3FB97A]/40 text-[#3FB97A]'
                        : 'bg-[#1B1B1E] border-white/10 hover:border-white/25 text-[#A3A19C] hover:text-[#F4F3EF]'
                    }`}
                    title={allOffline ? 'Album ist komplett offline verfügbar' : 'Ganzes Album offline speichern'}
                    aria-label="Album offline speichern"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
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
