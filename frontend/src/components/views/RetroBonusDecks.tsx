'use client';

import React, { useEffect, useState } from 'react';
import {
  FastForward,
  Heart,
  Music,
  Pause,
  Play,
  Radio,
  Rewind,
  SkipBack,
  SkipForward,
  ThumbsDown,
  Volume2,
} from 'lucide-react';
import { Track } from '@/types';
import type { DiscoverFeedItem } from './DiscoverStage';
import {
  playIpodClickSound,
  playJukeboxClunkSound,
  playMechanicalClick,
} from '@/lib/retroDeckSfx';
import { useHoldToSeek } from '@/hooks/useHoldToSeek';

export type BonusDeckMode = 'reel' | 'tube' | 'ipod' | 'boombox' | 'carradio' | 'jukebox';

interface RetroBonusDecksProps {
  mode: BonusDeckMode;
  items: DiscoverFeedItem[];
  safeIdx: number;
  featured: DiscoverFeedItem;
  featuredTrack: Track;
  featuredCover: string | null;
  isFeaturedCurrent: boolean;
  isFeaturedPlaying: boolean;
  isFeaturedFav: boolean;
  isFeaturedDisliked?: boolean;
  isFullscreen: boolean;
  livePosition: number;
  liveDuration: number;
  liveProgressPct: number;
  tapeWindDir: 'ff' | 'rew' | null;
  normalizeCoverUrl: (coverPath?: string | null, thumb?: boolean) => string | null;
  formatDeckTime: (sec: number) => string;
  onPlayItem: (track: Track) => void;
  onStepActive: (delta: number) => void;
  onSelectIndex: (idx: number, autoPlay?: boolean) => void;
  onScrub: (deltaSec: number) => void;
  onSeekTo: (targetSec: number) => void;
  onToggleFavorite: (trackId: number) => void;
  onDislikeFeatured?: () => void;
}

/**
 * Analog VU / Wattmeter needle angle generator (smooth organic bounce while playing).
 */
