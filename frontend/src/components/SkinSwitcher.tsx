'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Crown, Flame, Gift, Lock, Palette, Pin, Sparkles, Star, Unlock, X, Zap } from 'lucide-react';
import {
  fetchEntitlementsFromServer,
  getEarlyAdopterFlag,
  getIndividuallyUnlockedSkins,
  getRecordedPlays,
  getSkinRequiredPlays,
  getUnlockAllOverride,
  instantUnlockSkin,
  isSkinUnlocked,
  setAllWorldsPassOnServer,
} from '@/lib/skinProgression';

export type SkinId =
  | 'synthwave'
  | 'cupertino'
  | 'starbridge'
  | 'blockworld'
  | 'walnut'
  | 'winamp'
  | 'paper'
  | 'cartoon'
  | 'elven'
  | 'christmas'
  | 'winter'
  | 'steampunk'
  | 'antarctica'
  | 'earth_orbit'
  | 'moon'
  | 'matrix'
  | 'dystopic'
  | 'wurlitzer'
  | 'scrapbot'
  | 'teendj'
  | 'ocean'
  | 'wildwest'
  | 'iss'
  | 'drift'
  | 'kpop'
  | 'rollerdisco'
  | 'fireplace';

export interface SkinOption {
  id: SkinId;
  label: string;
  short: string;
  emoji: string;
  tagline: string;
  dot: string;
  previewBg: string;
  previewBorder: string;
  previewAccent: string;
}

