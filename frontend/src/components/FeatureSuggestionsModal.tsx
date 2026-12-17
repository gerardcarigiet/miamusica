'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { askConfirm } from '@/lib/appFeedback';
import {
  X,
  Lightbulb,
  Mic,
  Square,
  Trash2,
  Send,
  ThumbsUp,
  Loader2,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
} from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';

interface SuggestionItem {
  id: number;
  user_id: number;
  username: string;
  category: 'feature' | 'design' | 'bug' | 'other';
  text: string;
  has_audio: boolean;
  audio_url: string | null;
  audio_duration_sec: number | null;
  status: 'new' | 'planned' | 'done' | 'declined';
  admin_reply: string | null;
  votes_count: number;
  voted_by_me: boolean;
  created_at: string | null;
}

interface FeatureSuggestionsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORIES: { id: SuggestionItem['category']; label: string }[] = [
  { id: 'feature', label: '✨ Feature' },
  { id: 'design', label: '🎨 Design / Mobil' },
  { id: 'bug', label: '🐛 Fehler' },
  { id: 'other', label: '💬 Sonstiges' },
];

const STATUS_META: Record<SuggestionItem['status'], { label: string; cls: string }> = {
  new: { label: 'Neu', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40' },
  planned: { label: 'Geplant', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/40' },
  done: { label: 'Umgesetzt', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' },
  declined: { label: 'Verworfen', cls: 'bg-slate-700/60 text-slate-400 border-slate-600' },
};

const MAX_RECORD_SECONDS = 90;

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export default function FeatureSuggestionsModal({ isOpen, onClose }: FeatureSuggestionsModalProps) {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'admin';

  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<'new' | 'board'>('new');
  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // New suggestion form state
  const [category, setCategory] = useState<SuggestionItem['category']>('feature');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordSecRef = useRef<number>(0);

  // Admin inline reply drafts
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [savingAdminId, setSavingAdminId] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const stopTracks = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const clearRecording = useCallback(() => {
    if (audioPreviewUrl) {
      URL.revokeObjectURL(audioPreviewUrl);
    }
    setAudioBlob(null);
    setAudioPreviewUrl(null);
    setAudioDuration(0);
    setRecordSec(0);
    recordSecRef.current = 0;
  }, [audioPreviewUrl]);

  useEffect(() => {
    if (!isOpen) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopTracks();
      setIsRecording(false);
    }
  }, [isOpen, stopTracks]);

  const loadSuggestions = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await axios.get('/api/suggestions', { withCredentials: true });
      const data: SuggestionItem[] = Array.isArray(res.data) ? res.data : [];
      setItems(data);
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && user) {
      loadSuggestions();
    }
  }, [isOpen, user, loadSuggestions]);

  const startRecording = async () => {
    setErrorMsg('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Sprachaufnahme wird von diesem Browser leider nicht unterstützt.');
      return;
    }
    try {
      clearRecording();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recordSecRef.current = 0;
      setRecordSec(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopTracks();
        setIsRecording(false);
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size > 0) {
          setAudioBlob(blob);
          setAudioPreviewUrl(URL.createObjectURL(blob));
          setAudioDuration(Math.max(1, recordSecRef.current));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        recordSecRef.current += 1;
        setRecordSec(recordSecRef.current);
        if (recordSecRef.current >= MAX_RECORD_SECONDS) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }
      }, 1000);
    } catch {
      stopTracks();
      setIsRecording(false);
      setErrorMsg('Mikrofon-Zugriff wurde abgelehnt oder ist nicht verfügbar.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (isRecording) {
      stopRecording();
      return;
    }

    if (!text.trim() && !audioBlob) {
      setErrorMsg('Bitte schreibe kurz deine Idee oder nimm eine Sprachnachricht auf.');
      return;
    }

    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('category', category);
      form.append('text', text.trim());
      if (audioBlob) {
        const ext = audioBlob.type.includes('mp4') || audioBlob.type.includes('m4a') ? 'm4a' : 'webm';
        form.append('audio', audioBlob, `sprachnachricht.${ext}`);
        form.append('audio_duration_sec', String(audioDuration || 1));
      }

      await axios.post('/api/suggestions', form, {
        withCredentials: true,
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setText('');
      clearRecording();
      setSuccessMsg('Danke! Dein Wunsch wurde gespeichert.');
      await loadSuggestions();
      setTab('board');
      setTimeout(() => setSuccessMsg(''), 3500);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Vorschlag konnte nicht gesendet werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (id: number) => {
    try {
      const res = await axios.post(`/api/suggestions/${id}/vote`, {}, { withCredentials: true });
      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? { ...it, voted_by_me: res.data.voted, votes_count: res.data.votes_count }
            : it
        )
      );
    } catch {
      // ignore
    }
  };

  const handleAdminUpdate = async (
    id: number,
    updates: { status?: SuggestionItem['status']; admin_reply?: string }
  ) => {
    setSavingAdminId(id);
    try {
      const res = await axios.patch(`/api/suggestions/${id}`, updates, { withCredentials: true });
      setItems((prev) => prev.map((it) => (it.id === id ? res.data : it)));
    } catch {
      // ignore
    } finally {
      setSavingAdminId(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (!(await askConfirm('Diesen Vorschlag wirklich löschen?', { title: 'Vorschlag löschen', confirmLabel: 'Löschen' }))) return;
    try {
      await axios.delete(`/api/suggestions/${id}`, { withCredentials: true });
      setItems((prev) => prev.filter((it) => it.id !== id));
    } catch {
      // ignore
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[210] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl font-mono"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg max-h-[88vh] bg-[#0e071b]/95 border border-cyan-400/45 rounded-3xl shadow-[0_0_40px_rgba(34,211,238,0.22)] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-purple-500/30 bg-gradient-to-r from-cyan-950/40 via-purple-950/40 to-pink-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 flex-shrink-0">
              <Lightbulb className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-pink-300 to-cyan-300 truncate">
                Wünsche &amp; Ideen
              </h2>
              <p className="text-[10px] text-slate-400 truncate">
                Kommentar schreiben oder kurz einsprechen
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 transition"
            aria-label="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-3 pb-0 flex-shrink-0">
          <button
            type="button"
            onClick={() => setTab('new')}
            className={`py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
              tab === 'new'
                ? 'bg-gradient-to-r from-pink-600/30 to-cyan-600/30 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Neuer Wunsch</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('board')}
            className={`py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
              tab === 'board'
                ? 'bg-gradient-to-r from-pink-600/30 to-cyan-600/30 border-cyan-400/60 text-cyan-200'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Ideen-Board ({items.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {successMsg && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-300 text-xs font-bold">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {tab === 'new' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Category Chips */}
              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Kategorie
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(c.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition text-left ${
                        category === c.id
                          ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Voice Message Recorder */}
              <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-purple-500/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-pink-400" />
                    <span>Sprachnachricht (optional)</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {isRecording
                      ? `${formatSec(recordSec)} / ${formatSec(MAX_RECORD_SECONDS)}`
                      : audioDuration > 0
                      ? `${formatSec(audioDuration)} aufgenommen`
                      : `max. ${MAX_RECORD_SECONDS}s`}
                  </span>
                </div>

                {!audioPreviewUrl ? (
                  <button
                    type="button"
                    onClick={isRecording ? stopRecording : startRecording}
                    className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition border ${
                      isRecording
                        ? 'bg-rose-600/30 border-rose-400 text-rose-200 animate-pulse'
                        : 'bg-pink-600/20 hover:bg-pink-600/30 border-pink-400/50 text-pink-200'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Aufnahme stoppen ({formatSec(recordSec)})</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        <span>Jetzt einsprechen</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="space-y-2">
                    <audio controls src={audioPreviewUrl} className="w-full h-9" />
                    <button
                      type="button"
                      onClick={clearRecording}
                      className="text-[11px] text-rose-300 hover:text-rose-200 font-bold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Aufnahme verwerfen &amp; neu aufnehmen</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Comment Text */}
              <div className="space-y-1.5">
                <label className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Kommentar / Beschreibung {audioBlob ? '(optional)' : ''}
                </label>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Was wünschst du dir in MiaMusica? Z. B. neue Funktion, Verbesserung oder kurzer Hinweis..."
                  className="w-full bg-[#0a0512] border border-purple-500/35 rounded-xl p-3 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400 transition resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || isRecording || (!text.trim() && !audioBlob)}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 hover:from-pink-500 hover:to-cyan-400 disabled:opacity-45 text-white font-bold text-xs flex items-center justify-center gap-2 transition shadow-[0_0_18px_rgba(236,72,153,0.3)]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sende Wunsch...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Wunsch absenden</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              {loadingList ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
                </div>
              ) : items.length === 0 ? (
                <div className="text-center py-8 space-y-2 text-slate-400">
                  <Lightbulb className="w-8 h-8 mx-auto text-amber-400/60" />
                  <p className="text-xs font-bold text-slate-300">Noch keine Wünsche vorhanden</p>
                  <p className="text-[11px]">
                    Sei die erste Person und teile eine Idee per Text oder Sprachnachricht!
                  </p>
                </div>
              ) : (
                items.map((item) => {
                  const catLabel =
                    CATEGORIES.find((c) => c.id === item.category)?.label || '✨ Feature';
                  const st = STATUS_META[item.status] || STATUS_META.new;
                  const canDelete = isAdmin || item.user_id === user?.id;
                  const replyVal =
                    replyDrafts[item.id] !== undefined
                      ? replyDrafts[item.id]
                      : item.admin_reply || '';

                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl bg-slate-900/70 border border-purple-500/25 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 border border-purple-400/30 text-purple-200">
                            {catLabel}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => handleVote(item.id)}
                            className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition ${
                              item.voted_by_me
                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                : 'bg-slate-950/70 border-slate-700 text-slate-300 hover:border-cyan-400/60'
                            }`}
                            title="Diesem Wunsch zustimmen"
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>{item.votes_count}</span>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 transition"
                              title="Löschen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.text && (
                        <p className="text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
                          {item.text}
                        </p>
                      )}

                      {item.has_audio && item.audio_url && (
                        <div className="space-y-1">
                          <p className="text-[10px] text-pink-300 font-bold flex items-center gap-1">
                            <Mic className="w-3 h-3" />
                            <span>
                              Sprachnachricht
                              {item.audio_duration_sec ? ` (${formatSec(item.audio_duration_sec)})` : ''}
                            </span>
                          </p>
                          <audio
                            controls
                            preload="none"
                            src={item.audio_url}
                            className="w-full h-9"
                          />
                        </div>
                      )}

                      <div className="text-[10px] text-slate-500 flex items-center justify-between">
                        <span>von {item.username}</span>
                        {item.created_at && (
                          <span>{new Date(item.created_at).toLocaleDateString('de-CH')}</span>
                        )}
                      </div>

                      {item.admin_reply && !isAdmin && (
                        <div className="p-2.5 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-[11px] text-cyan-200">
                          <span className="font-bold text-cyan-400">Antwort: </span>
                          {item.admin_reply}
                        </div>
                      )}

                      {isAdmin && (
                        <div className="pt-2 border-t border-slate-800 space-y-2">
                          <div className="flex items-center gap-2">
                            <select
                              value={item.status}
                              onChange={(e) =>
                                handleAdminUpdate(item.id, {
                                  status: e.target.value as SuggestionItem['status'],
                                })
                              }
                              disabled={savingAdminId === item.id}
                              className="bg-[#0a0512] border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200"
                            >
                              <option value="new">Status: Neu</option>
                              <option value="planned">Status: Geplant</option>
                              <option value="done">Status: Umgesetzt</option>
                              <option value="declined">Status: Verworfen</option>
                            </select>
                            {savingAdminId === item.id && (
                              <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={replyVal}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              placeholder="Kurze Admin-Antwort (optional)..."
                              className="flex-1 bg-[#0a0512] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleAdminUpdate(item.id, { admin_reply: replyVal })
                              }
                              disabled={savingAdminId === item.id}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-600/30 hover:bg-cyan-600/45 border border-cyan-400/50 text-cyan-200 text-[11px] font-bold transition"
                            >
                              Speichern
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
