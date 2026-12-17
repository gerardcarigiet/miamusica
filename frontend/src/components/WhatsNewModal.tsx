'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles, X, ShieldCheck, Compass, History } from 'lucide-react';

interface FeatureGuideItem {
  emoji: string;
  title: string;
  where: string;
  description: string;
}

const FEATURE_GUIDE: FeatureGuideItem[] = [
  {
    emoji: '💿',
    title: 'Musik importieren (CD & Ordner)',
    where: 'Menü → Musik hochladen / CD & Import',
    description:
      'Audio-CDs direkt in M4A oder verlustfreies FLAC einlesen oder komplette Album-Ordner per Drag & Drop hochladen. Vorhandene Titel werden nur ersetzt, wenn die neue Qualität besser ist.',
  },
  {
    emoji: '📱',
    title: 'Offline hören & Familien-Profile',
    where: '••• → Offline speichern · Tab ⭐ Favoriten',
    description:
      'Jedes Familienmitglied hat eigene Favoriten, Playlists und Offline-Songs. Installiere MiaMusica über „Zum Home-Bildschirm“ als App oder verbinde eine Subsonic-App (z. B. Amperfy) für CarPlay & Android Auto.',
  },
  {
    emoji: '🔊',
    title: '5-Band Equalizer & ReplayGain',
    where: 'Player → Extras → Equalizer & ReplayGain',
    description:
      'Gleicht Lautstärke-Unterschiede zwischen CD-Rips, MP3s und Downloads automatisch aus und bietet Klang-Presets (Bass Boost, Pop, Rock, Klassik, Vocal, Electronic) sowie 5 eigene Regler.',
  },
  {
    emoji: '🎤',
    title: 'Live-Karaoke-Songtexte',
    where: 'Player → Extras → Songtext (Lyrics)',
    description:
      'Synchronisierte Songtexte scrollen live zur Musik mit. Klicke auf eine beliebige Zeile, um sofort an diese Stelle im Song zu springen.',
  },
  {
    emoji: '🌌',
    title: '3D Visualizer & DJFantastix',
    where: 'Player → Extras → 3D Visualizer / DJ',
    description:
      'Vollbild-3D-Welten, die sich automatisch dem Genre und den Cover-Farben anpassen – plus DJFantastix mit Ansagen und nahtlosem Beat-Crossfade (0–10 s).',
  },
  {
    emoji: '🧠',
    title: 'Smart Mixe & Ähnliche Musik',
    where: 'Werkzeuge → Smart Mixe · ••• → Ähnliche Musik',
    description:
      'Automatische Mixe wie „Zuletzt hinzugefügt“, „Dauerbrenner“, „Unentdeckte Schätze“ und „Hi-Fi Studio“ sowie ein 1-Klick-Radio passend zu jedem Song.',
  },
  {
    emoji: '🎉',
    title: 'Party-Queue & MiaMusica Wrapped',
    where: 'Werkzeuge → Party-Queue / Wrapped',
    description:
      'Alle Familienmitglieder können vom Handy aus Songs in die gemeinsame Party-Warteschlange werfen und unter Wrapped ihre Top-Songs, Top-Künstler und Hörzeit ansehen.',
  },
  {
    emoji: '📊',
    title: 'Auto-Erkennung & Mediathek-Gesundheit',
    where: 'Werkzeuge → Mediathek-Gesundheit · ••• → Metadaten',
    description:
      'Erkennt fehlende Titel, Interpreten, Genres und Cover per Shazam, MusicBrainz und iTunes – und zeigt Speicherplatz, Format-Verteilung und fehlende Cover auf einen Blick.',
  },
];

interface ReleaseNote {
  version: string;
  date: string;
  tag: string;
  highlights: string[];
}

