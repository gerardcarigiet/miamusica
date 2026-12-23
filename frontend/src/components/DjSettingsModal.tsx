'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePlayerStore } from '@/store/usePlayerStore';
import { X, Bot, Sliders, Volume2, Sparkles, Radio, Check, VolumeX, MicOff } from 'lucide-react';

interface DjSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function speakDjAnnouncement(text: string, onStart?: () => void, onEnd?: () => void) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (onEnd) onEnd();
    return;
  }

  window.speechSynthesis.cancel(); // cancel any active speech

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = 1.05; // slightly energetic radio DJ tempo
  utterance.pitch = 1.0;

  const voices = window.speechSynthesis.getVoices();
  const germanVoice = voices.find(
    (v) => (v.lang.startsWith('de') || v.lang.includes('DE')) && (v.name.includes('Google') || v.name.includes('Anna') || v.name.includes('Markus') || v.name.includes('Petra') || v.name.includes('Natural'))
  ) || voices.find((v) => v.lang.startsWith('de'));

  if (germanVoice) {
    utterance.voice = germanVoice;
  }

  utterance.onstart = () => {
    if (onStart) onStart();
  };

  utterance.onend = () => {
    if (onEnd) onEnd();
  };

  utterance.onerror = () => {
    if (onEnd) onEnd();
  };

  window.speechSynthesis.speak(utterance);
}

export function generateDjIntro(nextTitle: string, nextArtist: string, personalNote?: string | null): string {
  if (personalNote && personalNote.trim()) {
    const personalIntros = [
      `${personalNote.trim()}. Jetzt läuft ${nextTitle} von ${nextArtist}.`,
      `Für dein persönliches Radio: ${personalNote.trim()} – hier kommt ${nextTitle} von ${nextArtist}.`,
      `Gleich für dich: ${nextTitle} von ${nextArtist}. ${personalNote.trim()}.`,
    ];
    return personalIntros[Math.floor(Math.random() * personalIntros.length)];
  }
  const intros = [
    `Hier ist DJFantastix! Als nächstes spielt für dich ${nextTitle} von ${nextArtist}. Geniess die Musik!`,
    `MiaMusica Radio mit DJFantastix am Start! Jetzt am Start: ${nextTitle} von ${nextArtist}!`,
    `Willkommen zurück! Ich bin DJFantastix und spiele für dich jetzt ${nextTitle} von ${nextArtist}. Viel Spass!`,
    `DJFantastix für dich live auf MiaMusica! Gleich läuft ${nextTitle} von ${nextArtist}!`,
  ];
  return intros[Math.floor(Math.random() * intros.length)];
}

