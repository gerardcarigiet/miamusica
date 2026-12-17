'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { X, Play, Sparkles, Loader2, Activity, Disc, Compass, Users, User as UserIcon } from 'lucide-react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';

interface MoodRadarModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface FamilyMemberDna {
  user_id: number;
  username: string;
  is_current_user: boolean;
  has_personal_data: boolean;
  personal_tracks_count: number;
  avg_bpm: number;
  avg_energy: number;
  avg_valence: number;
  avg_loudness_lufs: number;
  top_key: string | null;
  top_mood: string | null;
}

interface MusicDna {
  scope: 'user' | 'family';
  selected_user_id: number | null;
  selected_username: string;
  has_personal_data: boolean;
  personal_tracks_count: number;
  total_tracks: number;
  analyzed_tracks: number;
  avg_bpm: number;
  avg_energy: number;
  avg_valence: number;
  avg_loudness_lufs: number;
  top_key: string | null;
  top_mood: string | null;
  moods: { label: string; count: number; percent: number }[];
  family_members?: FamilyMemberDna[];
}

const MEMBER_DOT_COLORS = [
  'bg-cyan-400 border-white text-slate-950',
  'bg-pink-400 border-white text-slate-950',
  'bg-amber-300 border-white text-slate-950',
  'bg-emerald-400 border-white text-slate-950',
  'bg-purple-400 border-white text-slate-950',
  'bg-sky-300 border-white text-slate-950',
];