const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '2026-12-10 v6',
    date: '10. Dezember 2026',
    tag: '💿 Studio-Update: Direkt-CD-Import, Equalizer, Smart Mixe & Wrapped',
    highlights: [
      '💿 Direkt-Import ab Audio-CD: Erkennt eingelegte CDs automatisch, lädt Album-Daten & Cover über MusicBrainz (plus Shazam-Fallback) und rippt in M4A, FLAC oder MP3.',
      '🛡️ Intelligentes Qualitäts-Upgrade: Bereits vorhandene Songs werden automatisch erkannt und nur importiert, wenn die neue Datei eine bessere Qualität hat (Favoriten & Playlists bleiben erhalten).',
      '🔊 5-Band Equalizer & ReplayGain: Automatische Lautstärke-Angleichung und Klang-Presets direkt im Player.',
      '🧠 MiaMusica Studio Hub: Smart Mixe, „Ähnliche Musik“-Radio, gemeinsame Familien-Party-Queue, MiaMusica Wrapped und Mediathek-Gesundheit inkl. 1-Klick Cover-Loader.',
      '🎤 Karaoke-Upgrade: Klick auf eine Songtext-Zeile springt direkt an diese Stelle im Song.',
    ],
  },
  {
    version: '2026-09-13 v5',
    date: '13. September 2026',
    tag: '🎧 Sync-System & Aufgeräumtes 3-Ebenen-Layout',
    highlights: [
      '🧹 Aufgeräumtes 3-Ebenen Hauptmenü mit Tab-Navigation und zentralem ⚙️ Werkzeuge-Dropdown.',
      '📡 Hintergrund-Sync-System für zuverlässige Mediathek-Synchronisierung.',
      '🌌 Genre-Reaktive 3D Visualizer (6 WebGL/Three.js Themes).',
      '📊 Listensortierung & Play-Counter inkl. Backend-Play-Tracking.',
      '▶️ Hören Preview in Empfehlungen & Radio-Merkzettel.',
    ],
  },
  {
    version: '2026-09-13 v4',
    date: '13. September 2026',
    tag: '🌌 WOW-Update: 3D Visualizer, DJFantastix & Ambient Glow',
    highlights: [
      '🌌 Audio-Reaktiver 3D Visualizer im Vollbild.',
      '🎧 DJFantastix mit Sprachdurchsagen, Audio-Ducking & Beat-Crossfade.',
      '🎨 Ambient Glow passt die Farben dynamisch ans Album-Cover an.',
      '🏷️ ID3-Tag & Cover Sync direkt in MP3/FLAC/M4A Dateien.',
    ],
  },
];

const LATEST_VERSION = RELEASE_NOTES[0].version;

export default function WhatsNewModal({ isOpen, onClose }: { isOpen?: boolean; onClose?: () => void }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [tab, setTab] = useState<'discover' | 'changelog'>('discover');

  useEffect(() => {
    if (isOpen !== undefined) {
      setModalOpen(isOpen);
      return;
    }

    if (typeof window !== 'undefined') {
      const lastSeen = localStorage.getItem('miamusica_last_seen_version');
      if (lastSeen !== LATEST_VERSION) {
        setModalOpen(true);
      }
    }
  }, [isOpen]);

  const handleClose = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('miamusica_last_seen_version', LATEST_VERSION);
    }
    setModalOpen(false);
    if (onClose) onClose();
  };

  if (!modalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in font-mono">
      <div className="relative w-full max-w-2xl bg-[#0e071b]/95 border border-pink-500/50 rounded-3xl shadow-[0_0_35px_rgba(255,0,127,0.3)] overflow-hidden flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-pink-500/30 bg-gradient-to-r from-pink-950/40 via-purple-950/40 to-cyan-950/40 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-400">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-base font-black tracking-wider uppercase text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
                Jetzt entdecken
              </h2>
              <p className="text-[10px] text-slate-400">
                Alle Funktionen von MiaMusica im Überblick
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="flex gap-2 px-5 pt-3 pb-2 border-b border-slate-800/80 flex-shrink-0">
          <button
            onClick={() => setTab('discover')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              tab === 'discover'
                ? 'bg-gradient-to-r from-pink-600/30 to-cyan-600/30 border border-cyan-400/50 text-cyan-200'
                : 'bg-slate-900/60 border border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Alle Funktionen (Intro)</span>
          </button>
          <button
            onClick={() => setTab('changelog')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              tab === 'changelog'
                ? 'bg-gradient-to-r from-pink-600/30 to-purple-600/30 border border-pink-400/50 text-pink-200'
                : 'bg-slate-900/60 border border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Neuheiten ({LATEST_VERSION})</span>
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {tab === 'discover' ? (
            <>
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-cyan-950/50 via-purple-950/40 to-pink-950/40 border border-cyan-500/30 text-xs text-slate-200 leading-relaxed">
                Willkommen bei <strong className="text-cyan-300">MiaMusica</strong> – eurer privaten, werbefreien Familien-Musikapp. Hier findest du alle Highlights und wo sie sich in der App verstecken:
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {FEATURE_GUIDE.map((item) => (
                  <div
                    key={item.title}
                    className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 hover:border-pink-500/40 transition space-y-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{item.emoji}</span>
                      <h3 className="text-xs font-bold text-slate-100">{item.title}</h3>
                    </div>
                    <p className="text-[10px] text-cyan-300/90 font-bold">{item.where}</p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{item.description}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {RELEASE_NOTES.map((note) => (
                <div
                  key={note.version}
                  className="p-4 rounded-2xl bg-slate-900/70 border border-purple-500/30 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cyan-300">{note.version}</span>
                    <span className="text-[10px] text-slate-400">{note.date}</span>
                  </div>
                  <p className="text-xs font-bold text-pink-300">{note.tag}</p>
                  <ul className="space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
                    {note.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-pink-500/20 bg-[#0a0514] flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>100 % privat · Werbefrei · Für die ganze Familie</span>
          </div>
          <button
            onClick={handleClose}
            className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold transition shadow-md shadow-pink-500/20"
          >
            Los geht’s!
          </button>
        </div>
      </div>
    </div>
  );
}
