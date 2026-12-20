'use client';

import React, { useEffect, useState } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import {
  Disc3,
  Users,
  Smartphone,
  Globe,
  Monitor,
  Palette,
  ArrowRight,
  ArrowLeft,
  X,
  Sparkles,
  Check,
  Layers,
} from 'lucide-react';
import { PlatformKind, usePlatform } from '@/hooks/usePlatform';

interface OnboardingIntroModalProps {
  open: boolean;
  onClose: () => void;
  onGoToImport: () => void;
  onOpenJukebox: () => void;
}

const PLATFORM_HIGHLIGHTS: Record<
  PlatformKind,
  {
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    tagline: string;
    accent: string;
    border: string;
    highlights: string[];
  }
> = {
  mobile: {
    label: 'Mobile App / Handy',
    shortLabel: '📱 Handy',
    icon: Smartphone,
    tagline: 'Aufgeräumt für unterwegs — mit Vollbild-Vinyl-Show & 14h-Flug-Modus.',
    accent: 'from-pink-500 to-cyan-500',
    border: 'border-cyan-400/50',
    highlights: [
      'Vollbild-Vinyl-Showcase & 20-Balken-Spektrum (1-Tap auf den Mini-Player)',
      '✈️ Flug-Modus (Reduce to the Max · 128k Offline-Pakete & OLED-Schwarz)',
      'Echte Handy-Kamera für den Live-Münzeinwurf in die Desktop-Wurlitzer',
    ],
  },
  web: {
    label: 'Webapp (PC & Tablet)',
    shortLabel: '🌐 Webapp',
    icon: Globe,
    tagline: 'Sofort im Browser — volle Studio-Bühne & animierte 60-FPS-Welten.',
    accent: 'from-purple-500 to-cyan-500',
    border: 'border-purple-400/50',
    highlights: [
      'Animierte 60-FPS-Themenwelten & Wurlitzer-Chrom-Münzschlitz im Browser',
      'Volle Studio-Player-Leiste (Wellenform, Karaoke, 3D-Visualizer, Equalizer)',
      'Bildschirmschoner-Modus (Zen-Mini-Player) ohne Installation auf jedem PC',
    ],
  },
  desktop: {
    label: 'Desktop Studio App',
    shortLabel: '🖥️ Desktop',
    icon: Monitor,
    tagline: 'Deine Musik-Zentrale mit lokalem Hardware-, CD- & Watch-Folder-Zugriff.',
    accent: 'from-emerald-500 to-cyan-500',
    border: 'border-emerald-400/50',
    highlights: [
      'Automatischer Watch-Folder-Sync & schneller HTTPS-Delta-Abgleich im Hintergrund',
      'Audio- & MP3-CD-Ripper / -Brenner inkl. MusicBrainz-Cover & Metadaten',
      'Schwebendes System-Mini-Player-Fenster, Analog/USB-Studio & 60-FPS-Welten',
    ],
  },
};

