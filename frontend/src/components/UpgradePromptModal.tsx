'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  X,
  Crown,
  Sparkles,
  Check,
  ShieldCheck,
  ExternalLink,
  HardDrive,
  Users,
  Music2,
} from 'lucide-react';
import {
  installFreemiumInterceptor,
  isSafeHttpsUrl,
  openBillingModal,
  subscribePaywallPrompt,
  type PaywallEventDetail,
} from '@/lib/freemiumEvents';
import { isNativeIosApp } from '@/lib/platform';
import { useLangStore } from '@/store/useLangStore';

interface FeatureCopy {
  title: string;
  subtitle: string;
  benefits: string[];
}

const FEATURE_COPY: Record<string, FeatureCopy> = {
  listen_together: {
    title: 'Gemeinsam hören (Listen Together)',
    subtitle: 'Hört Musik in Echtzeit synchron — im Wohnzimmer, unterwegs oder mit der ganzen Familie.',
    benefits: [
      'Synchronisierte Wiedergabe auf beliebig vielen Geräten',
      'Gemeinsame Warteschlange für Familie & Gäste',
      'Inkl. 100 GB Schweizer Cloud & bis zu 6 Familienmitglieder',
    ],
  },
  carplay_subsonic: {
    title: 'CarPlay & Subsonic-Streaming',
    subtitle: 'Nimm deine eigene Mediathek nahtlos mit ins Auto und in kompatible Subsonic-Apps.',
    benefits: [
      'Volle Subsonic-API-Unterstützung für CarPlay & externe Player',
      'Sicherer Zugriff auf deine Musik von überall',
      'Inkl. 100 GB Schweizer Cloud & alle 25+ Themenwelten',
    ],
  },
  audio_analysis_mood_radar: {
    title: 'Audio-Analyse & Mood-Radar',
    subtitle: 'Entdecke deine Sammlung neu mit automatischer Stimmungs-, BPM- und Energie-Erkennung.',
    benefits: [
      'Smarte Stimmungs-Filter & dynamische Mixes aus deinen eigenen Songs',
      'Automatische BPM- und Audio-Analyse für deine Mediathek',
      'Alle Pro-Features & Themenwelten direkt freigeschaltet',
    ],
  },
  family_multi_user: {
    title: 'Familien-Accounts (bis 6 Mitglieder)',
    subtitle: 'Jedes Familienmitglied erhält eigene Favoriten, Playlists und Themenwelten in einer gemeinsamen Cloud.',
    benefits: [
      'Bis zu 6 separate Profile mit QR-Einladung',
      '100 GB gemeinsamer Schweizer Cloud-Speicher inkl. Backups',
      'Listen Together, Familien-Tipps & alle 25+ Themenwelten',
    ],
  },
  cd_batch_rip: {
    title: 'CD Batch-Ripping',
    subtitle: 'Digitalisiere ganze CD-Regale komfortabel am Stück inkl. automatischer Cover- und Tag-Erkennung.',
    benefits: [
      'Automatisches Rippen & Einsortieren mehrerer CDs hintereinander',
      'Saubere Metadaten & Album-Cover direkt in deiner Mediathek',
      'Oder dauerhaft kostenlos beim eigenen Self-Hosting (Docker / Desktop)',
    ],
  },
  sweet_fades_auto_dj: {
    title: 'Sweet Fades & Auto-DJ',
    subtitle: 'Sanfte, taktgenaue Übergänge und intelligente Song-Auswahl wie beim Profi-DJ.',
    benefits: [
      'Automatische Sweet-Fade-Übergänge ohne stille Pausen',
      'Intelligenter Auto-DJ passend zu Tempo & Stimmung',
      'Alle Pro-Studio-Features & Themenwelten inklusive',
    ],
  },
  album_bulk_edit: {
    title: 'Album-Massenbearbeitung',
    subtitle: 'Pflege Metadaten, Cover, Genre und Erscheinungsjahr ganzer Alben in einem einzigen Schritt.',
    benefits: [
      'Alle Tracks eines Albums gleichzeitig aktualisieren',
      'Schnelle Ordnung auch bei grossen Musiksammlungen',
      'Inkl. Mediathek-Gesundheitswerkzeuge & Pro-Features',
    ],
  },
  offline_batch: {
    title: 'Offline-Batch-Download',
    subtitle: 'Lade ganze Alben und Playlists mit einem Klick für Flugreisen und Funklöcher herunter.',
    benefits: [
      'Komplette Alben & Playlists in einem Schritt offline speichern',
      'Automatischer Flugmodus ohne Unterbrechung',
      'Inkl. 100 GB Schweizer Cloud & bis zu 6 Familienmitglieder',
    ],
  },
  family_tips_memories: {
    title: 'Familien-Tipps & Erinnerungen',
    subtitle: 'Teile Lieblingssongs, Geschichten und musikalische Erinnerungen direkt im Familien-Feed.',
    benefits: [
      'Persönliche Song-Empfehlungen & Erinnerungen innerhalb der Familie',
      'Bis zu 6 Familienmitglieder in deiner geschützten Mediathek',
      '100 GB Schweizer Cloud inkl. aller 25+ Themenwelten',
    ],
  },
};

