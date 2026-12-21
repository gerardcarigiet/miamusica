'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import {
  Check,
  ListPlus,
  MessageCircle,
  Mic,
  MicOff,
  Music2,
  Play,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isVirtualRadioTrack, usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { applySkinToDocument, SkinId } from '@/components/SkinSwitcher';
import { isSkinUnlocked } from '@/lib/skinProgression';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { Track } from '@/types';

interface ChatMessage {
  id: string;
  role: 'user' | 'mia';
  text: string;
  tracks?: Track[];
  currentTrackCard?: Track | null;
  suggestions?: string[];
  canSavePlaylist?: boolean;
  suggestedPlaylistName?: string | null;
  savedPlaylistName?: string | null;
  llmUsed?: boolean;
}

interface MiaLlmConfig {
  enabled: boolean;
  base_url: string;
  model: string;
  api_key: string;
}

const STORAGE_KEY = 'miamusica_mia_chat_v2';
const FILTERS_STORAGE_KEY = 'miamusica_mia_filters_v1';
const LLM_STORAGE_KEY = 'miamusica_mia_llm_v1';

const DEFAULT_LLM_CONFIG: MiaLlmConfig = {
  enabled: false,
  base_url: 'http://localhost:11434/v1',
  model: 'llama3.2',
  api_key: '',
};