const CORE_STEPS = [
  {
    badge: 'Schritt 2 von 5 · Daten & Inhalte',
    title: 'Deine Musiksammlung, in Minuten bereit',
    description:
      'Ziehe ganze Musikordner per Drag & Drop in den Browser — oder lege in der MiaMusica Desktop-App einfach deine Audio- oder MP3-CDs ein. Cover, Erscheinungsjahr und Stimmung (BPM/Mood) erkennt MiaMusica automatisch.',
    highlights: [
      'Ganze Ordner & Unterordner mit 1 Klick hochladen',
      'Audio- & MP3-CDs in der Desktop-App direkt importieren',
      '100 % privat — deine Dateien bleiben auf deinem Gerät oder Server',
    ],
    icon: Disc3,
    accent: 'from-pink-500 to-purple-500',
    border: 'border-pink-500/40',
  },
  {
    badge: 'Schritt 3 von 5 · Familie & Prozesse',
    title: 'Jedes Familienmitglied hat sein eigenes Profil',
    description:
      'Erstelle im Profil mit 1 Klick einen persönlichen Einladungs-Link oder QR-Code. So kann jeder eigene Playlists bauen, Favoriten merken, 24/7-Sender starten und Songs als Familien-Tipp empfehlen.',
    highlights: [
      'Eigene Playlists, Favoriten & 24/7-Live-Radio pro Familienmitglied',
      'Einladungs-QR-Code direkt auf dem Handy scannen',
      'Löschschutz: Niemand löscht versehentlich fremde Musik',
    ],
    icon: Users,
    accent: 'from-cyan-500 to-blue-500',
    border: 'border-cyan-500/40',
  },
  {
    badge: 'Schritt 4 von 5 · Lebendige Themenwelten',
    title: 'Je mehr du hörst, desto mehr Welten erwachen',
    description:
      'Du startest im Original-Design (Synthwave Retro). Schon nach dem ersten Song schaltest du die ersten Klassiker frei — und mit jedem weiteren Song erwachen lebendige, musik-reaktive Themenwelten!',
    highlights: [
      '1–2 Songs: Hi-Fi Studio & 🎰 Wurlitzer 1956 · 3 Songs: 🧝 Elfen Waldmagie',
      '6–15 Songs: ⛄ Jack Frost Winter, 🌺 Südsee-Lagune & 🌿 Reclaimed City',
      'Später warten 🤖 Scrapbot, 🎧 Teen DJ, 🌍 Erde aus dem Orbit & mehr',
    ],
    icon: Palette,
    accent: 'from-emerald-500 to-cyan-500',
    border: 'border-emerald-500/40',
  },
  {
    badge: 'Schritt 5 von 5 · Überall hören',
    title: 'Zuhause, unterwegs & auf 14-Stunden-Flügen',
    description:
      'Speichere Songs, Alben oder Playlists mit 1 Klick offline aufs Handy, höre über «Listen Together» synchron im ganzen Haus oder aktiviere im Flugzeug den ✈️ Flug-Modus.',
    highlights: [
      '✈️ Flug-Modus (Reduce to the Max) & 128k-Sparmodus für unterwegs',
      'Retro-Jukebox, Vollbild-Vinyl-Showcase & Auto-/Drive-Modus',
      'Apple CarPlay & Android Auto über integrierte Subsonic-API',
    ],
    icon: Smartphone,
    accent: 'from-amber-500 to-pink-500',
    border: 'border-amber-500/40',
  },
];

