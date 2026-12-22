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
  Languages,
} from 'lucide-react';
import { PlatformKind, usePlatform } from '@/hooks/usePlatform';
import { SUPPORTED_LANGS, SupportedLang } from '@/lib/i18n';
import { useLangStore } from '@/store/useLangStore';

interface OnboardingIntroModalProps {
  open: boolean;
  onClose: () => void;
  onGoToImport: () => void;
  onOpenJukebox: () => void;
}

interface PlatformCopy {
  label: string;
  shortLabel: string;
  tagline: string;
  highlights: string[];
}

interface CoreStepCopy {
  badge: string;
  title: string;
  description: string;
  highlights: string[];
}

interface IntroLocaleCopy {
  step1Badge: string;
  langHeading: string;
  langHint: string;
  activeBadge: string;
  yourDeviceSuffix: string;
  highlightsPrefix: string;
  sharedCoreTitle: string;
  sharedCoreDesc: string;
  skipTitle: string;
  closeAria: string;
  stepAriaPrefix: string;
  back: string;
  skip: string;
  next: string;
  goToImport: string;
  testJukebox: string;
  letsGo: string;
  platforms: Record<PlatformKind, PlatformCopy>;
  coreSteps: CoreStepCopy[];
}

const PLATFORM_STYLE: Record<
  PlatformKind,
  {
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
    border: string;
  }
> = {
  mobile: {
    icon: Smartphone,
    accent: 'from-pink-500 to-cyan-500',
    border: 'border-cyan-400/50',
  },
  web: {
    icon: Globe,
    accent: 'from-purple-500 to-cyan-500',
    border: 'border-purple-400/50',
  },
  desktop: {
    icon: Monitor,
    accent: 'from-emerald-500 to-cyan-500',
    border: 'border-emerald-400/50',
  },
};

const CORE_STEP_STYLE: {
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  border: string;
}[] = [
  { icon: Disc3, accent: 'from-pink-500 to-purple-500', border: 'border-pink-500/40' },
  { icon: Users, accent: 'from-cyan-500 to-blue-500', border: 'border-cyan-500/40' },
  { icon: Palette, accent: 'from-emerald-500 to-cyan-500', border: 'border-emerald-500/40' },
  { icon: Smartphone, accent: 'from-amber-500 to-pink-500', border: 'border-amber-500/40' },
];