export const SKINS: SkinOption[] = [
  {
    id: 'synthwave',
    label: 'Synthwave Retro',
    short: 'Retro',
    emoji: '🌆',
    tagline: 'Original · 80er Neon & Vinyl',
    dot: '#ff007f',
    previewBg: 'linear-gradient(135deg, #1b0933, #0a0512)',
    previewBorder: '#ff007f',
    previewAccent: '#00f0ff',
  },
  {
    id: 'fireplace',
    label: 'Kaminfeuer',
    short: 'Kamin',
    emoji: '🔥',
    tagline: 'Klassiker · Knisterndes Alpen-Kaminfeuer & warme Glut',
    dot: '#f97316',
    previewBg: 'linear-gradient(135deg, #3b1406, #120704)',
    previewBorder: '#f97316',
    previewAccent: '#fbbf24',
  },
  {
    id: 'wurlitzer',
    label: '1956 Chrome Jukebox',
    short: 'Jukebox',
    emoji: '🎰',
    tagline: 'Klassische 50er-Chrom-Jukebox mit Münzschlitz & Vinyl-Wechsler',
    dot: '#f59e0b',
    previewBg: 'linear-gradient(135deg, #451a03, #1c0805)',
    previewBorder: '#f59e0b',
    previewAccent: '#ef4444',
  },
  {
    id: 'steampunk',
    label: 'Steampunk Manufaktur',
    short: 'Steam',
    emoji: '⚙️',
    tagline: 'Messing-Zahnräder, Nieten & Dampf',
    dot: '#c8963e',
    previewBg: 'linear-gradient(135deg, #2d1a0e, #130c07)',
    previewBorder: '#c8963e',
    previewAccent: '#f5c362',
  },
  {
    id: 'christmas',
    label: 'Weihnachten',
    short: 'Xmas',
    emoji: '🎄',
    tagline: 'Schneefall, Lichterkette & Zuckerstange',
    dot: '#dc2626',
    previewBg: 'linear-gradient(135deg, #0f2e1e, #450a0a)',
    previewBorder: '#facc15',
    previewAccent: '#fde047',
  },
  {
    id: 'winter',
    label: 'Jack Frost Winter',
    short: 'Frost',
    emoji: '⛄',
    tagline: 'Tanzender Jack-Frost-Schneemann, Polarlichter & Eiszauber',
    dot: '#38bdf8',
    previewBg: "linear-gradient(135deg, rgba(6,18,38,0.38), rgba(8,28,52,0.78)), url('/skins/winter-frost.webp') center/cover",
    previewBorder: '#38bdf8',
    previewAccent: '#7dd3fc',
  },
  {
    id: 'elven',
    label: 'Elfen Waldmagie',
    short: 'Elfen',
    emoji: '🧝',
    tagline: 'Zauberwald, Waldtiere & fliegende Leucht-Elfen',
    dot: '#e5c158',
    previewBg: "linear-gradient(135deg, rgba(3,18,12,0.38), rgba(4,24,18,0.75)), url('/skins/elven-forest.webp') center/cover",
    previewBorder: '#e5c158',
    previewAccent: '#6ee7b7',
  },
  {
    id: 'starbridge',
    label: 'Starbridge LCARS',
    short: 'LCARS',
    emoji: '🚀',
    tagline: 'Raumschiff-Brücke & Warp-Konsole',
    dot: '#ff9900',
    previewBg: 'linear-gradient(135deg, #000000, #120d1a)',
    previewBorder: '#ff9900',
    previewAccent: '#cc99ff',
  },
  {
    id: 'blockworld',
    label: 'BlockWorld 8-Bit',
    short: 'Block',
    emoji: '🧱',
    tagline: 'Voxel-Steine, Wolken & XP-Balken',
    dot: '#55ff55',
    previewBg: 'linear-gradient(135deg, #3a3530, #262320)',
    previewBorder: '#55aa33',
    previewAccent: '#55ff55',
  },
  {
    id: 'cartoon',
    label: 'Cartoon / Scratch',
    short: 'Comic',
    emoji: '🎨',
    tagline: 'Gekippte Comic-Karten & Boing-Effekt',
    dot: '#ff8c1a',
    previewBg: 'linear-gradient(135deg, #fffef0, #ffd500)',
    previewBorder: '#111827',
    previewAccent: '#ff8c1a',
  },
  {
    id: 'cupertino',
    label: 'Cupertino Glass',
    short: 'iOS',
    emoji: '🍎',
    tagline: 'Schwebendes Apple-Milchglas (Hell)',
    dot: '#fa243c',
    previewBg: 'linear-gradient(135deg, #ffffff, #e5e5ea)',
    previewBorder: '#d1d1d6',
    previewAccent: '#fa243c',
  },
  {
    id: 'walnut',
    label: 'Hi-Fi Walnut 1978',
    short: 'Hi-Fi',
    emoji: '📻',
    tagline: 'Walnuss-Holz, Alu & warmes VU-Gold',
    dot: '#d97706',
    previewBg: 'linear-gradient(135deg, #3c2214, #1f1712)',
    previewBorder: '#b47b3a',
    previewAccent: '#fbbf24',
  },
  {
    id: 'winamp',
    label: 'Classic MP3 1999',
    short: '99er',
    emoji: '💚',
    tagline: 'Stahl-Blende & Matrix-Grün LCD',
    dot: '#00ff41',
    previewBg: 'linear-gradient(135deg, #23262c, #0d0f12)',
    previewBorder: '#5c6370',
    previewAccent: '#00ff41',
  },
  {
    id: 'paper',
    label: 'Tageslicht Paper',
    short: 'Paper',
    emoji: '☀️',
    tagline: 'Maximaler Kontrast für Garten & Sonne',
    dot: '#1d4ed8',
    previewBg: 'linear-gradient(135deg, #faf7f2, #e7e2d9)',
    previewBorder: '#a8a29e',
    previewAccent: '#1d4ed8',
  },
  {
    id: 'antarctica',
    label: 'Antarctica Eissturm',
    short: 'Antarktis',
    emoji: '🐻‍❄️',
    tagline: 'Live-Schneesturm, Eisbär im Gegenwind & Eisglas',
    dot: '#38bdf8',
    previewBg: "linear-gradient(135deg, rgba(4,20,38,0.38), rgba(6,24,44,0.76)), url('/skins/antarctica-blizzard.webp') center/cover",
    previewBorder: '#7dd3fc',
    previewAccent: '#38bdf8',
  },
  {
    id: 'earth_orbit',
    label: 'Erde im Orbit',
    short: 'Orbit',
    emoji: '🌍',
    tagline: 'Live 3D-Globus · dreht sich in Echtzeit (Tag/Nacht)',
    dot: '#22d3ee',
    previewBg: "linear-gradient(135deg, rgba(2,6,17,0.4), rgba(2,6,17,0.7)), url('/skins/earth-orbit-day.webp') center/cover",
    previewBorder: '#38bdf8',
    previewAccent: '#22d3ee',
  },
  {
    id: 'moon',
    label: 'Mond-Mission',
    short: 'Mond',
    emoji: '🌕',
    tagline: 'Echtes Mond-Foto, Astronaut & Erdaufgang',
    dot: '#e2e8f0',
    previewBg: "linear-gradient(135deg, rgba(8,10,16,0.45), rgba(8,10,16,0.75)), url('/skins/moon-mission.webp') center/cover",
    previewBorder: '#cbd5e1',
    previewAccent: '#fbbf24',
  },
  {
    id: 'matrix',
    label: 'Matrix Code',
    short: 'Matrix',
    emoji: '🟢',
    tagline: 'Fallender grüner Digital-Regen & Terminal',
    dot: '#00ff41',
    previewBg: 'linear-gradient(135deg, #000000, #02200a)',
    previewBorder: '#00ff41',
    previewAccent: '#00ff41',
  },
  {
    id: 'dystopic',
    label: 'Reclaimed City',
    short: 'Naturstadt',
    emoji: '🌿',
    tagline: 'Verlassene Stadt · Natur, Vögel & Schmetterlinge erobern alles zurück',
    dot: '#34d399',
    previewBg: "linear-gradient(135deg, rgba(6,24,18,0.38), rgba(8,28,20,0.78)), url('/skins/reclaimed-city.webp') center/cover",
    previewBorder: '#34d399',
    previewAccent: '#fde047',
  },
  {
    id: 'scrapbot',
    label: 'Scrapbot · Trash-Planet',
    short: 'Scrapbot',
    emoji: '🤖',
    tagline: 'Kleiner Retro-Roboter mit Kassetten-Herz, Staub & Sonnenschein',
    dot: '#f59e0b',
    previewBg: "linear-gradient(135deg, rgba(28,18,8,0.38), rgba(20,14,6,0.78)), url('/skins/scrapbot-world.webp') center/cover",
    previewBorder: '#f59e0b',
    previewAccent: '#4ade80',
  },
  {
    id: 'teendj',
    label: 'Teen DJ · Live Booth',
    short: 'Teen DJ',
    emoji: '🎧',
    tagline: 'Teenager-DJ am Mischpult · bewegt sich live im Takt zur Musik',
    dot: '#ec4899',
    previewBg: "linear-gradient(135deg, rgba(26,8,44,0.38), rgba(14,5,28,0.78)), url('/skins/teen-dj-booth.webp') center/cover",
    previewBorder: '#ec4899',
    previewAccent: '#22d3ee',
  },
  {
    id: 'ocean',
    label: 'Südsee-Lagune',
    short: 'Südsee',
    emoji: '🌺',
    tagline: 'Lebensfreudige Insel-Tänzerin, Türkis-Lagune & Hibiskus-Brise',
    dot: '#14b8a6',
    previewBg: "linear-gradient(135deg, rgba(5,32,39,0.34), rgba(4,22,28,0.78)), url('/skins/ocean-island.webp') center/cover",
    previewBorder: '#2dd4bf',
    previewAccent: '#fb7185',
  },
  {
    id: 'wildwest',
    label: 'Wild-West Lagerfeuer',
    short: 'Western',
    emoji: '🤠',
    tagline: 'Zwei Western-Kumpels löffeln Chili-Bohnen aus der Pfanne am Feuer',
    dot: '#ea580c',
    previewBg: "linear-gradient(135deg, rgba(28,12,5,0.36), rgba(18,8,4,0.8)), url('/skins/wild-west.webp') center/cover",
    previewBorder: '#f97316',
    previewAccent: '#fde047',
  },
  {
    id: 'iss',
    label: 'ISS Zero-G Festtage',
    short: 'ISS',
    emoji: '🛰️',
    tagline: 'Raumstation-Wissenschaftler in Rentier-Anzug & Santa-Mütze schwebend',
    dot: '#38bdf8',
    previewBg: "linear-gradient(135deg, rgba(6,16,34,0.36), rgba(4,12,26,0.82)), url('/skins/iss-holiday.webp') center/cover",
    previewBorder: '#38bdf8',
    previewAccent: '#ef4444',
  },
  {
    id: 'drift',
    label: 'Midnight Drift · Nitro',
    short: 'Drift',
    emoji: '🏎️',
    tagline: 'Street-Racer mit Unterboden-Neon, NOS-Flammen & Live-Drehzahlmesser',
    dot: '#22d3ee',
    previewBg: "linear-gradient(135deg, rgba(6,12,24,0.34), rgba(4,8,16,0.84)), url('/skins/midnight-drift.webp') center/cover",
    previewBorder: '#22d3ee',
    previewAccent: '#ef4444',
  },
  {
    id: 'kpop',
    label: 'K-Pop Cyber-Stage',
    short: 'K-Pop',
    emoji: '⚡',
    tagline: 'High-Fashion Gloss-Idol, Spiegelbühne, Laser & schwingende Lightsticks',
    dot: '#ec4899',
    previewBg: "linear-gradient(135deg, rgba(20,5,30,0.34), rgba(10,3,18,0.84)), url('/skins/kpop-stage.webp') center/cover",
    previewBorder: '#ec4899',
    previewAccent: '#e2e8f0',
  },
  {
    id: 'rollerdisco',
    label: 'Neon Roller-Disco',
    short: 'Roller',
    emoji: '🛼',
    tagline: 'Moderne Rollschuh-Disco · Discokugel, LED-Rollen & Beat-Lichtshow',
    dot: '#22d3ee',
    previewBg: "linear-gradient(135deg, rgba(16,8,38,0.34), rgba(6,4,18,0.84)), url('/skins/roller-disco-thumb.jpg') center/cover",
    previewBorder: '#22d3ee',
    previewAccent: '#ec4899',
  },
];