function useAnalogMeters(isPlaying: boolean): [number, number] {
  const [angles, setAngles] = useState<[number, number]>([-42, -42]);

  useEffect(() => {
    if (!isPlaying) {
      setAngles([-42, -42]);
      return;
    }
    let frame = 0;
    let iv: number | null = null;
    const start = () => {
      if (iv !== null || (typeof document !== 'undefined' && document.hidden)) return;
      iv = window.setInterval(() => {
        frame += 1;
        const base = Math.sin(frame * 0.45) * 18 + Math.cos(frame * 0.92) * 12;
        const jitterL = (Math.random() - 0.5) * 14;
        const jitterR = (Math.random() - 0.5) * 14;
        const left = Math.max(-40, Math.min(36, 4 + base + jitterL));
        const right = Math.max(-40, Math.min(36, 2 + base * 0.92 + jitterR));
        setAngles([left, right]);
      }, 160);
    };
    const stop = () => {
      if (iv !== null) {
        window.clearInterval(iv);
        iv = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [isPlaying]);

  return angles;
}

function AnalogMeter({
  angle,
  label,
  theme,
}: {
  angle: number;
  label: string;
  theme: 'amber' | 'mcintosh';
}) {
  const isBlue = theme === 'mcintosh';
  return (
    <div
      className={`relative flex-1 rounded-xl border-2 px-3 pt-2 pb-1.5 overflow-hidden shadow-inner ${
        isBlue
          ? 'bg-gradient-to-b from-[#041d36] via-[#062b4d] to-[#04172b] border-sky-400/50 shadow-[inset_0_0_24px_rgba(56,189,248,0.35)]'
          : 'bg-gradient-to-b from-[#2b1e0e] via-[#3a2812] to-[#1e1409] border-amber-400/45 shadow-[inset_0_0_22px_rgba(245,158,11,0.3)]'
      }`}
    >
      {/* Scale Arc */}
      <div className="flex items-center justify-between text-[8px] font-mono font-bold tracking-tighter mb-1">
        <span className={isBlue ? 'text-sky-200' : 'text-amber-200'}>
          {isBlue ? '0.01  0.1  1  10' : '-20  -10  -5  0'}
        </span>
        <span className="text-rose-400">{isBlue ? '100  200W' : '+3 dB'}</span>
      </div>

      {/* Meter Arc & Swinging Needle */}
      <div className="relative h-10 flex items-end justify-center overflow-hidden">
        <div
          className={`absolute bottom-0 w-24 h-12 rounded-t-full border-t-2 border-x ${
            isBlue ? 'border-sky-300/45' : 'border-amber-300/45'
          }`}
        />
        <div
          className={`w-0.5 h-10 origin-bottom rounded-full transition-transform duration-150 ease-out ${
            isBlue ? 'bg-cyan-200 shadow-[0_0_8px_rgba(125,211,252,0.9)]' : 'bg-rose-400 shadow-[0_0_6px_rgba(251,113,133,0.8)]'
          }`}
          style={{ transform: `rotate(${angle}deg)` }}
        />
        <div className="absolute -bottom-1.5 w-3.5 h-3.5 rounded-full bg-slate-900 border border-white/40" />
      </div>

      <div className={`text-center text-[8px] font-mono font-black uppercase tracking-widest mt-0.5 ${isBlue ? 'text-sky-300/90' : 'text-amber-300/90'}`}>
        {label}
      </div>
    </div>
  );
}

export default function RetroBonusDecks({
  mode,
  items,
  safeIdx,
  featured,
  featuredTrack,
  featuredCover,
  isFeaturedCurrent,
  isFeaturedPlaying,
  isFeaturedFav,
  isFeaturedDisliked = false,
  isFullscreen,
  livePosition,
  liveDuration,
  liveProgressPct,
  tapeWindDir,
  normalizeCoverUrl,
  formatDeckTime,
  onPlayItem,
  onStepActive,
  onSelectIndex,
  onScrub,
  onSeekTo,
  onToggleFavorite,
  onDislikeFeatured,
}: RetroBonusDecksProps) {
  const [vuLeft, vuRight] = useAnalogMeters(isFeaturedPlaying && (mode === 'reel' || mode === 'tube'));

  const bonusPrevHold = useHoldToSeek({
    direction: -1,
    onTap: () => {
      if (mode === 'ipod') playIpodClickSound();
      onStepActive(-1);
    },
  });
  const bonusNextHold = useHoldToSeek({
    direction: 1,
    onTap: () => {
      if (mode === 'ipod') playIpodClickSound();
      onStepActive(1);
    },
  });
  const fsShell =
    'min-h-full w-full flex-1 flex flex-col pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] pt-[max(2.75rem,calc(env(safe-area-inset-top)+2rem))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 md:px-12 [@media(orientation:landscape)_and_(max-height:520px)]:pt-[max(0.5rem,env(safe-area-inset-top))] [@media(orientation:landscape)_and_(max-height:520px)]:pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(orientation:landscape)_and_(max-height:520px)]:pl-[max(1rem,env(safe-area-inset-left))] [@media(orientation:landscape)_and_(max-height:520px)]:pr-[max(1rem,env(safe-area-inset-right))]';

  const renderDeckTray = (accentBorder: string, accentActive: string, badgePrefix: string) =>
    !isFullscreen && items.length > 1 ? (
      <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
        {items.map((item, idx) => {
          const tr = item.track;
          const cov = normalizeCoverUrl(tr.cover_path, true);
          const isSelected = idx === safeIdx;
          return (
            <button
              key={`${tr.id}-${idx}`}
              type="button"
              onClick={() => onSelectIndex(idx, true)}
              className={`snap-start w-36 flex-shrink-0 rounded-xl p-2 text-left transition border ${
                isSelected ? accentActive : `bg-slate-900/70 hover:bg-slate-800/80 ${accentBorder}`
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-950 flex-shrink-0 border border-white/15">
                  {cov ? (
                    <img src={cov} alt={tr.title} loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-800">
                      <Music className="w-4 h-4 text-slate-300" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-[8px] font-mono uppercase text-slate-400">
                    {badgePrefix} {String(idx + 1).padStart(2, '0')}
                  </span>
                  <p className="text-[11px] font-bold text-slate-100 truncate">{tr.title}</p>
                  <p className="text-[9px] text-slate-400 truncate">{tr.artist}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    ) : null;

  /* ===================================================================== */
  /* 1. TONBANDGERÄT (REEL-TO-REEL · REVOX B77 / STUDER SWISS HI-FI)       */
  /* ===================================================================== */
  if (mode === 'reel') {
    return (
      <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
        <div
          className={`relative overflow-hidden bg-gradient-to-b from-[#2b3038] via-[#1c2026] to-[#111419] ${
            isFullscreen
              ? fsShell
              : 'rounded-3xl border-2 border-slate-400/40 p-4 sm:p-6 shadow-[0_20px_55px_rgba(0,0,0,0.75)]'
          }`}
        >
          {/* Top Brushed-Aluminum Header Plate */}
          <div className="flex items-center justify-between border-b border-white/15 pb-2.5 mb-4 font-mono">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-black tracking-[0.25em] text-slate-100">REVOX · B77 MK II</span>
              <span className="hidden sm:inline px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[9px] font-bold text-amber-200">
                SWISS STUDIO MASTER · 15 IPS
              </span>
            </div>
            <span className="text-[10px] font-bold text-amber-300 tabular-nums">
              {formatDeckTime(livePosition)} / {formatDeckTime(liveDuration)}
            </span>
          </div>

          {/* Dual Giant Perforated Aluminum NAB Reels */}
          <div className="relative flex items-center justify-around gap-4 py-2 sm:py-4">
            {/* Magnetic tape path line */}
            <div className="absolute inset-x-12 bottom-5 h-1 bg-amber-900/90 border-y border-amber-500/30 pointer-events-none" />

            {[0, 1].map((reelIdx) => (
              <button
                key={reelIdx}
                type="button"
                onClick={() => onPlayItem(featuredTrack)}
                aria-label={`Tonband ${featuredTrack.title} abspielen`}
                className={`relative rounded-full bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 p-2 border-2 border-white/60 shadow-[0_14px_35px_rgba(0,0,0,0.65)] group ${
                  isFullscreen ? 'w-40 h-40 sm:w-52 sm:h-52' : 'w-32 h-32 sm:w-40 sm:h-40'
                }`}
              >
                {/* Brown magnetic tape pack */}
                <div className="absolute inset-3 rounded-full bg-[#3a2012] border border-amber-800/70" />
                {/* Spinning Aluminum Flange with 3 Iconic NAB Cutout Windows */}
                <div
                  className={`relative w-full h-full rounded-full border-4 border-slate-300/90 flex items-center justify-center ${
                    tapeWindDir || isFeaturedPlaying ? 'animate-spin' : ''
                  }`}
                  style={
                    tapeWindDir
                      ? {
                          animationDuration: '0.24s',
                          animationDirection: tapeWindDir === 'rew' ? 'reverse' : 'normal',
                        }
                      : isFeaturedPlaying
                        ? { animationDuration: '3.2s' }
                        : undefined
                  }
                >
                  {[0, 120, 240].map((deg) => (
                    <span
                      key={deg}
                      className="absolute w-5 h-9 sm:w-6 sm:h-11 rounded-full bg-[#15181d] border border-slate-400/60"
                      style={{ transform: `rotate(${deg}deg) translateY(-105%)` }}
                    />
                  ))}
                  {/* Center NAB Hub */}
                  <div className="relative z-10 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br from-slate-800 to-black border-2 border-amber-300/70 flex items-center justify-center shadow-lg">
                    <span className="w-3 h-3 rounded-full bg-slate-300" />
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Lower Console: Cover + Track Info + Dual Warm Analog VU Meters */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center rounded-2xl bg-black/45 border border-white/10 p-3.5 sm:p-4">
            <div className="md:col-span-5 flex items-center gap-3 min-w-0">
              <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-900 border border-amber-400/35 flex-shrink-0">
                {featuredCover ? (
                  <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music className="w-6 h-6 text-amber-300" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <span className="inline-block text-[9px] font-mono font-bold uppercase text-amber-300/90">
                  {featured.badge}
                </span>
                <h3 className="text-sm sm:text-base font-black text-white truncate">{featuredTrack.title}</h3>
                <p className="text-xs text-slate-300 truncate">{featuredTrack.artist}</p>
              </div>
            </div>

            <div className="md:col-span-7 flex items-center gap-3">
              <AnalogMeter angle={vuLeft} label="LEFT · VU" theme="amber" />
              <AnalogMeter angle={vuRight} label="RIGHT · VU" theme="amber" />
            </div>
          </div>

          {/* Transport Keys */}
          <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              {...bonusPrevHold.buttonProps}
              className={`px-3 py-2 rounded-xl border-b-2 border-black text-xs font-mono font-bold transition active:translate-y-0.5 select-none touch-none ${
                bonusPrevHold.isSeeking ? 'bg-amber-600/80 text-white' : 'bg-slate-700/80 hover:bg-slate-600 text-slate-100'
              }`}
              aria-label="Vorheriges Band (gedrückt halten zum Zurückspulen)"
              title="Vorheriges Band (gedrückt halten zum Zurückspulen)"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onScrub(-15)}
              className="px-3 py-2 rounded-xl bg-slate-700/80 hover:bg-slate-600 border-b-2 border-black text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
            >
              <Rewind className="w-3.5 h-3.5" />
              <span>REW</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayItem(featuredTrack)}
              className="px-6 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 border-b-2 border-amber-900 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg transition active:translate-y-0.5"
            >
              {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isFeaturedPlaying ? 'STOP / PAUSE' : 'PLAY MASTER'}</span>
            </button>
            <button
              type="button"
              onClick={() => onScrub(15)}
              className="px-3 py-2 rounded-xl bg-slate-700/80 hover:bg-slate-600 border-b-2 border-black text-amber-100 text-xs font-mono font-bold flex items-center gap-1 transition active:translate-y-0.5"
            >
              <span>FF</span>
              <FastForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...bonusNextHold.buttonProps}
              className={`px-3 py-2 rounded-xl border-b-2 border-black text-xs font-mono font-bold transition active:translate-y-0.5 select-none touch-none ${
                bonusNextHold.isSeeking ? 'bg-amber-600/80 text-white' : 'bg-slate-700/80 hover:bg-slate-600 text-slate-100'
              }`}
              aria-label="Nächstes Band (gedrückt halten zum Vorspulen)"
              title="Nächstes Band (gedrückt halten zum Vorspulen)"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(featuredTrack.id)}
              className={`p-2 rounded-xl border transition ${
                isFeaturedFav ? 'bg-pink-500/25 border-pink-400/70 text-pink-300' : 'bg-white/5 border-white/15 text-slate-300'
              }`}
              aria-label="Favorit umschalten"
            >
              <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
            </button>
            {onDislikeFeatured && (
              <button
                type="button"
                onClick={onDislikeFeatured}
                className={`p-2 rounded-xl border transition ${
                  isFeaturedDisliked ? 'bg-rose-500/25 border-rose-400/70 text-rose-300' : 'bg-white/5 border-white/15 text-slate-400 hover:text-rose-300'
                }`}
                title={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Gefällt mir nicht (überspringen)'}
                aria-label={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Dislike geben'}
              >
                <ThumbsDown className={`w-4 h-4 ${isFeaturedDisliked ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>
        </div>
        {renderDeckTray('border-slate-500/30', 'bg-amber-500/20 border-amber-400', 'REEL')}
      </div>
    );
  }

  /* ===================================================================== */
  /* 2. RÖHRENVERSTÄRKER (TUBE AMP · MCINTOSH BLUE WATTMETERS)             */
  /* ===================================================================== */
  if (mode === 'tube') {
    return (
      <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
        <div
          className={`relative overflow-hidden bg-gradient-to-b from-[#0c1018] via-[#090b12] to-[#05060a] ${
            isFullscreen
              ? fsShell
              : 'rounded-3xl border-2 border-sky-400/35 p-4 sm:p-6 shadow-[0_22px_60px_rgba(0,0,0,0.85)]'
          }`}
        >
          {/* Top Row: 4 Glowing Vacuum Tubes in Glass Envelopes */}
          <div className="relative flex items-end justify-center gap-4 sm:gap-8 pb-4 border-b border-white/10">
            {[0, 1, 2, 3].map((tube) => (
              <div key={tube} className="flex flex-col items-center">
                <div className="relative w-12 h-24 sm:w-14 sm:h-28 rounded-t-full bg-gradient-to-b from-white/20 via-amber-500/10 to-slate-900/90 border border-white/25 flex items-center justify-center overflow-hidden shadow-[inset_0_2px_10px_rgba(255,255,255,0.2)]">
                  {/* Warm orange glowing heater filament */}
                  <div
                    className={`w-5 h-14 rounded-full blur-md transition-opacity duration-500 ${
                      isFeaturedPlaying ? 'bg-orange-500/85 opacity-95 animate-pulse' : 'bg-amber-700/45 opacity-45'
                    }`}
                    style={{ animationDelay: `${tube * 140}ms` }}
                  />
                  {/* Inner metal anode plates */}
                  <div className="absolute inset-x-3 top-5 bottom-4 border-x-2 border-slate-500/70 flex flex-col items-center justify-center gap-1">
                    <span
                      className={`w-2 h-8 rounded-full transition-colors ${
                        isFeaturedPlaying
                          ? 'bg-gradient-to-b from-amber-200 via-orange-400 to-rose-500 shadow-[0_0_14px_rgba(251,146,60,0.95)]'
                          : 'bg-amber-900/60'
                      }`}
                    />
                  </div>
                </div>
                {/* Chrome Tube Socket Base */}
                <div className="w-14 sm:w-16 h-3 rounded-b-md bg-gradient-to-r from-slate-600 via-slate-300 to-slate-600 border-t border-black/60" />
                <span className="text-[8px] font-mono text-amber-300/70 mt-1">KT88 · V{tube + 1}</span>
              </div>
            ))}
          </div>

          {/* Middle: Iconic McIntosh Glowing Blue Dual Wattmeters */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 flex items-center gap-3">
              <AnalogMeter angle={vuLeft} label="LEFT OUTPUT · WATTS" theme="mcintosh" />
              <AnalogMeter angle={vuRight} label="RIGHT OUTPUT · WATTS" theme="mcintosh" />
            </div>

            <div className="md:col-span-5 flex items-center gap-3 bg-black/60 rounded-2xl border border-sky-400/25 p-3">
              <button
                type="button"
                onClick={() => onPlayItem(featuredTrack)}
                className="w-16 h-16 rounded-xl overflow-hidden bg-slate-900 border border-sky-300/40 flex-shrink-0 relative group"
              >
                {featuredCover ? (
                  <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music className="w-6 h-6 text-sky-300" />
                  </div>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <span className="block text-[9px] font-mono font-bold text-emerald-400 tracking-widest uppercase">
                  CLASS-A TUBE · {featured.badge}
                </span>
                <h3 className="text-sm sm:text-base font-black text-white truncate">{featuredTrack.title}</h3>
                <p className="text-xs text-sky-300/85 truncate">{featuredTrack.artist}</p>
                <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                  {formatDeckTime(livePosition)} / {formatDeckTime(liveDuration)}
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="mt-4 flex items-center justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              {...bonusPrevHold.buttonProps}
              className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold flex items-center gap-1 select-none touch-none ${
                bonusPrevHold.isSeeking
                  ? 'bg-sky-500/30 border-sky-300 text-sky-100'
                  : 'bg-slate-900 hover:bg-slate-800 border-sky-400/35 text-sky-200'
              }`}
              title="Vorheriger Titel (gedrückt halten zum Zurückspulen)"
            >
              <SkipBack className="w-3.5 h-3.5" />
              <span>PREV</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayItem(featuredTrack)}
              className="px-6 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:from-sky-400 hover:to-cyan-300 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_24px_rgba(56,189,248,0.4)]"
            >
              {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isFeaturedPlaying ? 'STANDBY' : 'POWER PLAY'}</span>
            </button>
            <button
              type="button"
              {...bonusNextHold.buttonProps}
              className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold flex items-center gap-1 select-none touch-none ${
                bonusNextHold.isSeeking
                  ? 'bg-sky-500/30 border-sky-300 text-sky-100'
                  : 'bg-slate-900 hover:bg-slate-800 border-sky-400/35 text-sky-200'
              }`}
              title="Nächster Titel (gedrückt halten zum Vorspulen)"
            >
              <span>NEXT</span>
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(featuredTrack.id)}
              className={`p-2 rounded-xl border transition ${
                isFeaturedFav ? 'bg-pink-500/25 border-pink-400/70 text-pink-300' : 'bg-white/5 border-white/15 text-slate-300'
              }`}
              aria-label="Favorit umschalten"
            >
              <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
            </button>
            {onDislikeFeatured && (
              <button
                type="button"
                onClick={onDislikeFeatured}
                className={`p-2 rounded-xl border transition ${
                  isFeaturedDisliked ? 'bg-rose-500/25 border-rose-400/70 text-rose-300' : 'bg-white/5 border-white/15 text-slate-400 hover:text-rose-300'
                }`}
                title={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Gefällt mir nicht (überspringen)'}
                aria-label={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Dislike geben'}
              >
                <ThumbsDown className={`w-4 h-4 ${isFeaturedDisliked ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>
        </div>
        {renderDeckTray('border-sky-500/25', 'bg-sky-500/20 border-sky-400', 'AMP')}
      </div>
    );
  }

  /* ===================================================================== */
  /* 3. iPOD CLASSIC MIT CLICK-WHEEL (2000er Nostalgie + Klick-Sound)      */
  /* ===================================================================== */
  if (mode === 'ipod') {
    return (
      <div className={isFullscreen ? `${fsShell} items-center` : 'space-y-4'}>
        <div className={`flex justify-center py-1 w-full ${isFullscreen ? 'my-auto' : ''}`}>
          {/* Anodized Aluminum iPod Classic Shell */}
          <div
            className={`w-full max-w-[min(88vw,310px)] sm:max-w-[330px] rounded-[34px] bg-gradient-to-b from-[#e4e7ec] via-[#cfd5de] to-[#aeb6c2] p-4 sm:p-5 border-2 border-white/80 shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_2px_4px_rgba(255,255,255,0.9)] flex flex-col items-center gap-4 sm:gap-5 ${
              isFullscreen ? 'sm:scale-105' : ''
            }`}
          >
            {/* Classic Color LCD Screen */}
            <div className="w-full rounded-xl bg-[#f7f9fc] border-[3px] border-slate-900 overflow-hidden shadow-inner text-slate-900 font-sans">
              {/* Top Blue Status Bar */}
              <div className="bg-gradient-to-b from-[#6ea8f7] to-[#3b7de0] text-white px-2.5 py-1 flex items-center justify-between text-[10px] font-bold">
                <span>{isFeaturedPlaying ? '▶ Now Playing' : '❚❚ Paused'}</span>
                <span className="flex items-center gap-1.5">
                  <span>{safeIdx + 1} of {items.length}</span>
                  <span className="inline-block w-4 h-2 rounded-[2px] border border-white/90 p-[1px]">
                    <span className="block w-full h-full bg-emerald-300" />
                  </span>
                </span>
              </div>

              {/* Screen Body: Cover + Track Details */}
              <div className="p-3 flex items-center gap-3">
                <div className="w-16 h-16 rounded-md overflow-hidden bg-slate-200 border border-slate-300 shadow flex-shrink-0">
                  {featuredCover ? (
                    <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-800 text-white">
                      <Music className="w-6 h-6" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black text-slate-900 truncate leading-snug">{featuredTrack.title}</p>
                  <p className="text-[11px] font-semibold text-slate-600 truncate">{featuredTrack.artist}</p>
                  <p className="text-[10px] text-slate-400 truncate">{featuredTrack.album || featured.badge}</p>
                </div>
              </div>

              {/* Classic Blue Glossy Progress Bar */}
              <div className="px-3 pb-2.5 space-y-1">
                <div
                  onClick={(e) => {
                    if (!isFeaturedCurrent || liveDuration <= 0) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    playIpodClickSound();
                    onSeekTo(ratio * liveDuration);
                  }}
                  className="h-2 rounded-full bg-slate-200 border border-slate-300 overflow-hidden cursor-pointer"
                >
                  <div
                    className="h-full bg-gradient-to-b from-[#6cb2ff] to-[#2563eb] transition-all duration-200"
                    style={{ width: `${liveProgressPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[9px] font-mono font-bold text-slate-500">
                  <span>{formatDeckTime(livePosition)}</span>
                  <span>-{formatDeckTime(Math.max(0, liveDuration - livePosition))}</span>
                </div>
              </div>
            </div>

            {/* Iconic White Click-Wheel */}
            <div className="relative w-44 h-44 rounded-full bg-gradient-to-b from-white to-[#edf0f5] border border-slate-400/50 shadow-[inset_0_2px_6px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.18)] flex items-center justify-center select-none">
              {/* Top: MENU / Favorite */}
              <button
                type="button"
                onClick={() => {
                  playIpodClickSound();
                  onToggleFavorite(featuredTrack.id);
                }}
                className="absolute top-3 left-1/2 -translate-x-1/2 text-[10px] font-black tracking-widest text-slate-500 hover:text-slate-900 px-3 py-1"
                title="Favorit umschalten"
              >
                {isFeaturedFav ? '♥ FAV' : 'MENU'}
              </button>

              {/* Left: Previous */}
              <button
                type="button"
                {...bonusPrevHold.buttonProps}
                className={`absolute left-2.5 top-1/2 -translate-y-1/2 p-2 select-none touch-none ${
                  bonusPrevHold.isSeeking ? 'text-amber-600 scale-110' : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-label="Vorheriger Titel (gedrückt halten zum Zurückspulen)"
                title="Vorheriger Titel (gedrückt halten zum Zurückspulen)"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>

              {/* Right: Next */}
              <button
                type="button"
                {...bonusNextHold.buttonProps}
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-2 select-none touch-none ${
                  bonusNextHold.isSeeking ? 'text-amber-600 scale-110' : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-label="Nächster Titel (gedrückt halten zum Vorspulen)"
                title="Nächster Titel (gedrückt halten zum Vorspulen)"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>

              {/* Bottom: Play / Pause */}
              <button
                type="button"
                onClick={() => {
                  playIpodClickSound();
                  onPlayItem(featuredTrack);
                }}
                className="absolute bottom-2.5 left-1/2 -translate-x-1/2 text-slate-500 hover:text-slate-900 p-2 flex items-center"
                aria-label="Play / Pause"
              >
                {isFeaturedPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              </button>

              {/* Center Metallic Select Button */}
              <button
                type="button"
                onClick={() => {
                  playIpodClickSound();
                  onPlayItem(featuredTrack);
                }}
                className="w-16 h-16 rounded-full bg-gradient-to-b from-[#d3d8e0] to-[#b5bcc7] border border-slate-400/60 shadow-inner active:scale-95 transition-transform"
                aria-label="Auswählen / Abspielen"
              />
            </div>
          </div>
        </div>
        {renderDeckTray('border-slate-400/30', 'bg-sky-500/20 border-sky-400', 'IPOD')}
      </div>
    );
  }

  /* ===================================================================== */
  /* 4. 80er BOOMBOX / GHETTOBLASTER (Bass-pulsierende Woofer)             */
  /* ===================================================================== */
  if (mode === 'boombox') {
    return (
      <div className={isFullscreen ? fsShell : 'space-y-4'}>
        <div className={`relative pt-3 sm:pt-5 max-w-5xl w-full mx-auto ${isFullscreen ? 'my-auto' : ''}`}>
          {/* Chrome Carry Handle */}
          <div className="mx-auto w-2/3 h-6 rounded-t-2xl border-t-4 border-x-4 border-slate-300/80 shadow-md" />

          {/* Boombox Main Body */}
          <div className="relative rounded-3xl border-2 border-slate-400/45 bg-gradient-to-b from-[#252730] via-[#171920] to-[#0f1015] p-4 sm:p-6 shadow-[0_22px_55px_rgba(0,0,0,0.8)]">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Left Bass Woofer */}
              <div className="md:col-span-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => onPlayItem(featuredTrack)}
                  className={`relative rounded-full bg-gradient-to-br from-slate-300 via-slate-600 to-slate-900 p-2.5 border-2 border-white/40 shadow-2xl ${
                    isFullscreen ? 'w-[min(36vw,140px)] h-[min(36vw,140px)] sm:w-52 sm:h-52' : 'w-36 h-36 sm:w-44 sm:h-44'
                  }`}
                >
                  <div
                    className={`w-full h-full rounded-full bg-[#101217] border-[6px] border-slate-800 flex items-center justify-center transition-transform ${
                      isFeaturedPlaying ? 'animate-pulse scale-[1.03]' : ''
                    }`}
                  >
                    <div className="w-1/2 h-1/2 rounded-full bg-gradient-to-br from-slate-700 to-black border border-white/20 flex items-center justify-center shadow-inner">
                      <span className="w-5 h-5 rounded-full bg-gradient-to-tr from-pink-500 to-cyan-400 opacity-80" />
                    </div>
                  </div>
                </button>
              </div>

              {/* Center Deck: LED Spectrum + Cover + Tape Bay */}
              <div className="md:col-span-4 space-y-3 text-center">
                <div className="text-[10px] font-mono font-black uppercase tracking-[0.22em] text-pink-300">
                  STEREO BOOMBOX · SUPER BASS
                </div>

                {/* Rainbow 80s LED Spectrum */}
                <div className="rounded-xl bg-black/80 border border-white/15 p-2.5">
                  <div className="grid grid-cols-10 gap-1 items-end h-10">
                    {[60, 85, 95, 70, 100, 80, 90, 65, 75, 50].map((h, i) => (
                      <div
                        key={i}
                        className={`rounded-t-sm transition-all ${
                          i < 3 ? 'bg-emerald-400' : i < 7 ? 'bg-amber-400' : 'bg-pink-500'
                        } ${isFeaturedPlaying ? 'animate-pulse' : 'opacity-25'}`}
                        style={{ height: isFeaturedPlaying ? `${h}%` : '20%', animationDelay: `${i * 70}ms` }}
                      />
                    ))}
                  </div>
                </div>

                {/* Center Cover & Track */}
                <div className="flex items-center gap-2.5 rounded-xl bg-black/60 border border-white/15 p-2 text-left">
                  <div className="w-11 h-11 rounded-lg overflow-hidden bg-slate-900 flex-shrink-0">
                    {featuredCover ? (
                      <img src={featuredCover} alt={featuredTrack.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Music className="w-5 h-5 text-pink-300" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-white truncate">{featuredTrack.title}</p>
                    <p className="text-[10px] text-cyan-300 truncate">{featuredTrack.artist}</p>
                  </div>
                </div>

                {/* Boombox Buttons */}
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    {...bonusPrevHold.buttonProps}
                    className={`p-2 rounded-lg border text-white select-none touch-none ${
                      bonusPrevHold.isSeeking ? 'bg-amber-600 border-amber-300' : 'bg-slate-800 hover:bg-slate-700 border-white/15'
                    }`}
                    aria-label="Vorheriger Titel (gedrückt halten zum Zurückspulen)"
                    title="Vorheriger Titel (gedrückt halten zum Zurückspulen)"
                  >
                    <SkipBack className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayItem(featuredTrack)}
                    className="px-4 py-2 rounded-lg bg-gradient-to-r from-pink-600 to-amber-500 text-white text-xs font-mono font-black uppercase flex items-center gap-1 shadow-lg"
                  >
                    {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isFeaturedPlaying ? 'PAUSE' : 'BLAST'}</span>
                  </button>
                  <button
                    type="button"
                    {...bonusNextHold.buttonProps}
                    className={`p-2 rounded-lg border text-white select-none touch-none ${
                      bonusNextHold.isSeeking ? 'bg-amber-600 border-amber-300' : 'bg-slate-800 hover:bg-slate-700 border-white/15'
                    }`}
                    aria-label="Nächster Titel (gedrückt halten zum Vorspulen)"
                    title="Nächster Titel (gedrückt halten zum Vorspulen)"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Right Bass Woofer */}
              <div className="hidden md:flex md:col-span-4 justify-center">
                <button
                  type="button"
                  onClick={() => onPlayItem(featuredTrack)}
                  className={`relative rounded-full bg-gradient-to-br from-slate-300 via-slate-600 to-slate-900 p-2.5 border-2 border-white/40 shadow-2xl ${
                    isFullscreen ? 'w-[min(36vw,140px)] h-[min(36vw,140px)] sm:w-52 sm:h-52' : 'w-36 h-36 sm:w-44 sm:h-44'
                  }`}
                >
                  <div
                    className={`w-full h-full rounded-full bg-[#101217] border-[6px] border-slate-800 flex items-center justify-center transition-transform ${
                      isFeaturedPlaying ? 'animate-pulse scale-[1.03]' : ''
                    }`}
                  >
                    <div className="w-1/2 h-1/2 rounded-full bg-gradient-to-br from-slate-700 to-black border border-white/20 flex items-center justify-center shadow-inner">
                      <span className="w-5 h-5 rounded-full bg-gradient-to-tr from-cyan-400 to-pink-500 opacity-80" />
                    </div>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
        {renderDeckTray('border-pink-500/25', 'bg-pink-500/20 border-pink-400', 'MIX')}
      </div>
    );
  }

  /* ===================================================================== */
  /* 5. RETRO-AUTORADIO („NIGHT DRIVE“ · 80er/90er BLAUPUNKT / PIONEER)    */
  /* ===================================================================== */
  if (mode === 'carradio') {
    return (
      <div className={isFullscreen ? `${fsShell} bg-[#070709]` : 'space-y-4'}>
        <div
          className={`bg-gradient-to-b from-[#141418] via-[#0c0c10] to-[#070709] ${
            isFullscreen
              ? 'max-w-5xl w-full mx-auto my-auto rounded-3xl border-2 border-amber-500/45 p-4 sm:p-10 shadow-[0_22px_60px_rgba(0,0,0,0.85)]'
              : 'rounded-3xl border-2 border-amber-500/40 p-4 sm:p-6 shadow-[0_22px_60px_rgba(0,0,0,0.85)]'
          }`}
        >
          <div className="flex flex-col md:flex-row items-center gap-4 sm:gap-6">
            {/* Left Rotary Volume / Power Knob */}
            <button
              type="button"
              onClick={() => {
                playMechanicalClick(false);
                onPlayItem(featuredTrack);
              }}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-zinc-700 via-zinc-900 to-black border-2 border-amber-400/50 shadow-[0_0_20px_rgba(245,158,11,0.2)] flex flex-col items-center justify-center text-amber-300 flex-shrink-0 active:scale-95 transition"
              title="Play / Pause"
            >
              <Volume2 className="w-5 h-5" />
              <span className="text-[8px] font-mono font-bold mt-0.5">{isFeaturedPlaying ? 'ON' : 'PWR'}</span>
            </button>

            {/* Center Glowing Night-Drive Amber Matrix Display */}
            <div className="flex-1 w-full min-w-0 rounded-2xl bg-[#1a0d02] border-2 border-amber-500/55 shadow-[inset_0_0_30px_rgba(245,158,11,0.22)] p-3.5 sm:p-4 font-mono space-y-2">
              <div className="flex items-center justify-between text-[10px] text-amber-400/90 tracking-widest">
                <span className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>BLAUPUNKT · RDS STEREO · FM {(88.5 + safeIdx * 1.4).toFixed(1)} MHz</span>
                </span>
                <span className="font-bold text-amber-300">{formatDeckTime(livePosition)}</span>
              </div>

              <div className="flex items-center gap-3">
                {featuredCover && (
                  <img
                    src={featuredCover}
                    alt={featuredTrack.title}
                    className="w-11 h-11 rounded-lg object-cover border border-amber-400/40 flex-shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="text-base sm:text-xl font-black text-amber-200 tracking-wider uppercase truncate drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]">
                    {featuredTrack.title}
                  </h3>
                  <p className="text-xs text-amber-400/85 uppercase tracking-wide truncate">
                    {featuredTrack.artist}
                  </p>
                </div>
              </div>

              {/* Frequency Scale / Scrub Bar */}
              <div
                onClick={(e) => {
                  if (!isFeaturedCurrent || liveDuration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  playMechanicalClick(false);
                  onSeekTo(ratio * liveDuration);
                }}
                className="h-1.5 rounded-full bg-amber-950 border border-amber-500/35 overflow-hidden cursor-pointer"
              >
                <div
                  className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-200"
                  style={{ width: `${liveProgressPct}%` }}
                />
              </div>
            </div>

            {/* Right Seek Rocker */}
            <div className="flex md:flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick(false);
                  onStepActive(-1);
                }}
                className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold"
                aria-label="Vorheriger Sender"
              >
                ◀ SEEK
              </button>
              <button
                type="button"
                onClick={() => {
                  playMechanicalClick(false);
                  onStepActive(1);
                }}
                className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold"
                aria-label="Nächster Sender"
              >
                SEEK ▶
              </button>
            </div>
          </div>

          {/* 6 Rubberized Station Preset Keys */}
          <div className="mt-4 grid grid-cols-3 sm:grid-cols-6 gap-2">
            {items.slice(0, 6).map((item, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={`${item.track.id}-${idx}`}
                  type="button"
                  onClick={() => {
                    playMechanicalClick(false);
                    onSelectIndex(idx, true);
                  }}
                  className={`px-2 py-2 rounded-lg font-mono text-left border transition ${
                    active
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                      : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-700 text-zinc-400'
                  }`}
                >
                  <span className="block text-[9px] font-black text-amber-400">CH {idx + 1}</span>
                  <span className="block text-[10px] truncate">{item.track.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  /* ===================================================================== */
  /* 6. JUKEBOX-TITELSTREIFEN (WURLITZER / ROCK-OLA NEON CLASSIC)          */
  /* ===================================================================== */
  const stripCode = (idx: number) => `${String.fromCharCode(65 + Math.floor(idx / 4))}${(idx % 4) + 1}`;
  return (
    <div className={isFullscreen ? 'w-full flex-1 flex flex-col' : 'space-y-4'}>
      <div
        className={`relative overflow-hidden bg-gradient-to-b from-[#2b0b18] via-[#180712] to-[#0f0610] ${
          isFullscreen
            ? fsShell
            : 'rounded-[28px] border-[3px] border-amber-300/70 p-4 sm:p-6 shadow-[0_0_40px_rgba(236,72,153,0.35),inset_0_0_30px_rgba(245,158,11,0.2)]'
        }`}
      >
        {/* Neon Chrome Arch Header */}
        <div className="text-center pb-3 mb-4 border-b border-amber-400/35">
          <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-gradient-to-r from-rose-600 via-amber-500 to-rose-600 text-slate-950 font-black text-[11px] uppercase tracking-[0.22em] shadow-[0_0_20px_rgba(245,158,11,0.5)]">
            <span>★ WURLITZER 1015 · JUKEBOX ★</span>
          </div>
          <p className="text-[11px] font-mono text-amber-200/80 mt-1.5">
            NOW SPINNING: <span className="font-bold text-white">{stripCode(safeIdx)}</span> · {featuredTrack.title} — {featuredTrack.artist}
          </p>
        </div>

        {/* Classic Red & Cream Paper Title Strips Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {items.slice(0, 12).map((item, idx) => {
            const tr = item.track;
            const isSelected = idx === safeIdx;
            const isPlayingThis = isSelected && isFeaturedPlaying;
            return (
              <button
                key={`${tr.id}-${idx}`}
                type="button"
                onClick={() => {
                  playJukeboxClunkSound();
                  onSelectIndex(idx, true);
                }}
                className={`group relative rounded-lg overflow-hidden border-2 text-left transition transform active:scale-[0.98] ${
                  isSelected
                    ? 'border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.55)] scale-[1.01]'
                    : 'border-amber-900/60 hover:border-amber-400/70'
                }`}
              >
                {/* Authentic Cream + Crimson Title Strip */}
                <div className="bg-[#fbf3de] text-slate-900 flex items-stretch">
                  <div
                    className={`w-10 flex-shrink-0 flex flex-col items-center justify-center font-mono font-black text-xs border-r-2 border-rose-700/50 ${
                      isSelected ? 'bg-rose-600 text-white' : 'bg-rose-700/90 text-amber-100'
                    }`}
                  >
                    <span>{stripCode(idx)}</span>
                    {isPlayingThis && <span className="text-[8px] animate-pulse">▶</span>}
                  </div>
                  <div className="flex-1 min-w-0 px-2.5 py-1.5">
                    <p className="text-xs font-black text-rose-950 truncate leading-tight">{tr.title}</p>
                    <div className="h-[1px] bg-rose-700/35 my-0.5" />
                    <p className="text-[10px] font-bold text-slate-700 truncate">{tr.artist}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Jukebox Bottom Transport Bar */}
        <div className="mt-4 flex items-center justify-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              playJukeboxClunkSound();
              onStepActive(-1);
            }}
            className="px-3 py-2 rounded-xl bg-rose-950/90 hover:bg-rose-900 border border-amber-400/45 text-amber-200 text-xs font-mono font-bold"
          >
            ◀ PREV
          </button>
          <button
            type="button"
            onClick={() => {
              playJukeboxClunkSound();
              onPlayItem(featuredTrack);
            }}
            className="px-6 py-2 rounded-xl bg-gradient-to-r from-amber-400 via-rose-500 to-amber-400 text-slate-950 text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_24px_rgba(245,158,11,0.45)]"
          >
            {isFeaturedPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isFeaturedPlaying ? 'PAUSE' : `PLAY ${stripCode(safeIdx)}`}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playJukeboxClunkSound();
              onStepActive(1);
            }}
            className="px-3 py-2 rounded-xl bg-rose-950/90 hover:bg-rose-900 border border-amber-400/45 text-amber-200 text-xs font-mono font-bold"
          >
            NEXT ▶
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(featuredTrack.id)}
            className={`p-2 rounded-xl border transition ${
              isFeaturedFav ? 'bg-pink-500/25 border-pink-400/70 text-pink-300' : 'bg-white/5 border-white/15 text-slate-300'
            }`}
            aria-label="Favorit umschalten"
          >
            <Heart className={`w-4 h-4 ${isFeaturedFav ? 'fill-current' : ''}`} />
          </button>
          {onDislikeFeatured && (
            <button
              type="button"
              onClick={onDislikeFeatured}
              className={`p-2 rounded-xl border transition ${
                isFeaturedDisliked ? 'bg-rose-500/25 border-rose-400/70 text-rose-300' : 'bg-white/5 border-white/15 text-slate-400 hover:text-rose-300'
              }`}
              title={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Gefällt mir nicht (überspringen)'}
              aria-label={isFeaturedDisliked ? 'Dislike zurücknehmen' : 'Dislike geben'}
            >
              <ThumbsDown className={`w-4 h-4 ${isFeaturedDisliked ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