const INTRO_COPY: Record<SupportedLang, IntroLocaleCopy> = {
  de: {
    step1Badge: 'Schritt 1 von 5 · Willkommen & Highlights',
    langHeading: 'Sprache wählen',
    langHint: 'Später jederzeit im Profil umstellbar',
    activeBadge: 'Aktiv',
    yourDeviceSuffix: ' (dein Gerät)',
    highlightsPrefix: 'Highlights auf',
    sharedCoreTitle: 'Überall identisch (Daten & Prozesse):',
    sharedCoreDesc:
      'Deine gesamte Mediathek, Favoriten, Playlists, 24/7-Live-Radio, DJ Allegra & Familien-Party sind auf allen Geräten synchron.',
    skipTitle: 'Intro überspringen',
    closeAria: 'Intro schliessen',
    stepAriaPrefix: 'Schritt',
    back: 'Zurück',
    skip: 'Überspringen',
    next: 'Weiter',
    goToImport: 'Zu CD & Import',
    testJukebox: '🎰 Jukebox testen',
    letsGo: "Los geht's!",
    platforms: {
      mobile: {
        label: 'Mobile App / Handy',
        shortLabel: '📱 Handy',
        tagline: 'Aufgeräumt für unterwegs — mit Vollbild-Vinyl-Show & 14h-Flug-Modus.',
        highlights: [
          'Vollbild-Vinyl-Showcase & 20-Balken-Spektrum (1-Tap auf den Mini-Player)',
          '✈️ Flug-Modus (Reduce to the Max · 128k Offline-Pakete & OLED-Schwarz)',
          'Echte Handy-Kamera für den Live-Münzeinwurf in die Desktop-Jukebox',
        ],
      },
      web: {
        label: 'Webapp (PC & Tablet)',
        shortLabel: '🌐 Webapp',
        tagline: 'Sofort im Browser — volle Studio-Bühne & animierte 60-FPS-Welten.',
        highlights: [
          'Animierte 60-FPS-Themenwelten & 1956 Chrome Jukebox direkt im Browser',
          'Volle Studio-Player-Leiste (Wellenform, Karaoke, 3D-Visualizer, Equalizer)',
          'Bildschirmschoner-Modus (Zen-Mini-Player) ohne Installation auf jedem PC',
        ],
      },
      desktop: {
        label: 'Desktop Studio App',
        shortLabel: '🖥️ Desktop',
        tagline: 'Deine Musik-Zentrale mit lokalem Hardware-, CD- & Watch-Folder-Zugriff.',
        highlights: [
          'Automatischer Watch-Folder-Sync & schneller HTTPS-Delta-Abgleich im Hintergrund',
          'Audio- & MP3-CD-Ripper / -Brenner inkl. MusicBrainz-Cover & Metadaten',
          'Schwebendes System-Mini-Player-Fenster, Analog/USB-Studio & 60-FPS-Welten',
        ],
      },
    },
    coreSteps: [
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
      },
      {
        badge: 'Schritt 4 von 5 · Lebendige Themenwelten',
        title: 'Je mehr du hörst, desto mehr Welten erwachen',
        description:
          'Du startest im Original-Design (Synthwave Retro). Schon nach dem ersten Song schaltest du die ersten Klassiker frei — und mit jedem weiteren Song erwachen lebendige, musik-reaktive Themenwelten!',
        highlights: [
          '1–2 Songs: Hi-Fi Studio & 🎰 1956 Chrome Jukebox · 3 Songs: 🧝 Elfen Waldmagie',
          '6–15 Songs: ⛄ Jack Frost Winter, 🌺 Südsee-Lagune & 🌿 Reclaimed City',
          'Später warten 🤖 Scrapbot, 🎧 Teen DJ, 🌍 Erde aus dem Orbit & mehr',
        ],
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
      },
    ],
  },
  fr: {
    step1Badge: 'Étape 1 sur 5 · Bienvenue & Points forts',
    langHeading: 'Choisir la langue',
    langHint: 'Modifiable à tout moment dans le profil',
    activeBadge: 'Actif',
    yourDeviceSuffix: ' (votre appareil)',
    highlightsPrefix: 'Points forts sur',
    sharedCoreTitle: 'Identique partout (données & synchro) :',
    sharedCoreDesc:
      'Toute votre bibliothèque, vos favoris, playlists, radio 24/7, DJ Allegra et soirée famille restent synchronisés sur tous vos appareils.',
    skipTitle: "Passer l'introduction",
    closeAria: "Fermer l'introduction",
    stepAriaPrefix: 'Étape',
    back: 'Retour',
    skip: 'Passer',
    next: 'Suivant',
    goToImport: 'Vers CD & Import',
    testJukebox: '🎰 Tester le Jukebox',
    letsGo: "C'est parti !",
    platforms: {
      mobile: {
        label: 'App Mobile / Smartphone',
        shortLabel: '📱 Mobile',
        tagline: 'Épuré pour la route — vinyle plein écran & mode avion 14 h.',
        highlights: [
          'Vitrine vinyle plein écran & spectre 20 bandes (1 tap sur le mini-lecteur)',
          '✈️ Mode Avion (Reduce to the Max · packs hors ligne 128k & noir OLED)',
          'Caméra du téléphone pour insérer une pièce en direct dans le Jukebox Desktop',
        ],
      },
      web: {
        label: 'Webapp (PC & Tablette)',
        shortLabel: '🌐 Webapp',
        tagline: 'Directement dans le navigateur — scène studio & mondes animés 60 FPS.',
        highlights: [
          'Mondes thématiques 60 FPS & Jukebox Chrome 1956 dans le navigateur',
          'Barre studio complète (forme d’onde, karaoké, visualiseur 3D, égaliseur)',
          'Mode économiseur d’écran (mini-lecteur Zen) sans installation',
        ],
      },
      desktop: {
        label: 'Desktop Studio App',
        shortLabel: '🖥️ Desktop',
        tagline: 'Votre centrale musicale avec accès local aux CD, dossiers & matériel.',
        highlights: [
          'Synchronisation automatique des dossiers & delta HTTPS en arrière-plan',
          'Ripper / graveur CD audio & MP3 avec pochettes MusicBrainz automatiques',
          'Mini-lecteur flottant, studio analogique/USB & mondes 60 FPS',
        ],
      },
    },
    coreSteps: [
      {
        badge: 'Étape 2 sur 5 · Données & Contenus',
        title: 'Votre collection prête en quelques minutes',
        description:
          'Glissez-déposez vos dossiers musicaux dans le navigateur — ou insérez vos CD audio/MP3 dans l’app Desktop MiaMusica. Pochettes, année et ambiance (BPM/Mood) sont reconnues automatiquement.',
        highlights: [
          'Importer des dossiers entiers et sous-dossiers en 1 clic',
          'Importer vos CD audio & MP3 directement dans l’app Desktop',
          '100 % privé — vos fichiers restent sur votre appareil ou serveur',
        ],
      },
      {
        badge: 'Étape 3 sur 5 · Famille & Profils',
        title: 'Chaque membre de la famille a son propre profil',
        description:
          'Créez un lien d’invitation ou un QR code en 1 clic depuis votre profil. Chacun crée ses playlists, favoris, radios 24/7 et recommandations familiales.',
        highlights: [
          'Playlists, favoris & radio 24/7 propres à chaque membre',
          'QR code d’invitation à scanner directement sur smartphone',
          'Protection contre la suppression accidentelle de la musique des autres',
        ],
      },
      {
        badge: 'Étape 4 sur 5 · Mondes vivants',
        title: 'Plus vous écoutez, plus les mondes s’éveillent',
        description:
          'Vous démarrez avec le design original (Synthwave Retro). Dès le premier morceau, les classiques se débloquent — puis des univers réactifs à la musique prennent vie !',
        highlights: [
          '1–2 titres : Studio Hi-Fi & 🎰 Jukebox Chrome 1956 · 3 titres : 🧝 Forêt elfique',
          '6–15 titres : ⛄ Jack Frost, 🌺 Lagon tropical & 🌿 Reclaimed City',
          'Et ensuite 🤖 Scrapbot, 🎧 Teen DJ, 🌍 Terre depuis l’orbite et plus encore',
        ],
      },
      {
        badge: 'Étape 5 sur 5 · Écouter partout',
        title: 'À la maison, en route & sur les vols long-courriers',
        description:
          'Enregistrez titres, albums ou playlists hors ligne en 1 clic, écoutez ensemble dans toute la maison avec « Listen Together » ou activez le ✈️ Mode Avion.',
        highlights: [
          '✈️ Mode Avion (Reduce to the Max) & mode éco 128k en déplacement',
          'Jukebox rétro, vinyle plein écran & mode Voiture / Drive',
          'Apple CarPlay & Android Auto via l’API Subsonic intégrée',
        ],
      },
    ],
  },
  it: {
    step1Badge: 'Passo 1 di 5 · Benvenuto & Highlight',
    langHeading: 'Scegli la lingua',
    langHint: 'Modificabile in qualsiasi momento nel profilo',
    activeBadge: 'Attivo',
    yourDeviceSuffix: ' (il tuo dispositivo)',
    highlightsPrefix: 'Highlight su',
    sharedCoreTitle: 'Identico ovunque (dati e sincronizzazione):',
    sharedCoreDesc:
      'Tutta la tua libreria, preferiti, playlist, radio 24/7, DJ Allegra e feste in famiglia sono sempre sincronizzati su ogni dispositivo.',
    skipTitle: 'Salta introduzione',
    closeAria: 'Chiudi introduzione',
    stepAriaPrefix: 'Passo',
    back: 'Indietro',
    skip: 'Salta',
    next: 'Avanti',
    goToImport: 'Vai a CD & Import',
    testJukebox: '🎰 Prova il Jukebox',
    letsGo: 'Iniziamo!',
    platforms: {
      mobile: {
        label: 'App Mobile / Smartphone',
        shortLabel: '📱 Mobile',
        tagline: 'Essenziale in viaggio — vinile a tutto schermo e modalità aereo 14 ore.',
        highlights: [
          'Vinile a tutto schermo & spettro a 20 bande (1 tap sul mini-player)',
          '✈️ Modalità Aereo (Reduce to the Max · pacchetti offline 128k & nero OLED)',
          'Fotocamera del telefono per inserire la moneta live nel Jukebox Desktop',
        ],
      },
      web: {
        label: 'Webapp (PC & Tablet)',
        shortLabel: '🌐 Webapp',
        tagline: 'Subito nel browser — console studio completa e mondi animati a 60 FPS.',
        highlights: [
          'Mondi tematici a 60 FPS & 1956 Chrome Jukebox direttamente nel browser',
          'Barra studio completa (forma d’onda, karaoke, visualizzatore 3D, equalizzatore)',
          'Modalità salvaschermo (mini-player Zen) senza installazione',
        ],
      },
      desktop: {
        label: 'Desktop Studio App',
        shortLabel: '🖥️ Desktop',
        tagline: 'Il tuo centro musicale con accesso locale a CD, cartelle e hardware.',
        highlights: [
          'Sincronizzazione automatica cartelle & delta HTTPS rapido in background',
          'Ripper / masterizzatore CD audio & MP3 con copertine MusicBrainz',
          'Mini-player flottante, studio analogico/USB & mondi 60 FPS',
        ],
      },
    },
    coreSteps: [
      {
        badge: 'Passo 2 di 5 · Dati e Contenuti',
        title: 'La tua collezione pronta in pochi minuti',
        description:
          'Trascina intere cartelle musicali nel browser — oppure inserisci i tuoi CD audio o MP3 nella Desktop App MiaMusica. Copertine, anno e atmosfera (BPM/Mood) vengono riconosciuti in automatico.',
        highlights: [
          'Carica intere cartelle e sottocartelle con 1 clic',
          'Importa CD audio & MP3 direttamente dalla Desktop App',
          '100 % privato — i tuoi file restano sul tuo dispositivo o server',
        ],
      },
      {
        badge: 'Passo 3 di 5 · Famiglia e Profili',
        title: 'Ogni membro della famiglia ha il suo profilo',
        description:
          'Crea un link di invito o un QR code in 1 clic dal profilo. Ognuno può creare playlist, salvare preferiti, avviare radio 24/7 e consigliare brani alla famiglia.',
        highlights: [
          'Playlist, preferiti e radio 24/7 personali per ogni membro',
          'Scansiona il QR code di invito direttamente dallo smartphone',
          'Protezione eliminazione: nessuno cancella per errore la musica altrui',
        ],
      },
      {
        badge: 'Passo 4 di 5 · Mondi tematici vivi',
        title: 'Più ascolti, più mondi prendono vita',
        description:
          'Parti dal design originale (Synthwave Retro). Già dopo il primo brano sblocchi i primi classici — e brano dopo brano si risvegliano mondi reattivi alla musica!',
        highlights: [
          '1–2 brani: Hi-Fi Studio & 🎰 1956 Chrome Jukebox · 3 brani: 🧝 Foresta elfica',
          '6–15 brani: ⛄ Jack Frost, 🌺 Laguna tropicale & 🌿 Reclaimed City',
          'Più avanti ti aspettano 🤖 Scrapbot, 🎧 Teen DJ, 🌍 Terra dall’orbita e altri',
        ],
      },
      {
        badge: 'Passo 5 di 5 · Ascolta ovunque',
        title: 'A casa, in viaggio & sui voli di 14 ore',
        description:
          'Salva brani, album o playlist offline con 1 clic, ascolta in sincronia in tutta la casa con «Listen Together» o attiva la ✈️ Modalità Aereo.',
        highlights: [
          '✈️ Modalità Aereo (Reduce to the Max) & risparmio 128k in viaggio',
          'Jukebox retrò, vinile a tutto schermo & modalità Auto / Drive',
          'Apple CarPlay & Android Auto tramite API Subsonic integrata',
        ],
      },
    ],
  },
  rm: {
    step1Badge: 'Pass 1 da 5 · Bainvegni & Highlights',
    langHeading: 'Tscherner il lungatg',
    langHint: 'Sa vegnir midau da tut temps el profil',
    activeBadge: 'Activ',
    yourDeviceSuffix: ' (tiu apparat)',
    highlightsPrefix: 'Highlights sin',
    sharedCoreTitle: 'Identic dapertut (datas & process):',
    sharedCoreDesc:
      'Tia entira mediatheca, favorits, playlists, radio 24/7, DJ Allegra & festa da famiglia ein adina sincrons sin tut ils apparats.',
    skipTitle: 'Sursiglir l’intro',
    closeAria: 'Serrar l’intro',
    stepAriaPrefix: 'Pass',
    back: 'Anavos',
    skip: 'Sursiglir',
    next: 'Vinavon',
    goToImport: 'Tier CD & Import',
    testJukebox: '🎰 Emprovar la Jukebox',
    letsGo: 'Nus entschevein!',
    platforms: {
      mobile: {
        label: 'App Mobila / Telefonin',
        shortLabel: '📱 Mobil',
        tagline: 'Cler per da viadi — cun vinil sin l’entir visur & modus da sgul 14 uras.',
        highlights: [
          'Vinil sin l’entir visur & spectrum da 20 travs (1 tap sil mini-player)',
          '✈️ Modus da sgul (Reduce to the Max · pachets offline 128k & ner OLED)',
          'Camera dil telefonin per bittar ina muneida live ella Jukebox Desktop',
        ],
      },
      web: {
        label: 'Webapp (PC & Tablet)',
        shortLabel: '🌐 Webapp',
        tagline: 'Directamein el browser — tribuna da studio & munds animai 60 FPS.',
        highlights: [
          'Munds da tematica 60 FPS & 1956 Chrome Jukebox direct el browser',
          'Barra da studio cumpletta (fuorma d’uonda, karaoke, visualisader 3D, equaliser)',
          'Modus da screensaver (mini-player Zen) senza installaziun sin mintga PC',
        ],
      },
      desktop: {
        label: 'Desktop Studio App',
        shortLabel: '🖥️ Desktop',
        tagline: 'Tia centrala da musica cun access local a CDs, ordinaturs & hardware.',
        highlights: [
          'Sincronisaziun automatica d’ordinaturs & delta HTTPS el fund',
          'Ripper / barschader da CDs d’audio & MP3 cun cuvertas da MusicBrainz',
          'Mini-player flotont, studio analog/USB & munds 60 FPS',
        ],
      },
    },
    coreSteps: [
      {
        badge: 'Pass 2 da 5 · Datas & Cuntegns',
        title: 'Tia collecziun da musica pronta en minutas',
        description:
          'Tira entirs ordinaturs da musica per Drag & Drop el browser — ni metta en tia Desktop App da MiaMusica semplamein tias CDs d’audio ni MP3. Cuvertas, onn ed atmosfera (BPM/Mood) enconuscha MiaMusica automaticamein.',
        highlights: [
          'Cargar si entirs ordinaturs & sut-ordinaturs cun 1 clic',
          'Importar CDs d’audio & MP3 directamein ella Desktop App',
          '100 % privat — tias datotecas restan sin tiu apparat ni server',
        ],
      },
      {
        badge: 'Pass 3 da 5 · Famiglia & Profils',
        title: 'Mintga commember da famiglia ha siu agen profil',
        description:
          'Creescha el profil cun 1 clic in link d’invit ni in code QR. Aschia sa scadin far atgnas playlists, marcar favorits, entscheiver radios 24/7 e recumandar canzuns alla famiglia.',
        highlights: [
          'Atgnas playlists, favorits & radio 24/7 per mintga commember',
          'Scannar il code QR d’invit directamein sil telefonin',
          'Protecziun da stizzar: negin stizza per sbagl la musica d’auters',
        ],
      },
      {
        badge: 'Pass 4 da 5 · Munds da tematica vivs',
        title: 'Pli che ti tadlas, pli biars munds sedestan',
        description:
          'Ti entscheivas el design original (Synthwave Retro). Gia suenter l’emprema canzun dattan libers ils emprems classichers — e cun mintga canzun sedestan munds che reageschan silla musica!',
        highlights: [
          '1–2 canzuns: Hi-Fi Studio & 🎰 1956 Chrome Jukebox · 3 canzuns: 🧝 Guaud magic',
          '6–15 canzuns: ⛄ Jack Frost, 🌺 Laguna tropicala & 🌿 Reclaimed City',
          'Pli tard spetgan 🤖 Scrapbot, 🎧 Teen DJ, 🌍 Tiara ord l’orbit & dapli',
        ],
      },
      {
        badge: 'Pass 5 da 5 · Tadlar dapertut',
        title: 'A casa, da viadi & sin sguls da 14 uras',
        description:
          'Arcunescha canzuns, albums ni playlists cun 1 clic offline sil telefonin, tadla cun «Listen Together» sincron en l’entira casa ni activescha egl aviun il ✈️ Modus da sgul.',
        highlights: [
          '✈️ Modus da sgul (Reduce to the Max) & modus da spargn 128k per da viadi',
          'Jukebox retro, vinil sin l’entir visur & modus d’auto / Drive',
          'Apple CarPlay & Android Auto sur l’API Subsonic integrada',
        ],
      },
    ],
  },
};