const STORAGE_KEY = 'miamusica_skin_v1';
const WISH_SKIN_KEY = 'miamusica_wish_skin_v1';
const PINNED_SKINS_KEY = 'miamusica_pinned_skins_v1';

type CardRarity = 'basis' | 'selten' | 'episch' | 'legendaer';

function getCardRarity(requiredPlays: number): {
  id: CardRarity;
  label: string;
  badgeClass: string;
  frameGlow: string;
  holo: boolean;
} {
  if (requiredPlays === 0) {
    return {
      id: 'basis',
      label: 'Basis',
      badgeClass: 'bg-slate-800/90 text-slate-200 border-slate-500/60',
      frameGlow: 'rgba(148,163,184,0.35)',
      holo: false,
    };
  }
  if (requiredPlays <= 15) {
    return {
      id: 'selten',
      label: 'Selten',
      badgeClass: 'bg-sky-500/25 text-sky-200 border-sky-400/60',
      frameGlow: 'rgba(56,189,248,0.45)',
      holo: false,
    };
  }
  if (requiredPlays <= 45) {
    return {
      id: 'episch',
      label: 'Episch',
      badgeClass: 'bg-purple-500/30 text-purple-200 border-purple-400/70',
      frameGlow: 'rgba(192,132,252,0.55)',
      holo: true,
    };
  }
  return {
    id: 'legendaer',
    label: 'Legendär',
    badgeClass: 'bg-amber-500/30 text-amber-200 border-amber-300/80',
    frameGlow: 'rgba(251,191,36,0.68)',
    holo: true,
  };
}

export function applySkinToDocument(skin: SkinId) {
  if (typeof document === 'undefined') return;
  if (skin === 'synthwave') {
    document.documentElement.removeAttribute('data-skin');
  } else {
    document.documentElement.setAttribute('data-skin', skin);
  }
}