export default function DjSettingsModal({ isOpen, onClose }: DjSettingsModalProps) {
  const [mounted, setMounted] = useState(false);
  const [isSpeakingTest, setIsSpeakingTest] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const {
    crossfadeDuration,
    isDjEnabled,
    djFrequency,
    setCrossfadeDuration,
    toggleDjEnabled,
    setDjFrequency,
  } = usePlayerStore();

  if (!isOpen || !mounted) return null;

  const handleTestVoice = () => {
    setIsSpeakingTest(true);
    const sampleText = "Hallo! Hier ist DJFantastix! Dein Radio-Moderator auf MiaMusica. Ich bin bereit für die nächsten Hits!";
    speakDjAnnouncement(
      sampleText,
      () => setIsSpeakingTest(true),
      () => setIsSpeakingTest(false)
    );
  };

  const handleSetOnlyTransitions = () => {
    if (isDjEnabled) toggleDjEnabled(); // Turn off voice
    if (crossfadeDuration === 0) setCrossfadeDuration(3); // Ensure crossfade is active
  };

  const handleSetWithVoice = () => {
    if (!isDjEnabled) toggleDjEnabled(); // Turn on voice
    if (crossfadeDuration === 0) setCrossfadeDuration(3); // Ensure crossfade is active
  };

  const handleSetOff = () => {
    if (isDjEnabled) toggleDjEnabled(); // Turn off voice
    setCrossfadeDuration(0); // Turn off crossfade
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in font-mono">
      <div className="relative w-full max-w-lg max-h-[85vh] bg-[#0e071b]/95 border border-pink-500/50 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
              <Bot className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300 flex items-center gap-1.5">
                <span>DJ & Beat-Crossfade</span>
                <Sparkles className="w-4 h-4 text-cyan-300" />
              </h2>
              <p className="text-[10px] text-slate-400">Intelligenter Beat-Mixer & Radio Moderator</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Preset Mode Selection */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider">Schnell-Modus wählen</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <button
                onClick={handleSetOnlyTransitions}
                className={`p-3 rounded-2xl border transition text-left space-y-1 flex flex-col justify-between ${
                  !isDjEnabled && crossfadeDuration > 0
                    ? 'bg-gradient-to-br from-purple-950/80 to-cyan-950/60 border-cyan-400 shadow-[0_0_15px_rgba(0,240,255,0.3)]'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <MicOff className="w-4 h-4 text-cyan-300" />
                  {!isDjEnabled && crossfadeDuration > 0 && <Check className="w-3.5 h-3.5 text-cyan-300" />}
                </div>
                <div>
                  <p className="font-bold text-[11px] text-slate-100">Nur Übergänge</p>
                  <p className="text-[9px] text-slate-400">Ohne Stimme • Crossfade aktiv</p>
                </div>
              </button>

              <button
                onClick={handleSetWithVoice}
                className={`p-3 rounded-2xl border transition text-left space-y-1 flex flex-col justify-between ${
                  isDjEnabled && crossfadeDuration > 0
                    ? 'bg-gradient-to-br from-pink-950/80 to-purple-950/60 border-pink-400 shadow-[0_0_15px_rgba(255,0,127,0.3)]'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Radio className="w-4 h-4 text-pink-400" />
                  {isDjEnabled && crossfadeDuration > 0 && <Check className="w-3.5 h-3.5 text-pink-400" />}
                </div>
                <div>
                  <p className="font-bold text-[11px] text-slate-100">Mit DJ-Stimme</p>
                  <p className="text-[9px] text-slate-400">Moderator + Übergang</p>
                </div>
              </button>

              <button
                onClick={handleSetOff}
                className={`p-3 rounded-2xl border transition text-left space-y-1 flex flex-col justify-between ${
                  !isDjEnabled && crossfadeDuration === 0
                    ? 'bg-slate-800/80 border-slate-600 text-slate-200'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <VolumeX className="w-4 h-4 text-slate-400" />
                  {!isDjEnabled && crossfadeDuration === 0 && <Check className="w-3.5 h-3.5 text-slate-300" />}
                </div>
                <div>
                  <p className="font-bold text-[11px] text-slate-100">Vollständig Aus</p>
                  <p className="text-[9px] text-slate-400">Direkter Songwechsel</p>
                </div>
              </button>
            </div>
          </div>

          {/* DJFantastix Voice Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/40 border border-cyan-500/30">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
                <Radio className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>Radio-Moderator Stimme (DJFantastix)</span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono ${
                    isDjEnabled ? 'bg-pink-950 text-pink-300 border border-pink-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}>
                    {isDjEnabled ? '🎙️ Stimme Aktiv' : '🔇 Ohne Stimme'}
                  </span>
                </p>
                <p className="text-[10px] text-slate-400">
                  {isDjEnabled
                    ? 'Kündigt neue Songs sympathisch per Sprache an'
                    : 'Sprachedurchsagen ausgeschaltet (Stumm)'}
                </p>
              </div>
            </div>

            <button
              onClick={toggleDjEnabled}
              className={`w-12 h-6 rounded-full p-1 transition-colors duration-300 relative shrink-0 ${
                isDjEnabled ? 'bg-gradient-to-r from-pink-600 to-cyan-500 shadow-[0_0_10px_rgba(0,240,255,0.5)]' : 'bg-slate-800'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white transition-transform duration-300 ${
                  isDjEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Crossfade Duration Slider */}
          <div className="p-3.5 rounded-2xl bg-black/40 border border-pink-500/30 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-pink-400 flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-cyan-300" />
                <span>Beat-Crossfade Überblendung</span>
              </span>
              <span className="text-cyan-300 font-mono text-sm">{crossfadeDuration}s</span>
            </div>
            <p className="text-[10px] text-slate-400">
              Nahtloser Lautstärke-Wechsel zwischen endendem und neuem Song.
            </p>

            <input
              type="range"
              min="0"
              max="10"
              step="1"
              value={crossfadeDuration}
              onChange={(e) => setCrossfadeDuration(parseInt(e.target.value))}
              className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[9px] text-slate-500 font-mono">
              <span>0s (Aus)</span>
              <span>3s (Standard)</span>
              <span>6s</span>
              <span>10s (Max)</span>
            </div>
          </div>

          {/* Active Mode Info Alert */}
          {!isDjEnabled && crossfadeDuration > 0 && (
            <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/40 flex items-center gap-2.5 text-xs text-cyan-200">
              <MicOff className="w-4 h-4 text-cyan-300 shrink-0" />
              <span>
                <strong>Modus Aktiv:</strong> Automatische Überblendung ({crossfadeDuration}s) läuft rein instrumental ohne Sprachansagen.
              </span>
            </div>
          )}

          {/* DJ Announcement Frequency */}
          {isDjEnabled && (
            <div className="p-3.5 rounded-2xl bg-black/40 border border-purple-500/30 space-y-2">
              <p className="text-xs font-bold text-purple-300">Durchsagen-Häufigkeit</p>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                {[1, 3, 5].map((freq) => (
                  <button
                    key={freq}
                    onClick={() => setDjFrequency(freq)}
                    className={`py-2 px-3 rounded-xl border transition flex items-center justify-center gap-1 ${
                      djFrequency === freq
                        ? 'bg-gradient-to-r from-pink-600 to-purple-600 border-pink-400 text-white font-bold shadow-[0_0_10px_rgba(255,0,127,0.4)]'
                        : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {djFrequency === freq && <Check className="w-3.5 h-3.5 text-cyan-300" />}
                    <span>{freq === 1 ? 'Jeden Song' : `Alle ${freq} Songs`}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Test DJ Voice Button */}
          {isDjEnabled && (
            <div className="pt-1 flex justify-end">
              <button
                onClick={handleTestVoice}
                disabled={isSpeakingTest}
                className="w-full py-2.5 bg-gradient-to-r from-cyan-600 via-purple-600 to-pink-600 hover:from-cyan-500 hover:to-pink-500 text-white rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(0,240,255,0.4)]"
              >
                <Volume2 className={`w-4 h-4 ${isSpeakingTest ? 'animate-bounce text-cyan-300' : ''}`} />
                <span>{isSpeakingTest ? 'DJFantastix spricht...' : '🎤 DJFantastix Probe-Durchsage'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