function getInitials(name: string): string {
  const clean = (name || '?').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export default function MoodRadarModal({ isOpen, onClose }: MoodRadarModalProps) {
  const [mounted, setMounted] = useState(false);
  const [scope, setScope] = useState<'user' | 'family'>('user');
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [energy, setEnergy] = useState(0.65);
  const [valence, setValence] = useState(0.65);
  const [radarTracks, setRadarTracks] = useState<Track[]>([]);
  const [loadingMix, setLoadingMix] = useState(false);
  const [dna, setDna] = useState<MusicDna | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisMsg, setAnalysisMsg] = useState('');

  const { playTrack } = usePlayerStore();

  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchDna = useCallback(async (targetScope: 'user' | 'family', targetUserId: number | null) => {
    try {
      const params: Record<string, string | number> = { scope: targetScope };
      if (targetScope === 'user' && targetUserId !== null) {
        params.user_id = targetUserId;
      }
      const res = await axios.get('/api/extras/music-dna', { params, withCredentials: true });
      setDna(res.data);
      if (targetScope === 'user' && targetUserId === null && typeof res.data?.selected_user_id === 'number') {
        setSelectedUserId(res.data.selected_user_id);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchRadar = useCallback(
    async (eVal: number, vVal: number, targetScope: 'user' | 'family', targetUserId: number | null) => {
      setLoadingMix(true);
      try {
        const params: Record<string, string | number> = {
          energy: eVal,
          valence: vVal,
          limit: 20,
          scope: targetScope,
        };
        if (targetScope === 'user' && targetUserId !== null) {
          params.user_id = targetUserId;
        }
        const res = await axios.get('/api/extras/mood-radar', {
          params,
          withCredentials: true,
        });
        setRadarTracks(res.data?.tracks || []);
      } catch {
        setRadarTracks([]);
      } finally {
        setLoadingMix(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isOpen) {
      fetchDna(scope, selectedUserId);
    }
  }, [isOpen, scope, selectedUserId, fetchDna]);

  useEffect(() => {
    if (isOpen) {
      fetchRadar(energy, valence, scope, selectedUserId);
    }
  }, [isOpen, energy, valence, scope, selectedUserId, fetchRadar]);

  const handleSelectMember = (member: FamilyMemberDna) => {
    setScope('user');
    setSelectedUserId(member.user_id);
    if (member.has_personal_data) {
      setEnergy(Math.max(0.05, Math.min(0.95, member.avg_energy / 100)));
      setValence(Math.max(0.05, Math.min(0.95, member.avg_valence / 100)));
    }
  };

  const handleSelectFamily = () => {
    setScope('family');
  };

  const handlePadClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const newValence = Math.round(x * 100) / 100;
    const newEnergy = Math.round(y * 100) / 100;
    setValence(newValence);
    setEnergy(newEnergy);
  };

  const handleStartAnalysis = async () => {
    if (analyzing) return;
    setAnalyzing(true);
    setAnalysisMsg('Starte lokale Song-Analyse...');
    try {
      await axios.post('/api/extras/analyze-library', {}, { withCredentials: true });
      const poll = async () => {
        try {
          const st = await axios.get('/api/extras/analyze-library/status', { withCredentials: true });
          const d = st.data || {};
          setAnalysisMsg(
            d.message || `${d.processed || 0}/${d.total || 0} analysiert${d.current_track ? ` · ${d.current_track}` : ''}`
          );
          if (d.running) {
            setTimeout(poll, 1800);
          } else {
            setAnalyzing(false);
            fetchDna(scope, selectedUserId);
            fetchRadar(energy, valence, scope, selectedUserId);
          }
        } catch {
          setAnalyzing(false);
        }
      };
      setTimeout(poll, 900);
    } catch {
      setAnalyzing(false);
      setAnalysisMsg('Analyse konnte nicht gestartet werden.');
    }
  };

  if (!isOpen || !mounted) return null;

  const familyMembers = dna?.family_members || [];
  const activeMember =
    scope === 'user'
      ? familyMembers.find((m) => m.user_id === (dna?.selected_user_id ?? selectedUserId)) || null
      : null;

  const dnaHeading =
    scope === 'family'
      ? `Familien-DNA (${dna?.analyzed_tracks ?? 0}/${dna?.total_tracks ?? 0} Songs)`
      : activeMember?.is_current_user
        ? `Deine Musik-DNA (${dna?.personal_tracks_count ?? 0} gehörte/gelikte Songs)`
        : `Musik-DNA von ${dna?.selected_username || 'Mitglied'} (${dna?.personal_tracks_count ?? 0} Songs)`;

  return createPortal(
    <div className="fixed inset-0 z-[215] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl font-mono">
      <div className="w-full max-w-2xl bg-[#0e071b]/95 border border-cyan-500/40 rounded-3xl shadow-[0_0_40px_rgba(0,240,255,0.22)] overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-cyan-500/25 bg-gradient-to-r from-cyan-950/60 via-purple-950/50 to-pink-950/50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-cyan-200">
                Stimmungs-Radar & Musik-DNA
              </h2>
              <p className="text-[10px] text-slate-400">
                Dein persönliches Klangprofil · Familienmitglieder vergleichen & Mix starten
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Profile Switcher: Current User + Family Members + Family Average */}
          {familyMembers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {familyMembers.map((member, idx) => {
                const isSelected = scope === 'user' && (dna?.selected_user_id ?? selectedUserId) === member.user_id;
                const dotClass = MEMBER_DOT_COLORS[idx % MEMBER_DOT_COLORS.length].split(' ')[0];
                return (
                  <button
                    key={member.user_id}
                    type="button"
                    onClick={() => handleSelectMember(member)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                      isSelected
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100 shadow-[0_0_12px_rgba(0,240,255,0.25)]'
                        : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:border-cyan-400/50 hover:text-white'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                    <UserIcon className="w-3 h-3 opacity-75" />
                    <span>{member.is_current_user ? `Du (${member.username})` : member.username}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleSelectFamily}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                  scope === 'family'
                    ? 'bg-pink-500/20 border-pink-400 text-pink-100 shadow-[0_0_12px_rgba(255,0,127,0.25)]'
                    : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:border-pink-400/50 hover:text-slate-200'
                }`}
              >
                <Users className="w-3 h-3" />
                <span>Familie (Alle)</span>
              </button>
            </div>
          )}

          {/* Music DNA Summary + Analyze Button */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-pink-300">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span>{dnaHeading}</span>
              </div>
              <button
                type="button"
                onClick={handleStartAnalysis}
                disabled={analyzing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-pink-600 hover:from-cyan-500 hover:to-pink-500 disabled:opacity-50 text-white text-[11px] font-bold transition"
              >
                {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{analyzing ? 'Analysiere...' : 'Alle Songs analysieren'}</span>
              </button>
            </div>

            {analysisMsg && <p className="text-[11px] text-amber-300">{analysisMsg}</p>}

            {dna && dna.has_personal_data ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Ø Tempo</p>
                  <p className="text-sm font-black text-cyan-300">{dna.avg_bpm} BPM</p>
                </div>
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Lieblingstonart</p>
                  <p className="text-sm font-black text-pink-300">{dna.top_key || '–'}</p>
                </div>
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Ø Energie</p>
                  <p className="text-sm font-black text-amber-300">{dna.avg_energy}%</p>
                </div>
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2">
                  <p className="text-[10px] text-slate-400 uppercase">Ø Lautheit</p>
                  <p className="text-sm font-black text-emerald-300">{dna.avg_loudness_lufs} LUFS</p>
                </div>
              </div>
            ) : dna ? (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2.5 text-[11px] text-slate-300">
                <span>
                  {scope === 'user'
                    ? `Für ${activeMember?.is_current_user ? 'dich' : dna.selected_username} gibt es noch keine persönlichen Hördaten oder Favoriten.`
                    : 'Noch keine analysierten Songs vorhanden.'}
                </span>
                {scope === 'user' && dna.analyzed_tracks > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectFamily}
                    className="px-2.5 py-1 rounded-lg bg-pink-600/25 border border-pink-400/50 text-pink-200 font-bold hover:bg-pink-600/40 transition"
                  >
                    Familienschnitt zeigen
                  </button>
                )}
              </div>
            ) : null}
          </div>

          {/* 2D Interactive Mood Radar Pad + Matching Tracks */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {/* Radar Pad */}
            <div className="space-y-2">
              <div
                onClick={handlePadClick}
                className="relative w-full aspect-square rounded-2xl border border-cyan-500/40 cursor-crosshair overflow-hidden select-none"
                style={{
                  background:
                    'radial-gradient(circle at 80% 20%, rgba(255,0,127,0.35), transparent 55%), radial-gradient(circle at 20% 20%, rgba(168,85,247,0.35), transparent 55%), radial-gradient(circle at 20% 80%, rgba(56,189,248,0.28), transparent 55%), radial-gradient(circle at 80% 80%, rgba(16,185,129,0.28), transparent 55%), #090412',
                }}
              >
                {/* Crosshair grid */}
                <div className="absolute inset-x-0 top-1/2 h-px bg-slate-700/60 pointer-events-none" />
                <div className="absolute inset-y-0 left-1/2 w-px bg-slate-700/60 pointer-events-none" />

                {/* Corner Labels */}
                <span className="absolute top-2 left-2.5 text-[10px] font-bold text-purple-300 pointer-events-none">
                  ⚡ Kraftvoll & Tief
                </span>
                <span className="absolute top-2 right-2.5 text-[10px] font-bold text-pink-300 pointer-events-none">
                  🔥 Party & Power
                </span>
                <span className="absolute bottom-2 left-2.5 text-[10px] font-bold text-sky-300 pointer-events-none">
                  🌙 Melancholisch
                </span>
                <span className="absolute bottom-2 right-2.5 text-[10px] font-bold text-emerald-300 pointer-events-none">
                  ☀️ Entspannt & Warm
                </span>

                {/* Family Member DNA Markers on the 2D Radar */}
                {familyMembers
                  .filter((m) => m.has_personal_data)
                  .map((member, idx) => {
                    const colorClass = MEMBER_DOT_COLORS[idx % MEMBER_DOT_COLORS.length];
                    const isFocused =
                      scope === 'user' && (dna?.selected_user_id ?? selectedUserId) === member.user_id;
                    return (
                      <button
                        key={member.user_id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectMember(member);
                        }}
                        title={`${member.is_current_user ? 'Du' : member.username}: ${member.avg_bpm} BPM · Energie ${member.avg_energy}% · Stimmung ${member.avg_valence}%`}
                        className={`absolute -ml-3.5 -mt-3.5 w-7 h-7 rounded-full border-2 text-[9px] font-black flex items-center justify-center shadow-lg transition-transform hover:scale-110 ${colorClass} ${
                          isFocused ? 'ring-2 ring-cyan-300 scale-110 z-20' : 'opacity-85 z-10'
                        }`}
                        style={{
                          left: `${Math.max(8, Math.min(92, member.avg_valence))}%`,
                          top: `${Math.max(10, Math.min(90, 100 - member.avg_energy))}%`,
                        }}
                      >
                        {getInitials(member.username)}
                      </button>
                    );
                  })}

                {/* Active Selector Dot */}
                <div
                  className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-white/95 border-2 border-cyan-400 shadow-[0_0_16px_rgba(0,240,255,0.95)] pointer-events-none transition-all duration-150 z-30"
                  style={{
                    left: `${valence * 100}%`,
                    top: `${(1 - energy) * 100}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
                <span>Stimmung: {Math.round(valence * 100)}%</span>
                <span>Energie: {Math.round(energy * 100)}%</span>
              </div>
            </div>

            {/* Matching Tracks */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-cyan-300 truncate">
                  {scope === 'family'
                    ? `Familien-Mix (${radarTracks.length})`
                    : activeMember?.is_current_user
                      ? `Dein Mix (${radarTracks.length})`
                      : `Mix für ${dna?.selected_username || 'Mitglied'} (${radarTracks.length})`}
                </p>
                {radarTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playTrack(radarTracks[0], radarTracks);
                      onClose();
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Mix starten</span>
                  </button>
                )}
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl divide-y divide-slate-800/70 max-h-64 overflow-y-auto">
                {loadingMix ? (
                  <div className="p-6 text-center text-xs text-slate-400">Suche passende Titel...</div>
                ) : radarTracks.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Noch keine analysierten Titel. Klicke oben auf «Alle Songs analysieren»!
                  </div>
                ) : (
                  radarTracks.slice(0, 12).map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => {
                        playTrack(tr, radarTracks);
                        onClose();
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/80 transition"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-100 truncate">{tr.title}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {tr.artist} · {tr.bpm ? `${Math.round(tr.bpm)} BPM` : ''} {tr.musical_key ? `· ${tr.musical_key}` : ''}
                        </p>
                      </div>
                      <Disc className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Family DNA Comparison Strip */}
          {familyMembers.length > 1 && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Familienmitglieder im Vergleich</span>
                </p>
                <span className="text-[10px] text-slate-500">Klick zum Wechseln</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {familyMembers.map((member, idx) => {
                  const isSelected = scope === 'user' && (dna?.selected_user_id ?? selectedUserId) === member.user_id;
                  const badgeClass = MEMBER_DOT_COLORS[idx % MEMBER_DOT_COLORS.length];
                  return (
                    <button
                      key={member.user_id}
                      type="button"
                      onClick={() => handleSelectMember(member)}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
                        isSelected
                          ? 'bg-cyan-500/15 border-cyan-400/60'
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-full border text-[10px] font-black flex items-center justify-center shrink-0 ${badgeClass}`}
                      >
                        {getInitials(member.username)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-100 truncate">
                          {member.is_current_user ? `${member.username} (Du)` : member.username}
                        </p>
                        {member.has_personal_data ? (
                          <p className="text-[10px] text-slate-400 truncate">
                            {member.avg_bpm} BPM · {member.avg_energy}% Energie
                            {member.top_key ? ` · ${member.top_key}` : ''}
                            {member.top_mood ? ` · ${member.top_mood}` : ''}
                          </p>
                        ) : (
                          <p className="text-[10px] text-slate-500 truncate">Noch keine Hördaten</p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