export function loadSavedSkin(): SkinId {
  if (typeof window === 'undefined') return 'cupertino';
  try {
    const raw = localStorage.getItem(STORAGE_KEY) as SkinId | null;
    if (raw && SKINS.some((s) => s.id === raw)) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'cupertino';
}

const SKIN_USAGE_KEY = 'miamusica_skin_usage_v1';
const CURATED_TOP_SKINS: SkinId[] = [
  'synthwave',
  'fireplace',
  'earth_orbit',
  'walnut',
  'elven',
  'ocean',
  'winter',
  'cupertino',
];

interface SkinSwitcherProps {
  compact?: boolean;
}

export default function SkinSwitcher({ compact = false }: SkinSwitcherProps) {
  const [skin, setSkin] = useState<SkinId>('synthwave');
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [plays, setPlays] = useState(0);
  const [unlockAll, setUnlockAll] = useState(false);
  const [unlockedSkins, setUnlockedSkins] = useState<SkinId[]>([]);
  const [earlyAdopter, setEarlyAdopter] = useState(true);
  const [instantUnlockTarget, setInstantUnlockTarget] = useState<SkinOption | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockToastSkin, setUnlockToastSkin] = useState<SkinOption | null>(null);
  const [wishSkin, setWishSkin] = useState<SkinId | null>(null);
  const [pinnedSkins, setPinnedSkins] = useState<SkinId[]>([]);
  const [deckFilter, setDeckFilter] = useState<'all' | 'unlocked' | 'locked' | 'legendaer' | 'episch'>('all');
  const [showAllSkins, setShowAllSkins] = useState(false);
  const [skinUsage, setSkinUsage] = useState<Record<string, number>>({});
  const [boosterDrawing, setBoosterDrawing] = useState(false);
  const [boosterPull, setBoosterPull] = useState<SkinOption | null>(null);

  useEffect(() => {
    setMounted(true);
    const saved = loadSavedSkin();
    setSkin(saved);
    applySkinToDocument(saved);
    try {
      const savedWish = localStorage.getItem(WISH_SKIN_KEY) as SkinId | null;
      if (savedWish && SKINS.some((s) => s.id === savedWish)) setWishSkin(savedWish);
      const rawPinned = JSON.parse(localStorage.getItem(PINNED_SKINS_KEY) || '[]');
      if (Array.isArray(rawPinned)) {
        setPinnedSkins(rawPinned.filter((id: string) => SKINS.some((s) => s.id === id)).slice(0, 3) as SkinId[]);
      }
      const rawUsage = JSON.parse(localStorage.getItem(SKIN_USAGE_KEY) || '{}');
      if (rawUsage && typeof rawUsage === 'object') {
        setSkinUsage(rawUsage as Record<string, number>);
      }
    } catch {
      // ignore
    }
    const refreshProgress = () => {
      setPlays(getRecordedPlays());
      setUnlockAll(getUnlockAllOverride());
      setUnlockedSkins(getIndividuallyUnlockedSkins());
      setEarlyAdopter(getEarlyAdopterFlag());
    };
    refreshProgress();
    fetchEntitlementsFromServer();

    const onUnlocked = (ev: Event) => {
      const detail = (ev as CustomEvent<{ skins?: SkinId[] }>).detail;
      const firstId = detail?.skins?.[0];
      if (!firstId) return;
      const found = SKINS.find((s) => s.id === firstId);
      if (found) {
        setUnlockToastSkin(found);
        window.setTimeout(() => {
          setUnlockToastSkin((cur) => (cur?.id === found.id ? null : cur));
        }, 8000);
      }
    };

    window.addEventListener('miamusica:skin-progress-updated', refreshProgress);
    window.addEventListener('miamusica:skin-unlocked', onUnlocked);
    return () => {
      window.removeEventListener('miamusica:skin-progress-updated', refreshProgress);
      window.removeEventListener('miamusica:skin-unlocked', onUnlocked);
    };
  }, []);

  useEffect(() => {
    if (galleryOpen) {
      fetchEntitlementsFromServer();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setGalleryOpen(false);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    } else {
      setInstantUnlockTarget(null);
      setUnlockError(null);
    }
  }, [galleryOpen]);

  const isCardUnlocked = (id: SkinId) => {
    if (isSkinUnlocked(id, plays, unlockAll, unlockedSkins)) return true;
    // Wunschthema 2x Boost: double play progress toward your chosen wish card!
    if (wishSkin === id) {
      const req = getSkinRequiredPlays(id);
      if (req > 0 && plays * 2 >= req) return true;
    }
    return false;
  };

  const toggleWishSkin = (id: SkinId) => {
    const next = wishSkin === id ? null : id;
    setWishSkin(next);
    try {
      if (next) localStorage.setItem(WISH_SKIN_KEY, next);
      else localStorage.removeItem(WISH_SKIN_KEY);
    } catch {
      // ignore
    }
  };

  const togglePinSkin = (id: SkinId) => {
    setPinnedSkins((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [id, ...prev].slice(0, 3);
      try {
        localStorage.setItem(PINNED_SKINS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleDrawBooster = () => {
    if (boosterDrawing) return;
    const pool = SKINS.filter((s) => isCardUnlocked(s.id) && s.id !== skin);
    if (pool.length === 0) return;
    setBoosterDrawing(true);
    setBoosterPull(null);
    window.setTimeout(() => {
      const picked = pool[Math.floor(Math.random() * pool.length)];
      setBoosterPull(picked);
      setBoosterDrawing(false);
      selectSkin(picked.id, true);
    }, 650);
  };

  const selectSkin = (next: SkinId, forceUnlocked = false) => {
    if (!forceUnlocked && !isCardUnlocked(next)) return;
    setSkin(next);
    applySkinToDocument(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
      setSkinUsage((prev) => {
        const updated = { ...prev, [next]: (prev[next] || 0) + 1 };
        try {
          localStorage.setItem(SKIN_USAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    } catch {
      // ignore
    }
    fetch('/api/extras/global-trends/pulse-skin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ skin: next }),
    }).catch(() => {});
    fetch('/api/extras/audio-prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ skin: next }),
    }).catch(() => {});
  };

  const toggleUnlockAll = async () => {
    const next = !unlockAll;
    setUnlockBusy(true);
    setUnlockError(null);
    const res = await setAllWorldsPassOnServer(next);
    setUnlockBusy(false);
    if (!res.ok) {
      setUnlockError(res.error || 'Aktion fehlgeschlagen.');
      return;
    }
    setUnlockAll(next);
  };

  const handleInstantUnlockSingle = async (target: SkinOption) => {
    setUnlockBusy(true);
    setUnlockError(null);
    const res = await instantUnlockSkin(target.id);
    setUnlockBusy(false);
    if (!res.ok) {
      setUnlockError(res.error || 'Freischaltung fehlgeschlagen.');
      return;
    }
    setInstantUnlockTarget(null);
    selectSkin(target.id, true);
  };

  const handleInstantUnlockAll = async (activateTarget?: SkinOption | null) => {
    setUnlockBusy(true);
    setUnlockError(null);
    const res = await setAllWorldsPassOnServer(true);
    setUnlockBusy(false);
    if (!res.ok) {
      setUnlockError(res.error || 'Freischaltung fehlgeschlagen.');
      return;
    }
    setUnlockAll(true);
    setInstantUnlockTarget(null);
    if (activateTarget) {
      selectSkin(activateTarget.id, true);
    }
  };

  const sortedSkins = [...SKINS].sort(
    (a, b) => getSkinRequiredPlays(a.id) - getSkinRequiredPlays(b.id)
  );
  const unlockedCount = SKINS.filter((s) => isCardUnlocked(s.id)).length;
  const current = SKINS.find((s) => s.id === skin) || SKINS[0];
  const pinnedList = pinnedSkins
    .map((id) => SKINS.find((s) => s.id === id))
    .filter((s): s is SkinOption => Boolean(s) && isCardUnlocked(s!.id));
  const wishOption = wishSkin ? SKINS.find((s) => s.id === wishSkin) || null : null;

  const filteredSkins = sortedSkins.filter((item) => {
    const unlocked = isCardUnlocked(item.id);
    const rarity = getCardRarity(getSkinRequiredPlays(item.id)).id;
    if (deckFilter === 'unlocked') return unlocked;
    if (deckFilter === 'locked') return !unlocked;
    if (deckFilter === 'legendaer') return rarity === 'legendaer';
    if (deckFilter === 'episch') return rarity === 'episch';
    return true;
  });

  // Curated Top-8 view (most-used themes + curated classics + active skin) unless user clicks "Alle anzeigen"
  const top8Set = new Set<SkinId>([skin]);
  const rankedByUsage = [...SKINS]
    .sort((a, b) => {
      const ua = skinUsage[a.id] || 0;
      const ub = skinUsage[b.id] || 0;
      if (ua !== ub) return ub - ua;
      const ca = CURATED_TOP_SKINS.indexOf(a.id);
      const cb = CURATED_TOP_SKINS.indexOf(b.id);
      return (ca === -1 ? 999 : ca) - (cb === -1 ? 999 : cb);
    })
    .map((s) => s.id);
  for (const id of rankedByUsage) {
    if (top8Set.size >= 8) break;
    top8Set.add(id);
  }
  const isCuratedMode = deckFilter === 'all' && !showAllSkins;
  const visibleSkins = isCuratedMode
    ? filteredSkins.filter((s) => top8Set.has(s.id))
    : filteredSkins;

  const unlockToast =
    unlockToastSkin && mounted && !compact
      ? createPortal(
          <div className="fixed bottom-24 right-4 z-[260] max-w-xs bg-[#0e071b]/95 border-2 border-emerald-400/70 rounded-2xl p-3.5 shadow-2xl backdrop-blur-xl text-slate-100 animate-bounce">
            <div className="flex items-start gap-2.5">
              <span className="text-2xl flex-shrink-0">{unlockToastSkin.emoji}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-mono uppercase tracking-widest text-emerald-300 font-bold">
                  🎉 Neue Themenwelt freigeschaltet!
                </p>
                <p className="text-xs font-black text-white truncate">{unlockToastSkin.label}</p>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      selectSkin(unlockToastSkin.id);
                      setUnlockToastSkin(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-mono font-black transition"
                  >
                    Jetzt aktivieren
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnlockToastSkin(null)}
                    className="px-2 py-1 rounded-lg text-slate-400 hover:text-white text-[10px] font-mono"
                  >
                    Später
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  const galleryModal =
    galleryOpen && mounted
      ? createPortal(
          <div
            className="fixed inset-0 z-[250] flex items-center justify-center px-3 sm:px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/80 backdrop-blur-md"
            onClick={() => setGalleryOpen(false)}
          >
            <div
              className="w-full max-w-5xl max-h-[84dvh] flex flex-col bg-[#0b0618]/98 border border-cyan-500/50 rounded-3xl shadow-2xl text-slate-100 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Fixed Top Header (always visible, never scrolls away) */}
              {(() => {
                const lockedCount = SKINS.length - unlockedCount;
                const hasLockedSkins = lockedCount > 0;
                return (
                  <div className="flex-shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 sm:px-6 py-3 bg-[#0e071d]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Sparkles className="w-4 h-4 text-amber-400 flex-shrink-0" />
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-white truncate">
                          Themenwelten{hasLockedSkins ? ` (${unlockedCount}/${SKINS.length})` : ''}
                        </h2>
                        {hasLockedSkins && (
                          <p className="text-[11px] text-slate-400 truncate">
                            Noch {lockedCount} zum Freispielen · {plays} Songs gehört
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={boosterDrawing || unlockedCount < 2}
                        onClick={handleDrawBooster}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-pink-600/25 to-purple-600/25 hover:from-pink-600/45 hover:to-purple-600/45 border border-pink-400/50 text-pink-100 text-[11px] font-mono font-bold transition disabled:opacity-40"
                        title="Aktiviert zufällig eine deiner Themenwelten"
                      >
                        <Gift className={`w-3.5 h-3.5 text-amber-300 ${boosterDrawing ? 'animate-spin' : ''}`} />
                        <span>{boosterDrawing ? 'Wähle...' : 'Zufall'}</span>
                      </button>
                      {hasLockedSkins && !unlockAll && (
                        <button
                          type="button"
                          disabled={unlockBusy}
                          onClick={toggleUnlockAll}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/25 text-[11px] font-mono font-bold transition"
                          title="Alle Themenwelten sofort freischalten"
                        >
                          <Zap className="w-3 h-3" />
                          <span>Alle freischalten</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setGalleryOpen(false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-rose-600/90 border border-slate-700 hover:border-rose-400/70 text-slate-200 hover:text-white text-xs font-mono font-bold transition"
                        aria-label="Themenwelten schliessen"
                      >
                        <X className="w-4 h-4" />
                        <span className="hidden sm:inline">Schliessen</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Scrollable Card Deck Content */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">

              {/* Booster Pull Celebration Banner */}
              {boosterPull && (
                <div className="rounded-2xl border border-pink-400/60 bg-gradient-to-r from-pink-600/20 via-purple-600/20 to-cyan-600/20 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono">
                    ✨ Booster gezogen: <strong className="text-white">{boosterPull.emoji} {boosterPull.label}</strong> wurde direkt aktiviert!
                  </span>
                  <button
                    type="button"
                    onClick={() => setBoosterPull(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Compact Pinned Quick-Start Strip (only visible when at least 1 skin is pinned) */}
              {pinnedList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold mr-1">
                    <Pin className="w-3 h-3" />
                    Schnellstart:
                  </span>
                  {pinnedList.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectSkin(p.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold transition ${
                        skin === p.id
                          ? 'bg-cyan-500/25 border-cyan-300 text-white shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                          : 'bg-slate-900/90 border-slate-700 text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      <span>{p.emoji}</span>
                      <span>{p.short}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Active Wunsch-Boost Strip (only visible when there are still locked skins) */}
              {SKINS.length - unlockedCount > 0 && wishOption && !isCardUnlocked(wishOption.id) && (
                <div className="rounded-xl bg-amber-950/35 border border-amber-500/35 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-100">
                  <span className="flex items-center gap-1.5 truncate">
                    <Flame className="w-3.5 h-3.5 text-amber-300 flex-shrink-0" />
                    <span className="truncate">
                      <strong>2× Wunsch-Boost:</strong> {wishOption.emoji} {wishOption.label} — noch{' '}
                      <strong className="text-amber-300">
                        {Math.max(1, Math.ceil((getSkinRequiredPlays(wishOption.id) - plays * 2) / 2))} Songs
                      </strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleWishSkin(wishOption.id)}
                    className="text-slate-400 hover:text-white text-[10px] underline flex-shrink-0"
                  >
                    Ändern
                  </button>
                </div>
              )}

              {/* Rarity & Collection Filter Pills (locked/unlocked filters only shown when locked skins exist) */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold">
                {(
                  SKINS.length - unlockedCount > 0
                    ? ([
                        { id: 'all', label: `Alle (${SKINS.length})` },
                        { id: 'unlocked', label: `✓ Frei (${unlockedCount})` },
                        { id: 'locked', label: `🔒 Gesperrt (${SKINS.length - unlockedCount})` },
                        { id: 'legendaer', label: '🟡 Legendär' },
                        { id: 'episch', label: '🟣 Episch' },
                      ] as const)
                    : ([
                        { id: 'all', label: `Alle (${SKINS.length})` },
                        { id: 'legendaer', label: '🟡 Legendär' },
                        { id: 'episch', label: '🟣 Episch' },
                      ] as const)
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setDeckFilter(f.id)}
                    className={`px-2.5 py-1 rounded-full border transition ${
                      deckFilter === f.id
                        ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                        : 'bg-slate-900/80 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {instantUnlockTarget && (
                <div className="rounded-2xl border border-amber-400/60 bg-gradient-to-br from-amber-500/15 via-[#170c2b] to-cyan-500/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-2xl flex-shrink-0">{instantUnlockTarget.emoji}</span>
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-widest text-amber-300 font-bold">
                          ⚡ Sofort freischalten
                        </p>
                        <h3 className="text-sm font-black text-white truncate">
                          {instantUnlockTarget.label}
                        </h3>
                        <p className="text-[11px] text-slate-300">
                          Noch{' '}
                          <strong className="text-amber-200">
                            {Math.max(0, getSkinRequiredPlays(instantUnlockTarget.id) - plays)} Songs
                          </strong>{' '}
                          hören zum kostenlosen Erspielen — oder jetzt sofort aktivieren:
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInstantUnlockTarget(null);
                        setUnlockError(null);
                      }}
                      className="p-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 text-[11px] text-emerald-200">
                    ✨ <strong>Dauerhaft kostenlos:</strong> Alle Themenwelten gehören zu MiaMusica (Open Source) — erspiel sie dir beim Hören oder schalte sie direkt frei.
                  </div>

                  {unlockError && (
                    <p className="text-[11px] text-rose-300 font-mono">{unlockError}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={unlockBusy}
                      onClick={() => handleInstantUnlockSingle(instantUnlockTarget)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-mono font-black transition disabled:opacity-50"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Diese Welt sofort freischalten (gratis)</span>
                    </button>
                    <button
                      type="button"
                      disabled={unlockBusy}
                      onClick={() => handleInstantUnlockAll(instantUnlockTarget)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/60 text-cyan-100 text-xs font-mono font-bold transition disabled:opacity-50"
                    >
                      <Crown className="w-3.5 h-3.5 text-amber-300" />
                      <span>Alle {SKINS.length} Welten freischalten (gratis)</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {visibleSkins.map((item) => {
                  const cardIndex = sortedSkins.findIndex((s) => s.id === item.id) + 1;
                  const cardNum = `#${String(cardIndex).padStart(2, '0')}`;
                  const active = skin === item.id;
                  const required = getSkinRequiredPlays(item.id);
                  const unlocked = isCardUnlocked(item.id);
                  const isWished = wishSkin === item.id;
                  const isPinned = pinnedSkins.includes(item.id);
                  const effectivePlays = isWished ? plays * 2 : plays;
                  const remainingRaw = Math.max(0, required - effectivePlays);
                  const remainingSongs = isWished ? Math.ceil(remainingRaw / 2) : remainingRaw;
                  const progressPct = required > 0 ? Math.min(100, Math.round((effectivePlays / required) * 100)) : 100;
                  const rarity = getCardRarity(required);

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (unlocked) {
                          selectSkin(item.id);
                        } else {
                          setUnlockError(null);
                          setInstantUnlockTarget(item);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (unlocked) {
                            selectSkin(item.id);
                          } else {
                            setUnlockError(null);
                            setInstantUnlockTarget(item);
                          }
                        }
                      }}
                      className={`tcg-card group text-left rounded-2xl p-2 border-2 relative overflow-hidden cursor-pointer flex flex-col justify-between bg-[#0f0a1e] ${
                        !unlocked
                          ? 'opacity-85 hover:opacity-100'
                          : active
                          ? 'ring-2 ring-cyan-300'
                          : ''
                      }`}
                      style={{
                        borderColor: active ? '#22d3ee' : unlocked ? item.previewBorder : isWished ? '#fbbf24' : 'rgba(148,163,184,0.38)',
                        boxShadow: active || rarity.holo ? `0 10px 26px -8px ${rarity.frameGlow}` : undefined,
                      }}
                    >
                      {/* Holographic Foil Shimmer Overlay on Epic & Legendary Cards */}
                      {rarity.holo && (
                        <div className="tcg-holo-foil pointer-events-none absolute inset-0 opacity-45 group-hover:opacity-80 transition-opacity" />
                      )}

                      {/* Top TCG Header Strip: Card Number + Rarity Badge + Pin/Active */}
                      <div className="relative z-10 flex items-center justify-between gap-1 mb-1.5 px-0.5">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-[9px] font-mono font-black text-slate-400">{cardNum}</span>
                          <span className={`px-1.5 py-0.5 rounded-full border text-[8px] font-mono font-black uppercase tracking-wider ${rarity.badgeClass}`}>
                            {rarity.label}
                          </span>
                        </div>
                        {unlocked ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinSkin(item.id);
                              }}
                              className={`p-1 rounded-full border transition ${
                                isPinned
                                  ? 'bg-cyan-500/30 border-cyan-300 text-cyan-200'
                                  : 'bg-black/45 border-slate-700 text-slate-400 hover:text-cyan-200'
                              }`}
                              title={isPinned ? 'Aus 3er-Schnellstart entfernen' : 'Ins 3er-Schnellstart-Deck pinnen'}
                            >
                              <Pin className="w-2.5 h-2.5" />
                            </button>
                            {active && (
                              <span className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                                <Check className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/70 border border-slate-600 text-[8px] font-mono font-bold text-amber-300">
                            <Lock className="w-2.5 h-2.5" />
                            {required}
                          </span>
                        )}
                      </div>

                      {/* TCG Framed Artwork Window */}
                      <div
                        className={`relative z-10 h-24 sm:h-28 w-full rounded-xl border border-white/15 overflow-hidden flex items-end justify-between p-2 ${
                          !unlocked ? 'grayscale-[35%] group-hover:grayscale-0 transition-all' : ''
                        }`}
                        style={{ background: item.previewBg }}
                      >
                        <span className="text-2xl drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">{item.emoji}</span>
                        {isWished && !unlocked && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[8px] font-mono font-black uppercase shadow">
                            ⚡ 2× Boost
                          </span>
                        )}
                        {unlocked && required === 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-black/60 text-[8px] font-mono font-bold text-cyan-200 border border-cyan-400/40">
                            Original
                          </span>
                        )}
                      </div>

                      {/* TCG Card Body & Footer */}
                      <div className="relative z-10 pt-2 px-0.5 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="text-xs font-black text-white truncate">{item.label}</p>
                          <p className="text-[10px] leading-snug text-slate-300 mt-0.5 line-clamp-2 min-h-[26px]">
                            {!unlocked
                              ? `Noch ${remainingSongs} ${remainingSongs === 1 ? 'Song' : 'Songs'}${isWished ? ' (2× Boost!)' : ''}`
                              : item.tagline}
                          </p>
                        </div>

                        <div className="mt-2 space-y-1.5">
                          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: unlocked ? '100%' : `${Math.max(8, progressPct)}%`,
                                backgroundColor: unlocked ? item.previewAccent : isWished ? '#fbbf24' : '#f59e0b',
                              }}
                            />
                          </div>

                          {!unlocked && (
                            <div className="grid grid-cols-2 gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleWishSkin(item.id);
                                }}
                                className={`inline-flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg border text-[9px] font-mono font-bold transition ${
                                  isWished
                                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                                    : 'bg-slate-900/90 hover:bg-amber-500/20 text-amber-200 border-amber-400/40'
                                }`}
                                title="Als Wunschthema markieren: gehörte Songs zählen doppelt!"
                              >
                                <Star className="w-2.5 h-2.5 fill-current" />
                                <span>{isWished ? '2× Aktiv' : '2× Boost'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUnlockError(null);
                                  setInstantUnlockTarget(item);
                                }}
                                className="inline-flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-400 text-cyan-200 hover:text-slate-950 border border-cyan-400/50 text-[9px] font-mono font-bold transition"
                              >
                                <Zap className="w-2.5 h-2.5" />
                                <span>Sofort</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {deckFilter === 'all' && filteredSkins.length > visibleSkins.length && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllSkins(true)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-mono font-bold text-slate-300 hover:text-white transition"
                  >
                    Alle {filteredSkins.length} Themenwelten anzeigen ▾
                  </button>
                </div>
              )}
              {deckFilter === 'all' && showAllSkins && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllSkins(false)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-mono font-bold text-slate-400 hover:text-white transition"
                  >
                    Nur Top 8 anzeigen ▴
                  </button>
                </div>
              )}
              </div>

              {/* Fixed Bottom Bar — always reachable with thumb on Mobile & Desktop */}
              <div className="flex-shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-t border-slate-800 bg-[#0e071d]">
                <span className="text-[11px] font-mono text-slate-400 truncate">
                  Aktiv: <strong className="text-cyan-300">{current.emoji} {current.label}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setGalleryOpen(false)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-pink-600 hover:from-cyan-400 hover:to-pink-500 text-white text-xs font-mono font-black shadow-lg transition flex-shrink-0"
                >
                  ✓ Fertig — Zurück zur Musik
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => setGalleryOpen(true)}
          className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-900/70 border border-slate-700/80 text-slate-200 text-[10px] font-mono font-bold transition hover:border-cyan-400"
          title={`Themenwelt wechseln (aktuell: ${current.label})`}
        >
          <span>{current.emoji}</span>
          <span>{current.short}</span>
        </button>
        {galleryModal}
      </>
    );
  }

  return (
    <>
      <div className="pt-2 border-t border-slate-800/80">
        <button
          type="button"
          onClick={() => setGalleryOpen(true)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-900/75 hover:bg-slate-800/80 border border-slate-700/80 hover:border-cyan-400/60 transition text-left"
          title="Themenwelten-Galerie öffnen"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-base flex-shrink-0">{current.emoji}</span>
            <div className="min-w-0">
              <p className="text-[9px] font-mono uppercase tracking-widest text-slate-400 flex items-center gap-1">
                <Palette className="w-2.5 h-2.5 text-cyan-400" />
                Themenwelt
              </p>
              <p className="text-xs font-mono font-bold text-slate-100 truncate">{current.label}</p>
            </div>
          </div>
          <span className="text-[10px] font-mono font-bold text-cyan-300 flex-shrink-0">
            {unlockedCount}/{SKINS.length}
          </span>
        </button>
        {pinnedList.length > 0 && (
          <div className="flex items-center gap-1 mt-1.5">
            {pinnedList.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectSkin(p.id)}
                className={`flex-1 flex items-center justify-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold truncate transition ${
                  skin === p.id
                    ? 'bg-cyan-500/25 border-cyan-400 text-white'
                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-cyan-400/50'
                }`}
                title={`Schnellwechsel: ${p.label}`}
              >
                <span>{p.emoji}</span>
                <span className="truncate">{p.short}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {galleryModal}
      {unlockToast}
    </>
  );
}
