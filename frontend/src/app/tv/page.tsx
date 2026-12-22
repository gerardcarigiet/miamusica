'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Disc3,
  Music,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Tv,
  Unlink,
  Volume2,
  Wifi,
  Sparkles,
} from 'lucide-react';

const TV_STORAGE_KEY = 'miamusica_tv_device_v1';

interface TvTrack {
  id: number;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  cover_filename?: string | null;
}

interface PairedDevice {
  deviceToken: string;
  deviceId: number;
  name: string;
}

interface PairingSession {
  code: string;
  displayCode: string;
  pollSecret: string;
  qrDataUrl: string;
}

type TvVisualTheme = 'cover' | 'fireplace' | 'orbit' | 'aurora' | 'synthwave';

function loadPairedDevice(): PairedDevice | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(TV_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.deviceToken && typeof parsed.deviceToken === 'string') {
      return {
        deviceToken: parsed.deviceToken,
        deviceId: Number(parsed.deviceId || 0),
        name: String(parsed.name || 'Wohnzimmer TV'),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export default function TvReceiverPage() {
  const [paired, setPaired] = useState<PairedDevice | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [pairing, setPairing] = useState<PairingSession | null>(null);
  const [pairingError, setPairingError] = useState<string>('');

  // Playback state
  const [queue, setQueue] = useState<TvTrack[]>([]);
  const [queueIdx, setQueueIdx] = useState(0);
  const [playlistLabel, setPlaylistLabel] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [visual, setVisual] = useState<TvVisualTheme>('cover');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [clockText, setClockText] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastCommandSeqRef = useRef<number>(0);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef({
    isPlaying: false,
    trackId: null as number | null,
    title: '',
    artist: '',
    visual: 'cover' as TvVisualTheme,
    volume: 0.85,
  });

  const currentTrack = queue[queueIdx] || null;

  useEffect(() => {
    stateRef.current = {
      isPlaying,
      trackId: currentTrack?.id ?? null,
      title: currentTrack?.title ?? '',
      artist: currentTrack?.artist ?? '',
      visual,
      volume,
    };
  }, [isPlaying, currentTrack, visual, volume]);

  // Clock for standby / ambient header
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 15000);
    return () => clearInterval(id);
  }, []);

  // Load saved pairing token on mount
  useEffect(() => {
    setPaired(loadPairedDevice());
    setHydrated(true);
  }, []);

  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => {
      setHudVisible(false);
    }, 6000);
  }, []);

  const startPairing = useCallback(async () => {
    setPairingError('');
    try {
      const res = await fetch('/api/tv/register', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const pairUrl = `${origin}/?pair_tv=${encodeURIComponent(data.code)}`;
      const qrDataUrl = await QRCode.toDataURL(pairUrl, {
        width: 340,
        margin: 2,
        color: { dark: '#0b0616', light: '#ffffff' },
      });
      setPairing({
        code: data.code,
        displayCode: data.display_code || data.code,
        pollSecret: data.poll_secret,
        qrDataUrl,
      });
    } catch {
      setPairingError('Verbindung zum MiaMusica-Server fehlgeschlagen. Bitte prüfen.');
    }
  }, []);

  // Start pairing automatically when unpaired
  useEffect(() => {
    if (!hydrated || paired) return;
    startPairing();
  }, [hydrated, paired, startPairing]);

  // Poll until phone pairs this TV
  useEffect(() => {
    if (!pairing || paired) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/tv/poll?code=${encodeURIComponent(pairing.code)}&secret=${encodeURIComponent(pairing.pollSecret)}`
        );
        if (cancelled) return;
        if (res.status === 410 || res.status === 404) {
          startPairing();
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === 'paired' && data.device_token) {
          const nextDevice: PairedDevice = {
            deviceToken: data.device_token,
            deviceId: data.device_id || 0,
            name: data.name || 'Wohnzimmer TV',
          };
          try {
            localStorage.setItem(TV_STORAGE_KEY, JSON.stringify(nextDevice));
          } catch {
            // ignore
          }
          lastCommandSeqRef.current = 0;
          setPaired(nextDevice);
          setPairing(null);
        }
      } catch {
        // transient network error, retry next tick
      }
    };
    const timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pairing, paired, startPairing]);

  const unpairLocal = useCallback(() => {
    try {
      localStorage.removeItem(TV_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setQueue([]);
    setQueueIdx(0);
    setIsPlaying(false);
    setPaired(null);
  }, []);

  const attemptPlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio
      .play()
      .then(() => {
        setNeedsGesture(false);
        setIsPlaying(true);
      })
      .catch(() => {
        setNeedsGesture(true);
        setIsPlaying(false);
      });
  }, []);

  // Load & play whenever currentTrack changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !paired || !currentTrack) return;
    const src = `/api/tv/stream/${currentTrack.id}?tv_token=${encodeURIComponent(paired.deviceToken)}`;
    if (audio.getAttribute('data-track-id') !== String(currentTrack.id)) {
      audio.setAttribute('data-track-id', String(currentTrack.id));
      audio.src = src;
      audio.volume = volume;
      audio.load();
      attemptPlay();
    }
  }, [currentTrack, paired, volume, attemptPlay]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  const playNext = useCallback(() => {
    setQueueIdx((idx) => (queue.length > 0 ? (idx + 1) % queue.length : 0));
  }, [queue.length]);

  const playPrev = useCallback(() => {
    setQueueIdx((idx) => (queue.length > 0 ? (idx - 1 + queue.length) % queue.length : 0));
  }, [queue.length]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      attemptPlay();
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, attemptPlay]);

  const handleIncomingCommand = useCallback(
    (cmd: any) => {
      if (!cmd || !cmd.action) return;
      wakeHud();
      switch (cmd.action) {
        case 'play_playlist':
        case 'play_tracks': {
          const tracks: TvTrack[] = Array.isArray(cmd.tracks) ? cmd.tracks : [];
          if (tracks.length > 0) {
            const startIdx = Math.max(0, Math.min(Number(cmd.start_index || 0), tracks.length - 1));
            if (audioRef.current) {
              audioRef.current.removeAttribute('data-track-id');
            }
            setPlaylistLabel(cmd.playlist_name || '');
            setQueue(tracks);
            setQueueIdx(startIdx);
          }
          break;
        }
        case 'play':
          attemptPlay();
          break;
        case 'pause':
          audioRef.current?.pause();
          setIsPlaying(false);
          break;
        case 'toggle_play':
          togglePlay();
          break;
        case 'next':
          playNext();
          break;
        case 'prev':
          playPrev();
          break;
        case 'set_volume':
          if (typeof cmd.volume === 'number') {
            setVolume(Math.max(0, Math.min(1, cmd.volume)));
          }
          break;
        case 'set_visual':
          if (typeof cmd.visual === 'string') {
            const allowed: TvVisualTheme[] = ['cover', 'fireplace', 'orbit', 'aurora', 'synthwave'];
            setVisual(allowed.includes(cmd.visual as TvVisualTheme) ? (cmd.visual as TvVisualTheme) : 'cover');
          }
          break;
      }
    },
    [wakeHud, attemptPlay, togglePlay, playNext, playPrev]
  );

  // Heartbeat loop every 2s to report TV state & receive remote commands
  useEffect(() => {
    if (!paired) return;
    let cancelled = false;
    const beat = async () => {
      try {
        const st = stateRef.current;
        const res = await fetch('/api/tv/heartbeat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-TV-Token': paired.deviceToken,
          },
          body: JSON.stringify({
            last_command_seq: lastCommandSeqRef.current,
            is_playing: st.isPlaying,
            track_id: st.trackId,
            title: st.title,
            artist: st.artist,
            visual: st.visual,
            volume: st.volume,
          }),
        });
        if (cancelled) return;
        if (res.status === 401) {
          unpairLocal();
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data.command_seq === 'number' && data.command_seq > lastCommandSeqRef.current) {
          lastCommandSeqRef.current = data.command_seq;
          if (data.command) {
            handleIncomingCommand(data.command);
          }
        }
      } catch {
        // ignore transient errors
      }
    };
    beat();
    const timer = setInterval(beat, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [paired, unpairLocal, handleIncomingCommand]);

  // Fire TV Remote / D-Pad controls
  useEffect(() => {
    if (!paired) return;
    const onKeyDown = (e: KeyboardEvent) => {
      wakeHud();
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'OK' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        if (needsGesture) {
          attemptPlay();
        } else {
          togglePlay();
        }
      } else if (e.key === 'ArrowRight' || e.key === 'MediaTrackNext') {
        e.preventDefault();
        playNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        playPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paired, wakeHud, needsGesture, attemptPlay, togglePlay, playNext, playPrev]);

  const coverUrl =
    paired && currentTrack?.cover_filename
      ? `/api/tv/cover/${encodeURIComponent(currentTrack.cover_filename)}?tv_token=${encodeURIComponent(paired.deviceToken)}`
      : null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  // -------------------------------------------------------------------------
  // UNPAIRED VIEW: OptiSigns-style Pairing Code + QR Code
  // -------------------------------------------------------------------------
  if (!hydrated) {
    return <div className="min-h-screen bg-[#07040e]" />;
  }

  if (!paired) {
    return (
      <div className="min-h-screen w-full bg-[#07040e] text-white flex items-center justify-center p-6 sm:p-12 relative overflow-hidden font-sans">
        {/* Ambient background glow */}
        <div className="pointer-events-none fixed inset-0">
          <div className="absolute -top-32 -left-32 w-[520px] h-[520px] rounded-full bg-pink-600/20 blur-[140px]" />
          <div className="absolute -bottom-32 -right-32 w-[560px] h-[560px] rounded-full bg-cyan-500/20 blur-[150px]" />
        </div>

        <div className="relative z-10 w-full max-w-5xl rounded-[32px] bg-[#0f091d]/90 border border-cyan-400/30 shadow-[0_30px_90px_rgba(0,0,0,0.8)] p-8 sm:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Branding + 6-Char Pairing Code */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex items-center gap-3.5">
              <img
                src="/icon-192.png"
                alt="MiaMusica"
                className="w-14 h-14 rounded-2xl shadow-lg border border-white/15"
              />
              <div>
                <p className="text-xs uppercase tracking-[0.25em] text-cyan-300 font-bold">
                  MiaMusica TV-Empfänger
                </p>
                <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
                  Bildschirm koppeln
                </h1>
              </div>
            </div>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Scanne den QR-Code mit deinem Handy — oder gib diesen Koppelungscode in der{' '}
              <strong className="text-white">MiaMusica App</strong> unter{' '}
              <strong className="text-cyan-300">TV verbinden</strong> ein. Danach steuerst du Musik
              &amp; Vollbild-Visuals bequem vom Sofa aus.
            </p>

            {/* Giant OptiSigns-style Code Box */}
            <div className="rounded-3xl bg-black/55 border-2 border-cyan-400/50 px-6 py-6 text-center shadow-[0_0_40px_rgba(34,211,238,0.18)]">
              <p className="text-[11px] uppercase tracking-[0.3em] text-slate-400 font-bold mb-2">
                Koppelungscode
              </p>
              <div className="text-4xl sm:text-6xl font-mono font-black tracking-[0.22em] text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-white to-pink-300">
                {pairing ? pairing.displayCode : '···-···'}
              </div>
            </div>

            {pairingError && (
              <p className="text-sm text-rose-300 font-semibold">{pairingError}</p>
            )}

            <div className="flex items-center gap-4 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                <Wifi className="w-4 h-4 animate-pulse" />
                Warte auf Koppelung...
              </span>
              <button
                type="button"
                onClick={startPairing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-bold transition focus:outline-none focus:ring-2 focus:ring-cyan-400"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Neuer Code
              </button>
            </div>
          </div>

          {/* Right: QR Code */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center gap-4">
            <div className="p-4 rounded-3xl bg-white shadow-[0_20px_60px_rgba(0,0,0,0.65)]">
              {pairing?.qrDataUrl ? (
                <img
                  src={pairing.qrDataUrl}
                  alt="TV Koppelungs-QR-Code"
                  className="w-56 h-56 sm:w-64 sm:h-64 rounded-xl"
                />
              ) : (
                <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 text-sm">
                  QR-Code wird erzeugt...
                </div>
              )}
            </div>
            <p className="text-xs text-slate-400 text-center">
              Mit Handy-Kamera scannen · kein Passwort am TV nötig
            </p>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // PAIRED VIEW: Fullscreen Visual Stage + Remote-Controlled Audio Player
  // -------------------------------------------------------------------------
  const bgGradient =
    visual === 'fireplace'
      ? 'from-[#2b0b04] via-[#1a0704] to-[#080304]'
      : visual === 'orbit'
        ? 'from-[#040b1e] via-[#061126] to-[#02040a]'
        : visual === 'aurora'
          ? 'from-[#041d24] via-[#0c102b] to-[#05040f]'
          : visual === 'synthwave'
            ? 'from-[#24062e] via-[#110624] to-[#060312]'
            : 'from-[#140924] via-[#0a0514] to-[#05030a]';

  return (
    <div
      onMouseMove={wakeHud}
      onClick={wakeHud}
      className={`min-h-screen w-full bg-gradient-to-br ${bgGradient} text-white relative overflow-hidden flex flex-col justify-between select-none font-sans`}
    >
      <audio
        ref={audioRef}
        playsInline
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={playNext}
        onPlay={() => {
          setIsPlaying(true);
          setNeedsGesture(false);
        }}
        onPause={() => setIsPlaying(false)}
      />

      {/* Ambient Blurred Cover / Visual Aura */}
      {coverUrl && (
        <div
          className="fixed inset-0 bg-cover bg-center blur-[90px] opacity-35 scale-110 transition-all duration-1000 pointer-events-none"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      {visual === 'fireplace' && (
        <div className="fixed inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-orange-600/35 via-amber-500/15 to-transparent animate-pulse pointer-events-none" />
      )}
      {visual === 'aurora' && (
        <div className="fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(45,212,191,0.28),_transparent_60%),radial-gradient(ellipse_at_bottom_right,_rgba(168,85,247,0.25),_transparent_60%)] animate-pulse pointer-events-none" />
      )}
      {visual === 'orbit' && (
        <div className="fixed inset-0 bg-[radial-gradient(circle_at_70%_35%,_rgba(56,189,248,0.26),_transparent_52%)] pointer-events-none" />
      )}
      {visual === 'synthwave' && (
        <div className="fixed inset-0 bg-[radial-gradient(circle_at_50%_65%,_rgba(236,72,153,0.3),_transparent_55%)] pointer-events-none" />
      )}

      {/* Top Status Bar (auto-fades gently) */}
      <div
        className={`relative z-20 flex items-center justify-between px-8 py-6 transition-opacity duration-500 ${
          hudVisible || !currentTrack ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center gap-2 text-xs font-bold text-cyan-200">
            <Tv className="w-4 h-4 text-cyan-400" />
            <span>{paired.name}</span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          {playlistLabel && (
            <span className="px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold text-slate-200">
              {playlistLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4">
          <span className="text-lg font-mono font-bold text-white/80">{clockText}</span>
          <button
            type="button"
            onClick={unpairLocal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/45 hover:bg-rose-500/25 border border-white/15 text-xs font-bold text-slate-300 hover:text-rose-200 transition focus:outline-none focus:ring-2 focus:ring-rose-400"
            title="TV entkoppeln"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>Entkoppeln</span>
          </button>
        </div>
      </div>

      {/* Center Stage: Now Playing Vinyl / Cover or Ready Standby */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-8 text-center">
        {currentTrack ? (
          <div className="flex flex-col md:flex-row items-center gap-10 max-w-5xl w-full justify-center">
            {/* Large Vinyl + Cover Art */}
            <div className="relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center flex-shrink-0">
              <div
                className={`absolute inset-0 rounded-full bg-gradient-to-tr from-black via-slate-900 to-slate-800 border-4 border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.85)] ${
                  isPlaying ? 'animate-[spin_10s_linear_infinite]' : ''
                }`}
              />
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={currentTrack.title}
                  className="relative z-10 w-52 h-52 sm:w-64 sm:h-64 rounded-2xl object-cover shadow-2xl border border-white/20"
                />
              ) : (
                <div className="relative z-10 w-48 h-48 rounded-full bg-gradient-to-br from-pink-600 to-cyan-500 flex items-center justify-center">
                  <Music className="w-20 h-20 text-white" />
                </div>
              )}
            </div>

            {/* Track Typography (readable from 3-4m TV distance) */}
            <div className="text-center md:text-left space-y-3 max-w-xl min-w-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs uppercase tracking-widest text-cyan-200 font-bold">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                {isPlaying ? 'Läuft auf diesem TV' : 'Pausiert'}
              </span>
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight line-clamp-2">
                {currentTrack.title}
              </h1>
              <p className="text-xl sm:text-2xl font-semibold text-pink-300/95 truncate">
                {currentTrack.artist}
              </p>
              {currentTrack.album && (
                <p className="text-sm sm:text-base text-slate-400 truncate">{currentTrack.album}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5 max-w-xl">
            <div className="w-24 h-24 mx-auto rounded-3xl bg-gradient-to-br from-pink-600/30 to-cyan-500/30 border border-cyan-400/40 flex items-center justify-center shadow-2xl">
              <Disc3 className="w-12 h-12 text-cyan-300 animate-[spin_12s_linear_infinite]" />
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-white">
              {paired.name} ist bereit
            </h1>
            <p className="text-base text-slate-300 leading-relaxed">
              Öffne <strong className="text-cyan-300">MiaMusica</strong> auf deinem Handy oder PC
              und sende eine Playlist oder einen Song an <strong className="text-white">{paired.name}</strong>.
            </p>
          </div>
        )}

        {/* One-time audio unlock overlay (only if Silk Browser requires a gesture; Fire TV APK skips this) */}
        {needsGesture && currentTrack && (
          <button
            type="button"
            onClick={attemptPlay}
            className="mt-8 inline-flex items-center gap-3 px-7 py-4 rounded-2xl bg-gradient-to-r from-pink-600 to-cyan-500 text-white text-lg font-black shadow-[0_0_40px_rgba(34,211,238,0.5)] animate-pulse focus:outline-none focus:ring-4 focus:ring-white"
          >
            <Volume2 className="w-6 h-6" />
            <span>OK drücken für Ton</span>
          </button>
        )}
      </div>

      {/* Bottom Auto-Hiding TV Mini-Player */}
      <div
        className={`relative z-20 px-8 pb-8 flex justify-center transition-all duration-500 ${
          hudVisible && currentTrack ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        <div className="w-full max-w-xl rounded-3xl bg-[#0c0618]/80 backdrop-blur-xl border border-cyan-400/35 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-3.5 gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white truncate">{currentTrack?.title}</p>
              <p className="text-xs text-slate-400 truncate">{currentTrack?.artist}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={playPrev}
                className="p-2.5 rounded-full bg-white/5 hover:bg-white/15 text-white transition focus:outline-none focus:ring-2 focus:ring-cyan-300"
                aria-label="Zurück"
              >
                <SkipBack className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="p-3.5 rounded-full bg-gradient-to-r from-pink-600 to-cyan-500 text-white shadow-lg transition focus:outline-none focus:ring-2 focus:ring-white"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={playNext}
                className="p-2.5 rounded-full bg-white/5 hover:bg-white/15 text-white transition focus:outline-none focus:ring-2 focus:ring-cyan-300"
                aria-label="Weiter"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="h-1 w-full bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-pink-500 via-purple-400 to-cyan-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