const CODE_COPY: Record<string, FeatureCopy> = {
  STORAGE_QUOTA_EXCEEDED: {
    title: 'Cloud-Speicherplatz erreicht',
    subtitle: 'Dein aktuelles Speicher-Kontingent ist voll — erweitere auf 100 GB Schweizer Family Cloud.',
    benefits: [
      '100 GB privater Musik-Speicher in der Schweiz inkl. Backups',
      'Bis zu 6 Familienmitglieder mit eigenen Profilen & Playlists',
      'Alle Pro-Features, CarPlay/Subsonic & alle 25+ Themenwelten',
    ],
  },
  MEMBER_LIMIT_REACHED: {
    title: 'Mitglieder-Limit erreicht',
    subtitle: 'Lade bis zu 6 Familienmitglieder mit eigenem Profil in deine gemeinsame Mediathek ein.',
    benefits: [
      'Bis zu 6 Familienmitglieder statt 1 Nutzer',
      '100 GB gemeinsamer Schweizer Cloud-Speicher',
      'Listen Together, Familien-Tipps & alle Pro-Features inklusive',
    ],
  },
};

const DEFAULT_COPY: FeatureCopy = {
  title: 'MiaMusica Pro & Family Cloud',
  subtitle: 'Schalte diese Funktion zusammen mit 100 GB Schweizer Cloud und allen Pro-Features frei.',
  benefits: [
    '100 GB Schweizer Cloud inkl. Backups & bis zu 6 Familienmitglieder',
    'Alle Pro-Features: CarPlay/Subsonic, Listen Together, Mood-Radar & mehr',
    'Alle 25+ Themenwelten sofort freigeschaltet',
  ],
};

function resolveCopy(detail: PaywallEventDetail): FeatureCopy {
  if (detail.code === 'STORAGE_QUOTA_EXCEEDED' || detail.code === 'MEMBER_LIMIT_REACHED') {
    return CODE_COPY[detail.code];
  }
  if (detail.feature && FEATURE_COPY[detail.feature]) {
    return FEATURE_COPY[detail.feature];
  }
  return DEFAULT_COPY;
}

export default function UpgradePromptModal() {
  const { lang, t } = useLangStore();
  const [detail, setDetail] = useState<PaywallEventDetail | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  useEffect(() => {
    installFreemiumInterceptor();
    return subscribePaywallPrompt((payload) => {
      setInlineNotice(null);
      setDetail(payload);
    });
  }, []);

  useEffect(() => {
    if (!detail) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetail(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail]);

  if (!detail) return null;
  // Apple App Store Guideline 3.1.1: never show external Stripe upgrade prompts inside native iOS app
  if (typeof window !== 'undefined' && isNativeIosApp()) return null;

  const copy = resolveCopy(detail);
  const isStorage = detail.code === 'STORAGE_QUOTA_EXCEEDED';
  const isMember = detail.code === 'MEMBER_LIMIT_REACHED';

  const handleClose = () => {
    setDetail(null);
    setInlineNotice(null);
  };

  const handleComparePlans = () => {
    setDetail(null);
    setInlineNotice(null);
    openBillingModal();
  };

  const handleQuickCheckout = async () => {
    setCheckoutBusy(true);
    setInlineNotice(null);
    try {
      const res = await axios.post(
        '/api/entitlements/checkout-url',
        { product: 'family_cloud', locale: lang },
        { withCredentials: true }
      );
      if (res.data?.configured && isSafeHttpsUrl(res.data?.checkout_url)) {
        window.open(res.data.checkout_url, '_blank', 'noopener,noreferrer');
        setDetail(null);
      } else {
        setDetail(null);
        openBillingModal();
      }
    } catch {
      setInlineNotice('Direkt-Checkout gerade nicht erreichbar — öffne die Plan-Übersicht...');
      window.setTimeout(() => {
        setDetail(null);
        openBillingModal();
      }, 650);
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-prompt-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-amber-500/35 bg-slate-950/95 text-slate-100 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative px-5 pt-5 pb-4 border-b border-slate-800/90 bg-gradient-to-br from-amber-500/15 via-indigo-500/10 to-slate-950">
          <button
            type="button"
            onClick={handleClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition"
            aria-label="Schliessen"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3 pr-8">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
              {isStorage ? (
                <HardDrive className="w-5 h-5 text-amber-300" />
              ) : isMember ? (
                <Users className="w-5 h-5 text-amber-300" />
              ) : (
                <Crown className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-400/30 mb-1.5">
                <Sparkles className="w-3 h-3" />
                Family Cloud &amp; Pro
              </span>
              <h2 id="upgrade-prompt-title" className="text-base sm:text-lg font-bold text-white leading-snug">
                {copy.title}
              </h2>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">{copy.subtitle}</p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {detail.message && (
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 leading-relaxed">
              {detail.message}
            </div>
          )}

          <ul className="space-y-2 text-xs text-slate-200">
            {copy.benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>

          {/* Trust Anchor */}
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="font-semibold text-emerald-100">Kein Risiko:</strong> Deine eigene Musik bleibt immer kostenlos abspielbar.
            </span>
          </div>

          {inlineNotice && (
            <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
              {inlineNotice}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleQuickCheckout}
              disabled={checkoutBusy}
              className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/15 transition disabled:opacity-60"
            >
              <Crown className="w-4 h-4" />
              <span>{checkoutBusy ? t.billingOpening : t.upgradeCta}</span>
              {!checkoutBusy && <ExternalLink className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleComparePlans}
              className="py-2.5 px-4 rounded-xl border border-slate-700 hover:border-slate-500 bg-slate-900/80 hover:bg-slate-800/90 text-slate-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Music2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Alle Pläne vergleichen</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