export default function OnboardingIntroModal({
  open,
  onClose,
  onGoToImport,
  onOpenJukebox,
}: OnboardingIntroModalProps) {
  const { platform: detectedPlatform } = usePlatform();
  const { lang, setLang } = useLangStore();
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

  const copy = INTRO_COPY[lang] || INTRO_COPY.de;
  const totalSteps = copy.coreSteps.length + 1;
  const isPlatformStep = step === 0;
  const isLast = step === totalSteps - 1;
  const activePlatformCopy = copy.platforms[viewedPlatform];
  const activePlatformStyle = PLATFORM_STYLE[viewedPlatform];
  const coreStepCopy = !isPlatformStep ? copy.coreSteps[step - 1] : null;
  const coreStepStyle = !isPlatformStep ? CORE_STEP_STYLE[step - 1] : null;

  const headerAccent = isPlatformStep ? activePlatformStyle.accent : coreStepStyle!.accent;
  const cardBorder = isPlatformStep ? activePlatformStyle.border : coreStepStyle!.border;
  const Icon = isPlatformStep ? activePlatformStyle.icon : coreStepStyle!.icon;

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
          title={copy.skipTitle}
          aria-label={copy.closeAria}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 pr-8">
          <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-bold text-cyan-300">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {isPlatformStep ? copy.step1Badge : coreStepCopy!.badge}
          </span>
        </div>

        {isPlatformStep ? (
          <>
            {/* First-Launch Language Picker (DE / FR / IT / RM Sursilvan) */}
            <div className="rounded-2xl bg-slate-950/85 border border-cyan-500/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-cyan-200">
                  <Languages className="w-3.5 h-3.5 text-cyan-400" />
                  {copy.langHeading}
                </span>
                <span className="text-[10px] text-slate-400">{copy.langHint}</span>
              </div>
              <div
                role="group"
                aria-label="Sprache / Langue / Lingua / Lungatg"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
              >
                {SUPPORTED_LANGS.map((item) => {
                  const active = lang === item.code;
                  const compactLabel = item.code === 'rm' ? 'Sursilvan' : item.label;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLang(item.code)}
                      className={`px-2.5 py-2 rounded-xl text-left transition flex items-center justify-between gap-1.5 ${
                        active
                          ? 'bg-gradient-to-r from-cyan-500/30 to-pink-500/25 text-white border border-cyan-400/60 shadow-sm'
                          : 'bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/[0.08] border border-white/10'
                      }`}
                    >
                      <span className="text-[11px] font-bold truncate">{compactLabel}</span>
                      <span
                        className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                          active ? 'bg-cyan-400/25 text-cyan-100' : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {item.short}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Platform Switcher Pills (Auto-detected active device highlighted) */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950/80 border border-white/10">
              {(['mobile', 'web', 'desktop'] as PlatformKind[]).map((kind) => {
                const info = copy.platforms[kind];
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
                        {copy.activeBadge}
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
                  {activePlatformCopy.label}
                  {viewedPlatform === detectedPlatform ? copy.yourDeviceSuffix : ''}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {activePlatformCopy.tagline}
                </p>
              </div>
            </div>

            {/* Presentation-Specific Highlights */}
            <div className="space-y-2 bg-slate-950/75 border border-white/10 rounded-2xl p-3.5">
              <p className="text-[10px] uppercase tracking-widest font-bold text-cyan-300/90">
                {copy.highlightsPrefix} {activePlatformCopy.label}
              </p>
              {activePlatformCopy.highlights.map((item, idx) => (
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
                <strong className="text-white">{copy.sharedCoreTitle}</strong> {copy.sharedCoreDesc}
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
                  {coreStepCopy!.title}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">{coreStepCopy!.description}</p>
              </div>
            </div>

            {/* Highlights */}
            <div className="space-y-2 bg-slate-950/75 border border-slate-800/80 rounded-2xl p-3.5">
              {coreStepCopy!.highlights.map((item, idx) => (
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
              aria-label={`${copy.stepAriaPrefix} ${idx + 1}`}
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
              {copy.back}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="px-3 py-2 rounded-xl text-slate-400 hover:text-slate-200 text-xs font-bold transition"
            >
              {copy.skip}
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
                {copy.goToImport}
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
                  {copy.testJukebox}
                </button>
                <button
                  type="button"
                  onClick={handleFinish}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 hover:opacity-95 text-white text-xs font-bold transition"
                >
                  {copy.letsGo}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(totalSteps - 1, s + 1))}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 hover:opacity-95 text-white text-xs font-bold transition"
              >
                {copy.next}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
