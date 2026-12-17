'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BookOpen, Sparkles, X, Loader2, Award, Music, Flame } from 'lucide-react';

interface ArtistStoriesModalProps {
  artistName: string | null;
  trackTitle?: string | null;
  albumName?: string | null;
  isOpen: boolean;
  onClose: () => void;
}

interface StoriesResponse {
  artist_name: string;
  track_title?: string;
  stories: string[];
  source: string;
}

export const ArtistStoriesModal: React.FC<ArtistStoriesModalProps> = ({
  artistName,
  trackTitle,
  albumName,
  isOpen,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<StoriesResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && (artistName || trackTitle)) {
      setLoading(true);
      setError('');
      setData(null);

      const params = new URLSearchParams();
      if (artistName) params.append('artist', artistName);
      if (trackTitle) params.append('title', trackTitle);
      if (albumName) params.append('album', albumName);

      axios
        .get(`/api/artists/stories?${params.toString()}`)
        .then((res) => {
          setData(res.data);
        })
        .catch((err) => {
          console.error('Failed to load artist stories:', err);
          setError('Künstler-Geschichten konnten nicht geladen werden.');
        })
        .finally(() => {
          setLoading(false);
        });
    }
  }, [isOpen, artistName, trackTitle, albumName]);

  if (!isOpen) return null;

  const renderFormattedStory = (text: string) => {
    // Basic Markdown bold formatting support (**text**)
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={idx} className="text-cyan-300 font-bold">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return part;
    });
  };

  const icons = [
    <Flame key="1" className="w-5 h-5 text-pink-400 flex-shrink-0 mt-0.5" />,
    <Music key="2" className="w-5 h-5 text-cyan-400 flex-shrink-0 mt-0.5" />,
    <Award key="3" className="w-5 h-5 text-purple-400 flex-shrink-0 mt-0.5" />,
  ];

  const displayArtist = data?.artist_name || artistName || 'Künstler';
  const displayTitle = data?.track_title || trackTitle;

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-[#0b0517] border border-cyan-500/40 rounded-3xl p-4 sm:p-6 w-full max-w-lg max-h-[85vh] flex flex-col space-y-4 shadow-[0_0_40px_rgba(6,182,212,0.25)] relative overflow-hidden font-mono">
        {/* Top Decorative Glow */}
        <div className="absolute -top-12 -right-12 w-36 h-36 bg-pink-500/20 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-36 h-36 bg-cyan-500/20 rounded-full blur-2xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-purple-500/30 pb-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-gradient-to-tr from-pink-600 to-cyan-500 rounded-xl text-white shadow-lg">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-100 flex items-center gap-1.5">
                <span>Top 3 Song- & Künstler-Stories</span>
                <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse" />
              </h2>
              <p className="text-xs text-pink-400 font-semibold truncate max-w-[280px]">
                {displayArtist} {displayTitle ? `— "${displayTitle}"` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
              <p className="text-xs text-slate-300">Recherchiere Song-Stories & Hintergründe...</p>
            </div>
          ) : error ? (
            <div className="py-6 text-center text-rose-400 text-xs">{error}</div>
          ) : data ? (
            <div className="space-y-3">
            {data.stories.map((story, i) => (
              <div
                key={i}
                className="scratchy-glass-card rounded-2xl p-4 border border-purple-500/30 bg-[#130927]/60 flex items-start gap-3 hover:border-cyan-400/50 transition group"
              >
                {icons[i % icons.length]}
                <p className="text-xs text-slate-200 leading-relaxed font-mono">
                  {renderFormattedStory(story)}
                </p>
              </div>
            ))}

            <div className="pt-2 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>Quelle: {data.source}</span>
              <span className="text-cyan-400">MiaMusica Artist & Song Stories</span>
            </div>
          </div>
        ) : null}
        </div>

        {/* Modal Footer */}
        <div className="flex justify-end pt-1 flex-shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold rounded-xl shadow-lg transition"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
};
