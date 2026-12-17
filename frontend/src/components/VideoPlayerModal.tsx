'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Tv, Film, ExternalLink, Sparkles, Loader2 } from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';

interface VideoPlayerModalProps {
  track: Track | null;
  isOpen: boolean;
  onClose: () => void;
}

export function extractYouTubeId(urlOrText?: string | null): string | null {
  if (!urlOrText) return null;
  const match = urlOrText.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/
  );
  return match ? match[1] : null;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  track,
  isOpen,
  onClose,
}) => {
  const { isPlaying, togglePlay } = usePlayerStore();
  const [activeTab, setActiveTab] = useState<'youtube' | 'local'>('youtube');
  const [resolvedYoutubeId, setResolvedYoutubeId] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);

  const directYoutubeId = track ? extractYouTubeId(track.youtube_url) || extractYouTubeId(track.title) : null;
  const isVideoFormat = track ? ['mp4', 'webm'].includes(track.file_format?.toLowerCase()) : false;

  useEffect(() => {
    if (isOpen) {
      // Pause background audio player if playing
      if (isPlaying) {
        togglePlay();
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !track) {
      setResolvedYoutubeId(null);
      setResolving(false);
      return;
    }
    if (directYoutubeId || isVideoFormat) {
      setResolvedYoutubeId(directYoutubeId);
      setResolving(false);
      return;
    }
    let cancelled = false;
    setResolving(true);
    setResolvedYoutubeId(null);
    const query = `${track.artist || ''} - ${track.title || ''}`.trim();
    axios
      .get('/api/recommendations/resolve-youtube', {
        params: { q: query },
        withCredentials: true,
      })
      .then((res) => {
        if (!cancelled) {
          setResolvedYoutubeId(res.data?.video_id || null);
        }
      })
      .catch(() => {
        if (!cancelled) setResolvedYoutubeId(null);
      })
      .finally(() => {
        if (!cancelled) setResolving(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, track?.id, track?.title, track?.artist, directYoutubeId, isVideoFormat]);

  if (!isOpen || !track) return null;

  const youtubeId = directYoutubeId || resolvedYoutubeId;

  return (
    <div className="fixed inset-0 bg-black/90 backdrop-blur-lg flex items-center justify-center z-50 p-3 sm:p-6 animate-in fade-in duration-200">
      <div className="bg-[#0b0517] border border-cyan-500/40 rounded-3xl p-4 sm:p-6 w-full max-w-4xl space-y-4 shadow-[0_0_50px_rgba(6,182,212,0.3)] relative overflow-hidden font-mono">
        {/* Top Decorative Glow */}
        <div className="absolute -top-16 -right-16 w-48 h-48 bg-pink-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-48 h-48 bg-cyan-500/20 rounded-full blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-purple-500/30 pb-3">
          <div className="flex items-center gap-2.5 truncate flex-1 pr-3">
            <div className="p-2 bg-gradient-to-tr from-pink-600 to-cyan-500 rounded-xl text-white shadow-lg flex-shrink-0">
              <Tv className="w-5 h-5" />
            </div>
            <div className="truncate">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-100 flex items-center gap-1.5 truncate">
                <span className="truncate">{track.title}</span>
                <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse flex-shrink-0" />
              </h2>
              <p className="text-xs text-pink-400 font-semibold truncate">{track.artist}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition flex-shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs if both available */}
        {youtubeId && isVideoFormat && (
          <div className="flex items-center gap-2 border-b border-purple-500/20 pb-2">
            <button
              onClick={() => setActiveTab('youtube')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'youtube'
                  ? 'bg-gradient-to-r from-pink-600 to-cyan-600 text-white shadow-md'
                  : 'bg-[#130b24] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>YouTube HD Stream</span>
            </button>
            <button
              onClick={() => setActiveTab('local')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'local'
                  ? 'bg-gradient-to-r from-pink-600 to-cyan-600 text-white shadow-md'
                  : 'bg-[#130b24] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Lokale MP4-Videodatei</span>
            </button>
          </div>
        )}

        {/* Player Window */}
        <div className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden border border-purple-500/30 shadow-2xl">
          {resolving ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
              <Loader2 className="w-9 h-9 text-cyan-400 animate-spin" />
              <p className="text-xs text-cyan-200 font-bold">
                Lade YouTube-Video für „{track.title}“...
              </p>
            </div>
          ) : youtubeId && (activeTab === 'youtube' || !isVideoFormat) ? (
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0`}
              title={track.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="w-full h-full border-0"
            />
          ) : isVideoFormat ? (
            <video
              src={`/api/stream/${track.id}`}
              controls
              autoPlay
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
              <Film className="w-12 h-12 text-slate-500" />
              <p className="text-xs text-slate-300">
                Zu diesem Song ist aktuell kein direkter Video-Stream verfügbar.
              </p>
              <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                  `${track.artist} ${track.title}`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 bg-gradient-to-r from-pink-600 to-cyan-600 text-white text-xs font-bold rounded-xl shadow-lg hover:opacity-90 transition flex items-center gap-1.5"
              >
                <span>Auf YouTube suchen</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Modal Footer Info */}
        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 font-mono">
          <span className="truncate">
            Titel: <strong className="text-slate-200">{track.title}</strong>
          </span>
          {youtubeId && (
            <a
              href={`https://www.youtube.com/watch?v=${youtubeId}`}
              target="_blank"
              rel="noreferrer"
              className="text-cyan-400 hover:underline flex items-center gap-1 flex-shrink-0"
            >
              <span>Auf YouTube öffnen</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