const LLM_PRESETS: Array<{ label: string; base_url: string; model: string }> = [
  { label: 'Ollama (lokal)', base_url: 'http://localhost:11434/v1', model: 'llama3.2' },
  { label: 'Gemini (BYOK)', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  { label: 'OpenAI (BYOK)', base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
];

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'mia',
  text: 'Hi! Ich bin DJ Allegra, dein Musik-DJ. Frag mich nach Stimmungen, Jahrzehnten, ähnlichen Songs, Playlists oder steuere Player, EQ & Skins — per Chat oder Mikrofon.',
  suggestions: ['Entspannte 80er', 'Spiel meine Favoriten', 'Starte die Jukebox'],
};

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getCoverSrc(coverPath?: string | null): string | null {
  if (!coverPath) return null;
  if (coverPath.startsWith('http://') || coverPath.startsWith('https://') || coverPath.startsWith('/')) {
    return coverPath;
  }
  return `/api/stream/cover/${encodeURIComponent(coverPath)}`;
}

export default function MiaAssistantWidget() {
  const router = useRouter();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const toggleRepeat = usePlayerStore((s) => s.toggleRepeat);
  const setEqPreset = usePlayerStore((s) => s.setEqPreset);
  const {
    setSection,
    navigateToLibrary,
    openHubModal,
    setShowJukebox,
    openZenScreensaver,
    openVisualizer3D,
    flightMode,
    setFlightMode,
    showMiaAssistant: open,
    setShowMiaAssistant: setOpen,
  } = useNavStore();

  const [input, setInput] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [showLlmSettings, setShowLlmSettings] = useState(false);
  const [llmConfig, setLlmConfig] = useState<MiaLlmConfig>(DEFAULT_LLM_CONFIG);
  const [lastFilters, setLastFilters] = useState<Record<string, any> | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);

  const recognitionRef = useRef<any>(null);
  const preDuckVolumeRef = useRef<number | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEscapeClose(open, () => setOpen(false));

  // Restore session chat history, active filters & optional local BYOK LLM config
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.slice(-30));
        }
      }
      const savedFilters = sessionStorage.getItem(FILTERS_STORAGE_KEY);
      if (savedFilters) {
        const pf = JSON.parse(savedFilters);
        if (pf && typeof pf === 'object') setLastFilters(pf);
      }
      const savedLlm = localStorage.getItem(LLM_STORAGE_KEY);
      if (savedLlm) {
        const pl = JSON.parse(savedLlm);
        if (pl && typeof pl === 'object') {
          setLlmConfig({ ...DEFAULT_LLM_CONFIG, ...pl });
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Persist session chat history & active filters
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore
    }
  }, [messages]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (lastFilters) {
        sessionStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(lastFilters));
      } else {
        sessionStorage.removeItem(FILTERS_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [lastFilters]);

  const updateLlmConfig = (patch: Partial<MiaLlmConfig>) => {
    setLlmConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Global Cmd+K / Ctrl+K shortcut to open/close Mia Chat
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, open]);

  // Context- & time-aware quick prompts
  const quickPrompts = useMemo(() => {
    const hasLibraryTrack = Boolean(currentTrack && !isVirtualRadioTrack(currentTrack));
    const hour = new Date().getHours();
    const timePrompt =
      hour < 11
        ? 'Gute Laune Musik'
        : hour >= 20
          ? 'Spiel etwas Entspanntes'
          : 'Mach Party-Musik an';

    if (hasLibraryTrack) {
      return [
        'Ähnlicher Vibe',
        'Was läuft gerade?',
        'Songtext zeigen',
        'Mehr Bass',
        timePrompt,
      ];
    }
    return [
      timePrompt,
      'Entspannte 80er',
      'Spiel meine Favoriten',
      'Wechsle auf Wurlitzer',
      'Starte die Jukebox',
    ];
  }, [currentTrack]);

  const restoreVolumeAfterVoice = () => {
    if (preDuckVolumeRef.current !== null) {
      setVolume(preDuckVolumeRef.current);
      preDuckVolumeRef.current = null;
    }
  };

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const clean = text.replace(/\*\*/g, '').replace(/[\uD800-\uDFFF]/g, '');
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'de-CH';
      window.speechSynthesis.speak(u);
    } catch {
      // ignore
    }
  };

  const executeAction = (action: string, payload: any): string | null => {
    switch (action) {
      case 'play_tracks': {
        const list: Track[] = payload?.tracks || [];
        if (list.length > 0) {
          playTrack(list[0], list);
        }
        break;
      }
      case 'queue_tracks': {
        const list: Track[] = payload?.tracks || [];
        list.slice(0, 12).forEach((t) => addToQueue(t));
        break;
      }
      case 'play_radio': {
        if (payload?.stream_url) {
          const radioTrack: Track = {
            id: 999000 + (payload.id || 1),
            title: payload.name || 'Web Radio',
            artist: `Live Stream • ${payload.genre || 'Radio'}`,
            album: 'Web Radio',
            duration: 0,
            file_path: payload.stream_url,
            cover_path: payload.logo_url,
            file_format: 'mp3',
            created_at: new Date().toISOString(),
          };
          playTrack(radioTrack, [radioTrack]);
        }
        break;
      }
      case 'play_custom_radio': {
        if (payload?.id && payload?.stream_path) {
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const customTrack: Track = {
            id: 998000 + Number(payload.id),
            title: payload.name || '24/7 Live-Radio',
            artist: 'MiaMusica 24/7 Live-Radio',
            album: 'Web Radio',
            duration: 0,
            file_path: `${origin}${payload.stream_path}&_t=${Date.now()}`,
            file_format: 'mp3',
            created_at: new Date().toISOString(),
          };
          playTrack(customTrack, [customTrack]);
        }
        break;
      }
      case 'player_pause':
        if (isPlaying) togglePlay();
        break;
      case 'player_resume':
        if (!isPlaying && currentTrack) togglePlay();
        break;
      case 'player_next':
        playNext();
        break;
      case 'player_prev':
        playPrevious();
        break;
      case 'volume_up':
        setVolume(Math.min(1, Number((volume + 0.15).toFixed(2))));
        break;
      case 'volume_down':
        setVolume(Math.max(0, Number((volume - 0.15).toFixed(2))));
        break;
      case 'volume_mute':
        setVolume(0);
        break;
      case 'toggle_shuffle':
        toggleShuffle();
        break;
      case 'toggle_repeat':
        toggleRepeat();
        break;
      case 'set_eq_preset': {
        if (payload?.preset && Array.isArray(payload?.bands)) {
          setEqPreset(payload.preset, payload.bands);
        }
        break;
      }
      case 'set_skin': {
        const nextSkin = payload?.skin as SkinId;
        if (nextSkin) {
          if (!isSkinUnlocked(nextSkin)) {
            return `Der Skin «${payload?.label || nextSkin}» ist noch gesperrt — schalte ihn zuerst im Skin-Wechsler frei! 🔒`;
          }
          applySkinToDocument(nextSkin);
          try {
            localStorage.setItem('miamusica_skin_v1', nextSkin);
          } catch {
            // ignore
          }
        }
        break;
      }
      case 'open_jukebox':
        setShowJukebox(true);
        break;
      case 'open_drive':
        window.dispatchEvent(new CustomEvent('miamusica:open-drive'));
        break;
      case 'open_tv_kiosk':
        window.dispatchEvent(new CustomEvent('miamusica:open-tv-kiosk'));
        break;
      case 'open_zen':
        openZenScreensaver();
        break;
      case 'open_visualizer_3d':
        openVisualizer3D();
        break;
      case 'toggle_flight_mode':
        setFlightMode(!flightMode);
        break;
      case 'open_lyrics':
        window.dispatchEvent(new CustomEvent('miamusica:open-lyrics'));
        break;
      case 'toggle_favorite':
        window.dispatchEvent(new CustomEvent('miamusica:toggle-favorite'));
        break;
      case 'playlist_updated':
        window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
        break;
      case 'open_hub':
        if (payload?.tab) openHubModal(payload.tab);
        break;
      case 'navigate_library':
        if (payload?.tab) navigateToLibrary(payload.tab);
        router.push('/');
        break;
      case 'navigate_section':
        if (payload?.section) setSection(payload.section);
        router.push('/');
        break;
      case 'navigate_route':
        if (payload?.route) router.push(payload.route);
        break;
      default:
        break;
    }
    return null;
  };

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride !== undefined ? textOverride : input).trim();
    if (!msg || busy) return;
    setInput('');
    setInterimTranscript('');

    const userMsg: ChatMessage = { id: makeId(), role: 'user', text: msg };
    const nextHistory = [...messages, userMsg].slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));
    setMessages((prev) => [...prev, userMsg]);
    setBusy(true);

    try {
      const currentTrackId =
        currentTrack && !isVirtualRadioTrack(currentTrack) ? currentTrack.id : null;
      const res = await axios.post(
        '/api/extras/assistant',
        {
          message: msg,
          current_track_id: currentTrackId,
          history: nextHistory,
          last_filters: lastFilters,
          llm_config: llmConfig.enabled ? llmConfig : undefined,
        },
        { withCredentials: true }
      );

      let reply: string = res.data?.reply || 'Erledigt!';
      const action: string = res.data?.action || 'none';
      const payload = res.data?.payload;

      if (res.data?.active_filters && typeof res.data.active_filters === 'object') {
        setLastFilters(res.data.active_filters);
      }

      if (action && action !== 'none') {
        const overrideReply = executeAction(action, payload);
        if (overrideReply) {
          reply = overrideReply;
        }
      }

      const miaMsg: ChatMessage = {
        id: makeId(),
        role: 'mia',
        text: reply,
        tracks: Array.isArray(payload?.tracks) ? payload.tracks : undefined,
        currentTrackCard: res.data?.current_track_card || null,
        suggestions: Array.isArray(res.data?.suggestions) ? res.data.suggestions : undefined,
        canSavePlaylist: Boolean(res.data?.can_save_playlist),
        suggestedPlaylistName: res.data?.suggested_playlist_name || null,
        llmUsed: Boolean(res.data?.llm_used),
      };
      setMessages((prev) => [...prev, miaMsg]);
      speakText(reply);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'mia',
          text: 'Entschuldigung, da gab es gerade ein kurzes Verbindungsproblem.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAsPlaylist = async (msg: ChatMessage) => {
    if (!msg.tracks?.length || savingMsgId) return;
    const name = (msg.suggestedPlaylistName || 'DJ Allegra Mix').trim();
    setSavingMsgId(msg.id);
    try {
      const trackIds = msg.tracks.map((t) => t.id).filter((id): id is number => typeof id === 'number');
      await axios.post(
        '/api/extras/assistant/save-playlist',
        { name, track_ids: trackIds },
        { withCredentials: true }
      );
      window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, savedPlaylistName: name, canSavePlaylist: false } : m))
      );
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: makeId(), role: 'mia', text: 'Die Playlist konnte gerade leider nicht gespeichert werden.' },
      ]);
    } finally {
      setSavingMsgId(null);
    }
  };

  const clearChat = () => {
    setMessages([WELCOME_MESSAGE]);
    setLastFilters(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(FILTERS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const toggleVoiceInput = () => {
    if (typeof window === 'undefined') return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      setInterimTranscript('');
      restoreVolumeAfterVoice();
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'mia',
          text: 'Spracherkennung wird von diesem Browser leider nicht unterstützt — tippe deinen Wunsch einfach ins Chatfeld!',
        },
      ]);
      return;
    }

    // Audio-Ducking while listening so music doesn't drown out speech
    if (isPlaying && volume > 0.15) {
      preDuckVolumeRef.current = volume;
      setVolume(0.15);
    }

    const rec = new SpeechRec();
    rec.lang = 'de-CH';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => {
      setListening(true);
      setInterimTranscript('');
    };
    rec.onend = () => {
      setListening(false);
      setInterimTranscript('');
      restoreVolumeAfterVoice();
    };
    rec.onerror = () => {
      setListening(false);
      setInterimTranscript('');
      restoreVolumeAfterVoice();
    };
    rec.onresult = (event: any) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalText += piece;
        } else {
          interim += piece;
        }
      }
      setInterimTranscript(interim.trim());
      if (finalText.trim()) {
        setInterimTranscript('');
        restoreVolumeAfterVoice();
        sendMessage(finalText.trim());
      }
    };
    recognitionRef.current = rec;
    rec.start();
  };

  const renderTrackCard = (track: Track, listForPlay: Track[]) => {
    const cover = getCoverSrc(track.cover_path);
    return (
      <div
        key={track.id}
        className="flex items-center gap-2 p-1.5 rounded-xl bg-slate-950/75 border border-slate-800/90 hover:border-cyan-500/40 transition"
      >
        {cover ? (
          <img
            src={cover}
            alt={track.title}
            className="w-8 h-8 rounded-lg object-cover flex-shrink-0 border border-white/10"
          />
        ) : (
          <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center flex-shrink-0 text-cyan-300">
            <Music2 className="w-3.5 h-3.5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-white truncate">{track.title}</p>
          <p className="text-[9px] text-slate-400 truncate">
            {track.artist}
            {track.release_year ? ` · ${track.release_year}` : ''}
            {track.bpm ? ` · ${Math.round(track.bpm)} BPM` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => playTrack(track, listForPlay)}
            className="p-1.5 rounded-lg bg-cyan-600/30 hover:bg-cyan-500/50 text-cyan-200 transition"
            title="Jetzt abspielen"
          >
            <Play className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => addToQueue(track)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-pink-500/30 text-slate-300 hover:text-pink-200 transition"
            title="In die Warteschlange"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Floating Mia Trigger Button (Desktop/Tablet only; on Mobile triggered cleanly from top header) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="hidden md:flex fixed bottom-24 right-4 z-[90] items-center gap-2 px-3.5 py-2.5 rounded-full bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-600 text-white shadow-[0_6px_24px_rgba(236,72,153,0.45)] border border-white/25 hover:scale-105 transition font-mono text-xs font-black"
          title="DJ Allegra — Sprach- & Chat-DJ öffnen (⌘K)"
        >
          <Mic className="w-4 h-4" />
          <span>DJ Allegra</span>
        </button>
      )}

      {/* Floating Chat & Voice Drawer */}
      {open && (
        <div className="fixed bottom-28 md:bottom-24 right-3 sm:right-4 z-[180] w-[calc(100vw-24px)] max-w-md bg-[#0e071b]/95 border border-cyan-500/50 rounded-3xl shadow-2xl backdrop-blur-xl flex flex-col overflow-hidden font-mono">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-gradient-to-r from-pink-950/60 via-purple-950/60 to-cyan-950/60">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-cyan-300 flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-black text-white uppercase tracking-wider truncate">
                  DJ Allegra · Sprach- &amp; Chat-DJ
                </p>
                <p className="text-[9px] text-slate-400 truncate">
                  {currentTrack && !isVirtualRadioTrack(currentTrack)
                    ? `Aktiv: ${currentTrack.artist} – ${currentTrack.title}`
                    : '100 % lokal · Privat · ⌘K'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowLlmSettings((v) => !v)}
                className={`p-1.5 rounded-lg transition ${
                  showLlmSettings || llmConfig.enabled
                    ? 'text-purple-300 bg-purple-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Optionaler Hybrid-KI Modus (Ollama / BYOK)"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={clearChat}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white transition"
                title="Chatverlauf leeren"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSpeakReplies((v) => !v)}
                className={`p-1.5 rounded-lg transition ${
                  speakReplies ? 'text-cyan-300 bg-cyan-500/20' : 'text-slate-400 hover:text-white'
                }`}
                title={speakReplies ? 'Sprachausgabe ausschalten' : 'Antworten vorlesen'}
              >
                {speakReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                title="Schliessen (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Optional Hybrid-LLM (Ollama / BYOK) Settings Panel */}
          {showLlmSettings && (
            <div className="px-3.5 py-3 border-b border-slate-800 bg-slate-950/90 space-y-2 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-purple-200 uppercase tracking-wider">
                    Hybrid-KI Fallback (Optional)
                  </p>
                  <p className="text-[9px] text-slate-400">
                    Nur genutzt, wenn die lokale Engine nichts findet · Key bleibt nur im Browser
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 cursor-pointer flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={llmConfig.enabled}
                    onChange={(e) => updateLlmConfig({ enabled: e.target.checked })}
                    className="accent-purple-500"
                  />
                  <span className={llmConfig.enabled ? 'text-purple-200 font-bold' : 'text-slate-400'}>
                    {llmConfig.enabled ? 'Aktiv' : 'Aus'}
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap gap-1">
                {LLM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => updateLlmConfig({ base_url: p.base_url, model: p.model, enabled: true })}
                    className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 hover:border-purple-400 text-[9px] text-slate-200 transition"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                <input
                  type="url"
                  value={llmConfig.base_url}
                  onChange={(e) => updateLlmConfig({ base_url: e.target.value })}
                  placeholder="Endpoint (z. B. http://localhost:11434/v1)"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={llmConfig.model}
                    onChange={(e) => updateLlmConfig({ model: e.target.value })}
                    placeholder="Modell (z. B. llama3.2)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                  />
                  <input
                    type="password"
                    value={llmConfig.api_key}
                    onChange={(e) => updateLlmConfig({ api_key: e.target.value })}
                    placeholder="API-Key (optional)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Messages */}
          <div className="p-3 space-y-2.5 max-h-80 overflow-y-auto text-xs">
            {messages.map((m) => (
              <div key={m.id} className="space-y-1.5">
                <div
                  className={`p-2.5 rounded-2xl max-w-[92%] leading-relaxed ${
                    m.role === 'user'
                      ? 'ml-auto bg-cyan-600/30 border border-cyan-400/40 text-cyan-100'
                      : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.text.replace(/\*\*/g, '')}</p>

                  {m.llmUsed && (
                    <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/30 text-[9px] text-purple-200">
                      KI-Modus
                    </span>
                  )}

                  {/* Current Track Card ("Was läuft gerade?") */}
                  {m.currentTrackCard && (
                    <div className="mt-2">
                      {renderTrackCard(m.currentTrackCard, [m.currentTrackCard])}
                    </div>
                  )}

                  {/* Rich Track Preview Cards */}
                  {m.tracks && m.tracks.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {m.tracks.slice(0, 4).map((t) => renderTrackCard(t, m.tracks!))}
                      {m.tracks.length > 4 && (
                        <p className="text-[10px] text-slate-400 pl-1">
                          + {m.tracks.length - 4} weitere Songs in diesem Mix
                        </p>
                      )}

                      {/* 1-Click Save as Playlist */}
                      {m.canSavePlaylist && (
                        <button
                          type="button"
                          disabled={savingMsgId === m.id}
                          onClick={() => handleSaveAsPlaylist(m)}
                          className="mt-1 w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-pink-600/30 to-cyan-600/30 hover:from-pink-600/50 hover:to-cyan-600/50 border border-pink-400/40 text-[10px] font-bold text-pink-100 transition disabled:opacity-50"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                          <span>
                            {savingMsgId === m.id
                              ? 'Speichere Playlist…'
                              : `Als Playlist «${m.suggestedPlaylistName || 'DJ Allegra Mix'}» speichern`}
                          </span>
                        </button>
                      )}

                      {m.savedPlaylistName && (
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-emerald-300 pl-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>Gespeichert als Playlist «{m.savedPlaylistName}»</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Follow-up / Disambiguation Chips */}
                {m.role === 'mia' && m.suggestions && m.suggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1 pl-1">
                    {m.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => sendMessage(s)}
                        className="px-2 py-0.5 rounded-full bg-slate-900/90 border border-cyan-500/30 hover:border-pink-400 text-[10px] text-cyan-200 hover:text-white transition"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Typing Indicator */}
            {busy && (
              <div className="p-2.5 rounded-2xl max-w-[70%] bg-slate-900/90 border border-slate-800 text-slate-400 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                <span>DJ Allegra stellt deinen Mix zusammen…</span>
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Context-Aware Quick Prompt Chips */}
          <div className="px-3 pb-2 flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                className="px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 hover:border-pink-400 text-[10px] text-slate-300 whitespace-nowrap transition"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input + Mic Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-2.5 border-t border-slate-800 flex items-center gap-1.5 bg-slate-950/80"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`p-2.5 rounded-xl border transition flex-shrink-0 ${
                listening
                  ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                  : 'bg-slate-900 border-slate-700 text-pink-300 hover:border-pink-400'
              }`}
              title={listening ? 'Aufnahme stoppen' : 'Sprechen (Sprachsteuerung mit Audio-Ducking)'}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              ref={inputRef}
              type="text"
              value={listening && interimTranscript ? interimTranscript : input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Ich höre zu…' : 'Frag DJ Allegra (z. B. Entspannte 80er)…'}
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="p-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white flex-shrink-0 transition"
              title="Senden"
            >
              {busy ? <MessageCircle className="w-4 h-4 animate-pulse" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
