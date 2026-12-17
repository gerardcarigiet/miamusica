'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { Radio, Volume2, VolumeX, Play, Pause, Maximize2, WifiOff, Clock, Disc3 } from 'lucide-react';

interface NowPlayingTrack {
  id?: number;
  title: string;
  artist: string;
  album?: string;
  cover_path?: string | null;
}

interface NowPlayingResponse {
  station_id: number;
  station_name: string;
  listener_count: number;
  now_playing: NowPlayingTrack | null;
  upcoming: NowPlayingTrack[];
}

interface SignageSlide {
  title: string;
  body?: string;
  image_url?: string;
  duration_sec?: number;
}

interface SignageFeedPayload {
  slides?: SignageSlide[];
  ticker?: string;
  qr_url?: string;
  qr_label?: string;
  brand?: string;
}

function resolveTokenCoverUrl(
  coverPath: string | null | undefined,
  stationId: string,
  token: string
): string | null {
  if (!coverPath) return null;
  if (coverPath.startsWith('http://') || coverPath.startsWith('https://')) {
    return coverPath;
  }
  const cleanName = coverPath.split('/').pop();
  if (!cleanName || !stationId) return null;
  const tok = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/custom-radios/${encodeURIComponent(stationId)}/cover/${encodeURIComponent(cleanName)}${tok}`;
}

function SignageView() {
  const searchParams = useSearchParams();

  const stationId = (searchParams.get('station') || '').trim();
  const token = (searchParams.get('token') || '').trim();
  const feedUrl = (searchParams.get('feed') || '').trim();
  const urlTitle = (searchParams.get('title') || '').trim();
  const urlSubtitle = (searchParams.get('subtitle') || '').trim();
  const urlQr = (searchParams.get('qr') || '').trim();
  const urlQrLabel = (searchParams.get('qrLabel') || '').trim();
  const urlTicker = (searchParams.get('ticker') || '').trim();
  const showClock = searchParams.get('clock') === '1' || searchParams.get('clock') === 'true';

  const [stationName, setStationName] = useState<string>('MiaMusica 24/7');
  const [nowPlaying, setNowPlaying] = useState<NowPlayingTrack | null>(null);
  const [upcoming, setUpcoming] = useState<NowPlayingTrack[]>([]);
  const [feedData, setFeedData] = useState<SignageFeedPayload | null>(null);
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [needsGesture, setNeedsGesture] = useState<boolean>(false);
  const [streamStatus, setStreamStatus] = useState<'idle' | 'live' | 'reconnecting' | 'offline'>('idle');

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [pixelShift, setPixelShift] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const retryCountRef = useRef<number>(0);
  const retryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const wantPlayingRef = useRef<boolean>(Boolean(stationId));

  const streamBaseUrl = useMemo(() => {
    if (!stationId) return '';
    const tok = token ? `?token=${encodeURIComponent(token)}` : '';
    return `/api/custom-radios/${encodeURIComponent(stationId)}/stream.mp3${tok}`;
  }, [stationId, token]);

  const effectiveSlides = useMemo<SignageSlide[]>(() => {
    if (feedData?.slides && feedData.slides.length > 0) {
      return feedData.slides;
    }
    if (urlTitle || urlSubtitle) {
      return [{ title: urlTitle || stationName, body: urlSubtitle, duration_sec: 15 }];
    }
    return [];
  }, [feedData, urlTitle, urlSubtitle, stationName]);

  const effectiveQrUrl = feedData?.qr_url || urlQr;
  const effectiveQrLabel = feedData?.qr_label || urlQrLabel || 'Scannen für Infos';
  const effectiveTicker = feedData?.ticker || urlTicker;
  const hasContentStage = effectiveSlides.length > 0 || Boolean(effectiveQrUrl);

  // Page title
  useEffect(() => {
    document.title = `${stationName} · Digital Signage`;
  }, [stationName]);

  // Subtle burn-in protection pixel shift every 3 minutes
  useEffect(() => {
    const offsets = [
      { x: 0, y: 0 },
      { x: 3, y: 2 },
      { x: -3, y: 2 },
      { x: -2, y: -3 },
      { x: 2, y: -2 },
    ];
    let idx = 0;
    const iv = window.setInterval(() => {
      idx = (idx + 1) % offsets.length;
      setPixelShift(offsets[idx]);
    }, 180000);
    return () => window.clearInterval(iv);
  }, []);

  // Clock tick
  useEffect(() => {
    if (!showClock) return;
    const iv = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(iv);
  }, [showClock]);

  // Generate QR code data URL whenever QR target changes
  useEffect(() => {
    if (!effectiveQrUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(effectiveQrUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveQrUrl]);

  // Poll 24/7 radio Now-Playing metadata every 10s
  useEffect(() => {
    if (!stationId) return;
    let cancelled = false;
    const tok = token ? `?token=${encodeURIComponent(token)}` : '';
    const endpoint = `/api/custom-radios/${encodeURIComponent(stationId)}/now-playing${tok}`;

    const fetchNowPlaying = async () => {
      try {
        const res = await fetch(endpoint, { credentials: 'include', cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data: NowPlayingResponse = await res.json();
        if (cancelled) return;
        if (data.station_name) setStationName(data.station_name);
        setNowPlaying(data.now_playing || null);
        setUpcoming(Array.isArray(data.upcoming) ? data.upcoming : []);
      } catch {
        // retry on next interval
      }
    };

    fetchNowPlaying();
    const iv = window.setInterval(fetchNowPlaying, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
  }, [stationId, token]);

  // Poll optional external JSON feed every 30s (e.g. Project Messenger)
  useEffect(() => {
    if (!feedUrl) {
      setFeedData(null);
      return;
    }
    let cancelled = false;

    const fetchFeed = async () => {
      try {
        const res = await fetch(feedUrl, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const json: SignageFeedPayload = await res.json();
        if (!cancelled && json && typeof json === 'object') {
          setFeedData(json);
        }
      } catch {
        // keep previous slides on transient error
      }
    };

    fetchFeed();
    const iv = window.setInterval(fetchFeed, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
  }, [feedUrl]);

  // Rotate slides automatically
  useEffect(() => {
    if (effectiveSlides.length <= 1) {
      setSlideIndex(0);
      return;
    }
    const safeIdx = slideIndex % effectiveSlides.length;
    const durSec = Math.max(4, Math.min(120, Number(effectiveSlides[safeIdx]?.duration_sec) || 12));
    const timer = window.setTimeout(() => {
      setSlideIndex((prev) => (prev + 1) % effectiveSlides.length);
    }, durSec * 1000);
    return () => window.clearTimeout(timer);
  }, [effectiveSlides, slideIndex]);

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const connectAndPlay = useCallback(
    (freshBust = true) => {
      const el = audioRef.current;
      if (!el || !streamBaseUrl) return;
      wantPlayingRef.current = true;

      if (freshBust) {
        const sep = streamBaseUrl.includes('?') ? '&' : '?';
        el.src = `${streamBaseUrl}${sep}_t=${Date.now()}`;
        el.load();
      }

      el.play()
        .then(() => {
          retryCountRef.current = 0;
          setIsPlaying(true);
          setNeedsGesture(false);
          setStreamStatus('live');
        })
        .catch((err: any) => {
          if (err?.name === 'AbortError') return;
          if (err?.name === 'NotAllowedError') {
            setNeedsGesture(true);
            setIsPlaying(false);
            setStreamStatus('idle');
            return;
          }
          setStreamStatus('reconnecting');
          scheduleReconnect();
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [streamBaseUrl]
  );

  const scheduleReconnect = useCallback(() => {
    if (!wantPlayingRef.current || !streamBaseUrl) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStreamStatus('offline');
      return;
    }
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
    }
    const backoff = [1000, 2000, 4000, 8000, 15000, 30000];
    const delayMs = backoff[Math.min(retryCountRef.current, backoff.length - 1)];
    retryCountRef.current += 1;
    setStreamStatus('reconnecting');

    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      connectAndPlay(true);
    }, delayMs);
  }, [connectAndPlay, streamBaseUrl]);

  // Auto-start stream when station is configured
  useEffect(() => {
    if (!streamBaseUrl) return;
    connectAndPlay(true);

    const handleOnline = () => {
      retryCountRef.current = 0;
      if (wantPlayingRef.current) connectAndPlay(true);
    };
    const handleOffline = () => {
      setStreamStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      clearTimers();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [streamBaseUrl, connectAndPlay, clearTimers]);

  // Support Fire TV / keyboard OK / Space to start audio if autoplay was blocked
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        if (needsGesture && streamBaseUrl) {
          e.preventDefault();
          connectAndPlay(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [needsGesture, streamBaseUrl, connectAndPlay]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !streamBaseUrl) return;
    if (isPlaying) {
      wantPlayingRef.current = false;
      clearTimers();
      el.pause();
      setIsPlaying(false);
      setStreamStatus('idle');
    } else {
      connectAndPlay(true);
    }
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    const next = !isMuted;
    el.muted = next;
    setIsMuted(next);
  };

  const requestFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const coverUrl = resolveTokenCoverUrl(nowPlaying?.cover_path, stationId, token);
  const currentSlide = effectiveSlides.length > 0 ? effectiveSlides[slideIndex % effectiveSlides.length] : null;
  const nextUp = upcoming[0] || null;

  // Empty / setup helper view when no station or content parameters were provided
  if (!stationId && !hasContentStage) {
    return (
      <main className="min-h-screen bg-[#070913] text-slate-100 flex items-center justify-center p-6 font-sans">
        <div className="max-w-xl w-full rounded-3xl bg-slate-900/90 border border-slate-700/70 p-8 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-rose-500 to-cyan-500 flex items-center justify-center">
              <Radio className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">MiaMusica Digital Signage</h1>
              <p className="text-xs text-slate-400">24/7-Radio &amp; Display-Modus für Desktop, TV &amp; Fire TV Stick</p>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Öffne diese Seite mit dem Signage-Link eines 24/7-Senders aus MiaMusica (Button{' '}
            <span className="text-cyan-300 font-semibold">„Signage-Link“</span> bei deinen eigenen 24/7-Sendern).
          </p>

          <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 text-xs font-mono text-cyan-200 break-all space-y-2">
            <div>/signage?station=1&amp;token=DEIN_TOKEN</div>
            <div className="text-slate-400">
              Optional: &amp;clock=1 &amp;title=Willkommen &amp;subtitle=Info &amp;qr=https://... &amp;feed=https://.../signage.json
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen w-screen overflow-hidden bg-[#060812] text-slate-100 relative select-none font-sans">
      {/* Subtle static ambient backdrop (pure CSS — zero WebGL load for TV sticks) */}
      <div
        className="pointer-events-none fixed inset-0 opacity-35"
        style={{
          background:
            'radial-gradient(circle at 18% 20%, rgba(244,63,94,0.28), transparent 48%), radial-gradient(circle at 82% 78%, rgba(6,182,212,0.24), transparent 50%)',
        }}
      />

      {/* Hidden resilient HTML5 audio element */}
      {streamBaseUrl && (
        <audio
          ref={audioRef}
          playsInline
          onPlaying={() => {
            retryCountRef.current = 0;
            clearTimers();
            setIsPlaying(true);
            setNeedsGesture(false);
            setStreamStatus('live');
          }}
          onError={() => scheduleReconnect()}
          onEnded={() => {
            if (wantPlayingRef.current) scheduleReconnect();
          }}
          onStalled={() => {
            if (!wantPlayingRef.current) return;
            if (stallTimerRef.current !== null) window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = window.setTimeout(() => {
              stallTimerRef.current = null;
              if (wantPlayingRef.current) scheduleReconnect();
            }, 6000);
          }}
        />
      )}

      {/* Main container with subtle pixel-shift against burn-in */}
      <div
        className="relative z-10 min-h-screen flex flex-col justify-between p-5 sm:p-8 lg:p-10 gap-6 transition-transform duration-1000 ease-out"
        style={{ transform: `translate3d(${pixelShift.x}px, ${pixelShift.y}px, 0)` }}
      >
        {/* Top bar: Brand / Station + optional Clock + subtle Fullscreen control */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs sm:text-sm font-bold tracking-wide uppercase">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  streamStatus === 'live'
                    ? 'bg-emerald-400 animate-pulse'
                    : streamStatus === 'reconnecting'
                      ? 'bg-amber-400 animate-ping'
                      : streamStatus === 'offline'
                        ? 'bg-rose-500'
                        : 'bg-slate-400'
                }`}
              />
              <span>{feedData?.brand || stationName}</span>
            </span>

            {streamStatus === 'reconnecting' && (
              <span className="text-xs text-amber-300 font-medium">Verbinde neu…</span>
            )}
            {streamStatus === 'offline' && (
              <span className="inline-flex items-center gap-1.5 text-xs text-rose-300 font-medium">
                <WifiOff className="w-3.5 h-3.5" />
                Netzwerk getrennt
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {showClock && (
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-900/70 border border-slate-700/60 text-right">
                <Clock className="w-4 h-4 text-cyan-300 hidden sm:block" />
                <div className="leading-tight">
                  <div className="text-base sm:text-xl font-bold tabular-nums text-white">
                    {nowClock.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div className="text-[10px] sm:text-xs text-slate-400">
                    {nowClock.toLocaleDateString('de-CH', { weekday: 'short', day: '2-digit', month: 'short' })}
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={requestFullscreen}
              className="p-2 rounded-xl bg-slate-900/60 hover:bg-slate-800/80 border border-slate-700/60 text-slate-300 hover:text-white transition opacity-60 hover:opacity-100"
              title="Vollbild umschalten"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Center stage: either Content+QR stage OR pure 24/7 Music stage */}
        {hasContentStage ? (
          <section className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center min-h-0">
            <div
              className={`${
                qrDataUrl ? 'lg:col-span-8' : 'lg:col-span-12'
              } h-full flex flex-col justify-center rounded-3xl bg-slate-900/65 border border-slate-700/50 p-7 sm:p-10 lg:p-12 shadow-2xl backdrop-blur-md`}
            >
              {currentSlide ? (
                <div className="space-y-5">
                  {currentSlide.image_url && (
                    <img
                      src={currentSlide.image_url}
                      alt={currentSlide.title}
                      className="max-h-[42vh] w-full object-cover rounded-2xl border border-slate-700/60"
                    />
                  )}
                  <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-tight">
                    {currentSlide.title}
                  </h1>
                  {currentSlide.body && (
                    <p className="text-lg sm:text-2xl text-slate-300 leading-relaxed whitespace-pre-line">
                      {currentSlide.body}
                    </p>
                  )}
                  {effectiveSlides.length > 1 && (
                    <div className="flex items-center gap-2 pt-3">
                      {effectiveSlides.map((_, i) => (
                        <span
                          key={i}
                          className={`h-1.5 rounded-full transition-all ${
                            i === slideIndex % effectiveSlides.length
                              ? 'w-8 bg-cyan-400'
                              : 'w-2 bg-slate-600'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center space-y-2">
                  <h1 className="text-3xl sm:text-5xl font-extrabold text-white">{stationName}</h1>
                  <p className="text-slate-400 text-lg">24/7 Live-Radio</p>
                </div>
              )}
            </div>

            {qrDataUrl && (
              <aside className="lg:col-span-4 flex flex-col items-center justify-center rounded-3xl bg-slate-900/65 border border-slate-700/50 p-6 sm:p-8 shadow-2xl backdrop-blur-md text-center gap-4">
                <div className="p-3 rounded-2xl bg-white shadow-lg">
                  <img src={qrDataUrl} alt="QR Code" className="w-40 h-40 sm:w-52 sm:h-52 object-contain" />
                </div>
                <p className="text-sm sm:text-base font-semibold text-slate-200">{effectiveQrLabel}</p>
              </aside>
            )}
          </section>
        ) : (
          /* Pure 24/7 Music Signage Stage (Responsive 16:9 & Portrait) */
          <section className="flex-1 flex flex-col lg:flex-row items-center justify-center gap-8 lg:gap-14 px-2">
            <div className="w-56 h-56 sm:w-72 sm:h-72 lg:w-96 lg:h-96 rounded-3xl overflow-hidden bg-slate-900 border border-slate-700/60 shadow-[0_24px_80px_rgba(0,0,0,0.65)] flex items-center justify-center flex-shrink-0">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={nowPlaying?.title || stationName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Disc3 className="w-24 h-24 text-cyan-400/70" />
              )}
            </div>

            <div className="text-center lg:text-left max-w-2xl space-y-4">
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm uppercase tracking-[0.2em] text-cyan-300 font-bold">
                <Radio className="w-4 h-4" />
                <span>Jetzt läuft · 24/7 Live</span>
              </div>
              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white leading-tight break-words">
                {nowPlaying?.title || stationName}
              </h1>
              <p className="text-xl sm:text-3xl text-slate-300 font-medium">
                {nowPlaying?.artist || 'MiaMusica 24/7 Live-Radio'}
              </p>
              {nextUp && (
                <div className="pt-4">
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/75 border border-slate-700/60 text-sm sm:text-base text-slate-300">
                    <span className="text-slate-500 font-semibold uppercase text-xs">Als Nächstes:</span>
                    <span className="font-semibold text-white">{nextUp.title}</span>
                    <span className="text-slate-400">— {nextUp.artist}</span>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Bottom Mini-Player Bar (always shown when a station is active) */}
        {stationId && (
          <footer className="space-y-3">
            <div className="rounded-2xl sm:rounded-3xl bg-slate-900/80 border border-slate-700/60 px-4 py-3 sm:px-6 sm:py-4 backdrop-blur-md shadow-xl flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-slate-800 border border-slate-700/60 flex items-center justify-center flex-shrink-0">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={nowPlaying?.title || stationName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Radio className="w-6 h-6 text-cyan-400" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-[10px] font-bold text-rose-300 uppercase flex-shrink-0">
                      24/7 LIVE
                    </span>
                    <span className="text-sm sm:text-lg font-bold text-white truncate">
                      {nowPlaying?.title || stationName}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300 truncate">
                    {nowPlaying?.artist || 'MiaMusica Live-Radio'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4 flex-shrink-0">
                {nextUp && hasContentStage && (
                  <div className="hidden md:block text-right max-w-xs">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Als Nächstes
                    </div>
                    <div className="text-xs sm:text-sm text-slate-200 font-medium truncate">
                      {nextUp.title} — {nextUp.artist}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-r from-rose-500 to-cyan-500 hover:brightness-110 text-white flex items-center justify-center shadow-lg transition"
                    title={isPlaying ? 'Pausieren' : 'Abspielen'}
                  >
                    {isPlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="w-10 h-10 rounded-full bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center transition"
                    title={isMuted ? 'Ton einschalten' : 'Stumm schalten'}
                  >
                    {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {effectiveTicker && (
              <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-4 py-2 text-xs sm:text-sm text-cyan-200 font-medium truncate">
                {effectiveTicker}
              </div>
            )}
          </footer>
        )}
      </div>

      {/* Autoplay-blocked overlay (friendly 1-click / Fire TV OK button prompt) */}
      {needsGesture && streamBaseUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-6">
          <button
            type="button"
            onClick={() => connectAndPlay(true)}
            className="px-8 py-5 rounded-3xl bg-gradient-to-r from-rose-600 via-pink-600 to-cyan-600 hover:brightness-110 text-white font-bold text-lg sm:text-2xl shadow-2xl flex items-center gap-4 transition"
          >
            <Play className="w-7 h-7 fill-current" />
            <span>24/7 Signage-Audio starten</span>
          </button>
        </div>
      )}
    </main>
  );
}

export default function SignagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#060812] text-slate-300 flex items-center justify-center">
          <span className="text-sm">Lade Signage-Ansicht…</span>
        </main>
      }
    >
      <SignageView />
    </Suspense>
  );
}