export default function OnboardingIntroModal({
  open,
  onClose,
  onGoToImport,
  onOpenJukebox,
}: OnboardingIntroModalProps) {
  const { platform: detectedPlatform } = usePlatform();
  const [step, setStep] = useState(0);
  const [viewedPlatform, setViewedPlatform] = useState<PlatformKind>(detectedPlatform);

  const handleFinish = () => {
    setStep(0);
    onClose();
  };

  useEscapeClose(open, handleFinish);

  useEffect(() => {
    if (open) {
      setViewedPlatform(detectedPlatform);
    }
  }, [open, detectedPlatform]);

  if (!open) return null;

  const totalSteps = CORE_STEPS.length + 1;
  const isPlatformStep = step === 0;
  const isLast = step === totalSteps - 1;
  const activePlatformInfo = PLATFORM_HIGHLIGHTS[viewedPlatform];
  const coreStep = !isPlatformStep ? CORE_STEPS[step - 1] : null;

  const headerAccent = isPlatformStep ? activePlatformInfo.accent : coreStep!.accent;
  const cardBorder = isPlatformStep ? activePlatformInfo.border : coreStep!.border;
  const Icon = isPlatformStep ? activePlatformInfo.icon : coreStep!.icon;

  return (
    <div
      className="fixed inset-0 z-[230] flex items-center justify-center p-3.5 sm:p-4 bg-black/85 backdrop-blur-xl font-sans sm:font-mono"
      onClick={handleFinish}
    >
      <div
        className={`w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#0e071b]/95 border ${cardBorder} rounded-3xl p-5 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl relative`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleFinish}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition"
          title="Intro überspringen"
          aria-label="Intro schliessen"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 pr-8">
          <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-bold text-cyan-300">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {isPlatformStep
              ? `Schritt 1 von ${totalSteps} · Deine Präsentationsform`
              : coreStep!.badge}
          </span>
        </div>

        {isPlatformStep ? (
          <>
            {/* Platform Switcher Pills (Auto-detected active device highlighted) */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950/80 border border-white/10">
              {(['mobile', 'web', 'desktop'] as PlatformKind[]).map((kind) => {
                const info = PLATFORM_HIGHLIGHTS[kind];
                const isSelected = viewedPlatform === kind;
                const isHere = detectedPlatform === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setViewedPlatform(kind)}
                    className={`px-2 py-2 rounded-xl text-[11px] font-bold transition flex flex-col items-center justify-center gap-0.5 ${
                      isSelected
                        ? 'bg-gradient-to-r from-pink-600/35 via-purple-600/35 to-cyan-500/35 text-white border border-cyan-400/50'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <span>{info.shortLabel}</span>
                    {isHere && (
                      <span className="text-[9px] uppercase tracking-wider text-emerald-300 font-semibold">
                        Aktiv
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Visual Header for selected platform */}
            <div className="flex items-start gap-3.5">
              <div
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br ${headerAccent} flex items-center justify-center text-white shadow-lg flex-shrink-0`}
              >
                <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-base sm:text-lg font-bold sm:font-black text-white leading-tight">
                  {activePlatformInfo.label}
                  {viewedPlatform === detectedPlatform ? ' (dein Gerät)' : ''}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {activePlatformInfo.tagline}
                </p>
              </div>
            </div>

            {/* Presentation-Specific Highlights */}
            <div className="space-y-2 bg-slate-950/75 border border-white/10 rounded-2xl p-3.5">
              <p className="text-[10px] uppercase tracking-widest font-bold text-cyan-300/90">
                Highlights auf {activePlatformInfo.label}
              </p>
              {activePlatformInfo.highlights.map((item, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-xs text-slate-100">
                  <span className="mt-0.5 w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center flex-shrink-0">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                  <span>{item}</span>
                </div>
              ))}
            </div>

            {/* Shared Core Data & Processes Banner */}
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/10 text-[11px] text-slate-300">
              <Layers className="w-4 h-4 text-pink-400 flex-shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">Überall identisch (Daten &amp; Prozesse):</strong>{' '}
                Deine gesamte Mediathek, Favoriten, Playlists, 24/7-Live-Radio, DJ Allegra &amp; Familien-Party sind auf allen Geräten synchron.
              </span>
            </div>
          </>
        ) : (
          <>
            {/* Visual Header */}
            <div className="flex items-start gap-4">
              <div
                className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${headerAccent} flex items-center justify-center text-white shadow-lg flex-shrink-0`}
              >
                <Icon className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base sm:text-lg font-bold sm:font-black text-white leading-tight">
                  {coreStep!.title}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">{coreStep!.description}</p>
              </div>
            </div>

            {/* Highlights */}
            <div className="space-y-2 bg-slate-950/75 border border-slate-800/80 rounded-2xl p-3.5">
              {coreStep!.highlights.map((item, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-xs text-slate-200">
                  <span className="mt-0.5 w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center flex-shrink-0">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Progress Dots */}
        <div className="flex items-center justify-center gap-2">
          {Array.from({ length: totalSteps }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setStep(idx)}
              className={`h-2 rounded-full transition-all ${
                idx === step ? 'w-7 bg-cyan-400' : 'w-2 bg-slate-700 hover:bg-slate-500'
              }`}
              aria-label={`Schritt ${idx + 1}`}
            />
          ))}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 pt-1">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-xs font-bold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Zurück
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="px-3 py-2 rounded-xl text-slate-400 hover:text-slate-200 text-xs font-bold transition"
            >
              Überspringen
            </button>
          )}

          <div className="flex items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                onClick={() => {
                  handleFinish();
                  onGoToImport();
                }}
                className="px-3 py-2 rounded-xl bg-slate-900 border border-cyan-500/40 text-cyan-300 hover:bg-slate-800 text-xs font-bold transition"
              >
                Zu CD &amp; Import
              </button>
            )}
            {isLast ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleFinish();
                    onOpenJukebox();
                  }}
                  className="px-3 py-2 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-xs font-bold transition"
                >
                  🎰 Jukebox testen
                </button>
                <button
                  type="button"
                  onClick={handleFinish}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 hover:opacity-95 text-white text-xs font-bold transition"
                >
                  Los geht&apos;s!
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(totalSteps - 1, s + 1))}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 hover:opacity-95 text-white text-xs font-bold transition"
              >
                Weiter
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
