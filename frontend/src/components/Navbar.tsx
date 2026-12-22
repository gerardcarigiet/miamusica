'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore, NavSection, LibrarySubTab } from '@/store/useNavStore';
import {
  useImportQueueStore,
  isUrlImportJob,
  isActiveImportStatus,
} from '@/store/useImportQueueStore';
import { detectPlatform } from '@/hooks/usePlatform';
import {
  Compass,
  Music,
  Radio,
  Disc3,
  Heart,
  Disc,
  User as UserIcon,
  ListMusic,
  Trophy,
  Activity,
  Sparkles,
  LogOut,
  LogIn,
  Upload,
  Car,
  Tv,
  PictureInPicture2,
  RefreshCw,
  Sliders,
  Lightbulb,
  Users,
  Minimize2,
  Coins,
  Mic,
  Search,
  Crown,
  ChevronDown,
} from 'lucide-react';
import BillingModal from './BillingModal';
import { subscribeOpenBillingModal } from '@/lib/freemiumEvents';
import WhatsNewModal from '@/components/WhatsNewModal';
import ProfileModal from '@/components/ProfileModal';
import FeatureSuggestionsModal from '@/components/FeatureSuggestionsModal';
import CoinDropModal from '@/components/CoinDropModal';
import TvRemoteModal from '@/components/TvRemoteModal';
import SkinSwitcher from '@/components/SkinSwitcher';

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const {
    section,
    librarySubTab,
    setSection,
    navigateToLibrary,
    openHubModal,
    setShowJukebox,
    setShowDriveMode,
    setShowTvKiosk,
    setShowScreensaverMenu,
    activeStageVisual,
    resetStageVisual,
    setShowMiaAssistant,
    triggerMobileSearch,
  } = useNavStore();
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const profileModalTab = useNavStore((s) => s.profileModalTab);
  const closeProfileModal = useNavStore((s) => s.closeProfileModal);
  const isProfileOpen = showProfileModal || profileModalTab !== null;
  const [showBillingModal, setShowBillingModal] = useState(false);
  const [billingCheckoutStatus, setBillingCheckoutStatus] = useState<'success' | 'cancel' | null>(null);
  const [showExtrasMenu, setShowExtrasMenu] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showCoinDrop, setShowCoinDrop] = useState(false);
  const [showTvRemote, setShowTvRemote] = useState(false);
  const [tvPairCode, setTvPairCode] = useState('');
  const [isDesktopApp, setIsDesktopApp] = useState(false);
  const [syncingFolder, setSyncingFolder] = useState(false);
  const flightMode = useNavStore((s) => s.flightMode);
  const importJobs = useImportQueueStore((s) => s.jobs);
  const fetchImportQueue = useImportQueueStore((s) => s.fetchJobs);
  const resetImportQueue = useImportQueueStore((s) => s.reset);

  const activeImportQueueCount = 0;

  useEffect(() => {
    return subscribeOpenBillingModal((options) => {
      if (options?.checkoutStatus !== undefined) {
        setBillingCheckoutStatus(options.checkoutStatus);
      }
      setShowBillingModal(true);
    });
  }, []);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (bridge?.isDesktop) {
      setIsDesktopApp(true);
    }
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const pairCode = (params.get('pair_tv') || '').trim();
        if (pairCode) {
          setTvPairCode(pairCode.toUpperCase());
          setShowTvRemote(true);
          params.delete('pair_tv');
          const nextQs = params.toString();
          const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', nextUrl);
        }
      } catch {
        // ignore URL parsing errors
      }
    }
  }, []);

  // Adaptive low-power background polling for the subtle sidebar Import badge
  useEffect(() => {
    resetImportQueue();
    return;
    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = (hasActive: boolean) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      const { isMobile } = detectPlatform();
      const delay = hasActive ? 4000 : isMobile ? 60000 : 20000;
      timerId = window.setTimeout(poll, delay);
    };

    const poll = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const list = await fetchImportQueue();
      if (cancelled) return;
      const hasActive = list.some((j) => isUrlImportJob(j) && isActiveImportStatus(j.status));
      scheduleNext(hasActive);
    };

    const handleVisibility = () => {
      if (!document.hidden && !cancelled) poll();
    };

    poll();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user, flightMode, fetchImportQueue, resetImportQueue]);

  if (pathname === '/login' || pathname === '/signup') return null;

  const isImportPage = pathname === '/import';
  const isHomePage = pathname === '/';

  const handleNavSection = (target: NavSection) => {
    setSection(target);
    if (!isHomePage) {
      router.push('/');
    }
  };

  const handleLibraryShortcut = (tab: LibrarySubTab) => {
    navigateToLibrary(tab);
    if (!isHomePage) {
      router.push('/');
    }
  };

  const handleOpenHub = (tab: 'wrapped' | 'health' | 'party' | 'smart') => {
    openHubModal(tab);
    if (!isHomePage) {
      router.push('/');
    }
  };

  const handleOpenDriveMode = () => {
    setShowDriveMode(true);
    if (!isHomePage) {
      router.push('/');
    }
  };

  const handleOpenTvKiosk = () => {
    setShowTvKiosk(true);
    if (!isHomePage) {
      router.push('/');
    }
  };

  const handleToggleMiniPlayer = async () => {
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (bridge?.toggleMiniPlayer) {
      await bridge.toggleMiniPlayer();
    }
  };

  const handleSyncWatchFolder = async () => {
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (!bridge?.syncWatchFolderNow || syncingFolder) return;
    setSyncingFolder(true);
    try {
      await bridge.syncWatchFolderNow();
    } finally {
      setTimeout(() => setSyncingFolder(false), 800);
    }
  };

  const navItemClass = (active: boolean) =>
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-mono font-bold tracking-wide transition ${
      active
        ? 'bg-gradient-to-r from-pink-600/25 via-purple-600/20 to-cyan-500/20 text-cyan-200 border border-cyan-400/40 shadow-[0_0_14px_rgba(0,240,255,0.18)]'
        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
    }`;

  return (
    <>
      {/* Desktop & Web Left Sidebar */}
      <aside className="hidden md:flex fixed top-0 left-0 bottom-0 w-60 bg-[#0c0618]/95 border-r border-pink-500/25 backdrop-blur-xl z-40 flex-col justify-between p-4 pb-24">
        <div className="space-y-5 overflow-y-auto pr-1">
          {/* Brand Logo (matches Desktop App Icon) */}
          <button
            onClick={() => handleNavSection('discover')}
            className="flex items-center gap-2.5 group w-full text-left px-1"
          >
            <img
              src="/icon-192.png"
              alt="MiaMusica"
              width={36}
              height={36}
              className="w-9 h-9 rounded-xl object-cover flex-shrink-0 shadow-[0_0_12px_rgba(0,240,255,0.35)] group-hover:scale-105 transition-transform"
            />
            <span className="text-lg font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-pink-500 via-purple-400 to-cyan-400 font-mono uppercase block leading-tight">
              MiaMusica
            </span>
          </button>

          {/* Main Navigation (Tailored for Desktop vs. Web) */}
          <nav className="space-y-1">
            <p className="px-3 text-[10px] font-mono uppercase tracking-widest text-slate-500 mb-1.5">
              Navigation
            </p>
            <button
              onClick={() => handleNavSection('discover')}
              className={navItemClass(isHomePage && section === 'discover')}
            >
              <Compass className="w-4 h-4 text-cyan-400 flex-shrink-0" />
              <span>Entdecken</span>
            </button>

            <button
              onClick={() => handleNavSection('radio')}
              className={navItemClass(isHomePage && section === 'radio')}
            >
              <Radio className="w-4 h-4 text-purple-400 flex-shrink-0" />
              <span>Webradio</span>
            </button>

            {user && (
              <Link
                href={isDesktopApp ? '/import?tab=cd' : '/import'}
                className={navItemClass(isImportPage)}
              >
                {isDesktopApp ? (
                  <Disc3 className="w-4 h-4 text-amber-400 flex-shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 text-amber-400 flex-shrink-0" />
                )}
                <span className="truncate">{isDesktopApp ? 'CD & Import' : 'Musik hochladen'}</span>
              </Link>
            )}
          </nav>

          {/* Quick Library Shortcuts */}
          {user && (
            <div className="space-y-0.5 pt-2 border-t border-slate-800/80">
              <p className="px-3 text-[10px] font-mono uppercase tracking-widest text-slate-500 mb-1.5">
                Meine Sammlung
              </p>
              {[
                { id: 'tracks' as const, label: 'Mediathek', icon: Music, color: 'text-pink-400' },
                { id: 'playlists' as const, label: 'Playlists', icon: ListMusic, color: 'text-emerald-400' },
                { id: 'favorites' as const, label: 'Favoriten', icon: Heart, color: 'text-pink-400' },
                { id: 'albums' as const, label: 'Alben', icon: Disc, color: 'text-cyan-400' },
                { id: 'artists' as const, label: 'Künstler', icon: UserIcon, color: 'text-purple-400' },
              ].map((item) => {
                const Icon = item.icon;
                const active = isHomePage && section === 'library' && librarySubTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleLibraryShortcut(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition ${
                      active
                        ? 'text-cyan-200 bg-purple-500/20'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${item.color}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Desktop-App Exclusive Hardware & Studio Section */}
          {user && isDesktopApp && (
            <div className="space-y-0.5 pt-2 border-t border-emerald-500/25">
              <p className="px-3 text-[10px] font-mono uppercase tracking-widest text-emerald-400/90 mb-1.5 text-left">
                Desktop-Zentrale
              </p>
              <button
                type="button"
                onClick={handleToggleMiniPlayer}
                className="w-full flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/15 transition"
                title="Kleines schwebendes Player-Fenster (immer im Vordergrund über allen Apps) ein-/ausblenden"
              >
                <PictureInPicture2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                <span className="truncate">Mini-Player</span>
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowScreensaverMenu(true)}
                  className={`flex-1 flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold transition ${
                    activeStageVisual
                      ? 'text-cyan-200 bg-cyan-500/15 border border-cyan-400/35'
                      : 'text-slate-300 hover:text-purple-200 hover:bg-purple-500/15'
                  }`}
                  title="Themenwelten-Bildschirmschoner oder 3D-Musik-Visualizer auswählen"
                >
                  <Minimize2 className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                  <span className="truncate">{activeStageVisual ? 'Visual aktiv' : 'Visuals'}</span>
                </button>
                {activeStageVisual && (
                  <button
                    type="button"
                    onClick={resetStageVisual}
                    className="px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold text-rose-300 hover:bg-rose-500/20 border border-rose-400/30 transition"
                    title="Reset: Standardansicht wiederherstellen"
                  >
                    Reset
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={handleSyncWatchFolder}
                disabled={syncingFolder}
                className="w-full flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold text-slate-300 hover:text-sky-200 hover:bg-sky-500/15 disabled:opacity-60 transition"
                title="Lokalen Musik-Ordner jetzt nach neuen Dateien scannen & hochladen"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 text-sky-400 ${syncingFolder ? 'animate-spin' : ''}`} />
                <span className="truncate">{syncingFolder ? 'Synchronisiere...' : 'Ordner syncen'}</span>
              </button>
              <Link
                href="/import#desktop-studio"
                className="w-full flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold text-slate-300 hover:text-amber-200 hover:bg-amber-500/15 transition"
                title="Schallplatten/Kassetten aufnehmen, Auto-USB-Stick exportieren & lokale Audio-Effekte"
              >
                <Sliders className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span className="truncate">Analog · USB · FX</span>
              </Link>
            </div>
          )}

          {/* Living Room / Studio & Extras (collapsed by default for calm everyday UX) */}
          {user && (
            <div className="space-y-1 pt-2 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowExtrasMenu((prev) => !prev)}
                aria-expanded={showExtrasMenu}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11px] font-sans font-semibold text-slate-300 hover:text-white hover:bg-slate-800/50 transition"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isDesktopApp ? 'Studio & Extras' : 'Erlebnisse & Extras'}</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                    showExtrasMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showExtrasMenu && (
                <div className="space-y-0.5 pl-1 pt-0.5">
                  <button
                    onClick={() => {
                      setShowJukebox(true);
                      if (!isHomePage) router.push('/');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-sans font-semibold bg-gradient-to-r from-amber-500/20 via-pink-500/20 to-purple-500/20 border border-amber-400/40 text-amber-200 hover:border-cyan-400 transition mb-1"
                  >
                    <Disc3 className="w-4 h-4 text-amber-300" />
                    <span>🎰 Jukebox-Modus</span>
                  </button>
                  <button
                    onClick={() => setShowCoinDrop(true)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-amber-200 hover:text-amber-100 hover:bg-amber-500/15 transition"
                    title="Münze fotografieren & in die Wurlitzer-Jukebox einwerfen"
                  >
                    <Coins className="w-3.5 h-3.5 text-amber-400" />
                    <span>🪙 Münze einwerfen</span>
                  </button>
                  {!isDesktopApp && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowScreensaverMenu(true)}
                        className={`flex-1 flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium transition ${
                          activeStageVisual
                            ? 'text-cyan-200 bg-cyan-500/15 border border-cyan-400/35'
                            : 'text-slate-300 hover:text-purple-300 hover:bg-purple-500/15'
                        }`}
                        title="Vollbild-Visuals & 3D-Musikshow wählen"
                      >
                        <Minimize2 className="w-3.5 h-3.5 text-purple-400" />
                        <span>{activeStageVisual ? 'Vollbild-Visual aktiv' : 'Vollbild-Visuals'}</span>
                      </button>
                      {activeStageVisual && (
                        <button
                          type="button"
                          onClick={resetStageVisual}
                          className="px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold text-rose-300 hover:bg-rose-500/20 border border-rose-400/30 transition"
                          title="Reset: Standardansicht wiederherstellen"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowTvRemote(true)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-semibold text-cyan-200 hover:text-white hover:bg-cyan-500/15 transition"
                    title="Fire TV Stick / Fernseher per Koppelungscode verbinden & remote steuern"
                  >
                    <Tv className="w-3.5 h-3.5 text-cyan-300" />
                    <span>📺 Fire TV &amp; TV-Remote</span>
                  </button>
                  {!isDesktopApp && (
                    <button
                      onClick={handleOpenTvKiosk}
                      className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-slate-400 hover:text-cyan-300 hover:bg-slate-800/40 transition"
                    >
                      <Tv className="w-3.5 h-3.5 text-cyan-400" />
                      <span>TV- &amp; Wohnzimmer-Modus</span>
                    </button>
                  )}
                  <button
                    onClick={() => handleOpenHub('party')}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-slate-300 hover:text-pink-300 hover:bg-pink-500/15 transition"
                  >
                    <Users className="w-3.5 h-3.5 text-pink-400" />
                    <span>🎉 Familien-Party</span>
                  </button>
                  <button
                    onClick={() => handleOpenHub('wrapped')}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-slate-400 hover:text-amber-300 hover:bg-slate-800/40 transition"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    <span>MiaMusica Wrapped</span>
                  </button>
                  <button
                    onClick={() => handleOpenHub('health')}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-slate-400 hover:text-emerald-300 hover:bg-slate-800/40 transition"
                  >
                    <Activity className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Mediathek-Gesundheit</span>
                  </button>
                  <button
                    onClick={() => setShowWhatsNew(true)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-pink-300 hover:bg-pink-500/15 transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Jetzt entdecken</span>
                  </button>
                  <button
                    onClick={() => setShowSuggestions(true)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[11px] font-sans font-medium text-amber-300 hover:bg-amber-500/15 transition"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                    <span>Ideen &amp; Wünsche</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* User Footer */}
        <div className="pt-3 border-t border-purple-500/25">
          {user ? (
            <div className="space-y-2.5">
              <SkinSwitcher />
              <button
                type="button"
                onClick={() => setShowBillingModal(true)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-amber-200 text-xs font-mono transition"
                title="Abo, Plan & Familienspeicher anzeigen"
              >
                <span className="flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  <span>Abo &amp; Speicher</span>
                </span>
                <span className="text-[10px] uppercase text-amber-400/90">Plan</span>
              </button>
              <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-slate-900/70 border border-slate-800">
                <button
                  onClick={() => setShowProfileModal(true)}
                  className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 transition flex-1"
                  title="Profil, Passwort & Familie verwalten"
                >
                  <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-pink-600 to-cyan-500 flex items-center justify-center text-white text-xs font-black uppercase flex-shrink-0">
                    {user.username.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-bold text-slate-100 truncate">{user.username}</p>
                    <p className="text-[9px] font-mono text-cyan-400 uppercase">Profil &amp; Passwort</p>
                  </div>
                </button>
                <button
                  onClick={() => logout()}
                  className="p-1.5 text-slate-400 hover:text-pink-400 transition rounded-lg hover:bg-slate-800"
                  title="Abmelden"
                  aria-label="Abmelden"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <Link
              href="/login"
              className="w-full flex items-center justify-center gap-1.5 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-bold px-3 py-2 rounded-xl text-xs font-mono uppercase transition"
            >
              <LogIn className="w-4 h-4" />
              <span>Anmelden</span>
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Compact Top Header (True OLED Black, Ultra-clean: Logo left, Mia DJ + Profile right) */}
      <header className="md:hidden bg-black border-b border-white/10 text-slate-100 px-3.5 pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] sticky top-0 z-40">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => handleNavSection('discover')}
            className="flex items-center gap-2 min-w-0"
          >
            <img
              src="/icon-192.png"
              alt="MiaMusica"
              width={28}
              height={28}
              className="w-7 h-7 rounded-lg object-cover flex-shrink-0"
            />
            <span className="text-base font-black tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300 font-sans truncate">
              MiaMusica
            </span>
          </button>

          <div className="flex items-center gap-2 flex-shrink-0">
            {user && (
              <button
                type="button"
                onClick={() => setShowMiaAssistant(true)}
                className="p-2 rounded-full bg-white/5 border border-white/10 text-cyan-300 active:scale-95 transition"
                title="DJ Allegra — Sprach- & Chat-DJ öffnen"
                aria-label="DJ Allegra öffnen"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
            {user ? (
              <button
                onClick={() => setShowProfileModal(true)}
                className="w-8 h-8 rounded-full bg-gradient-to-tr from-pink-600 to-cyan-500 flex items-center justify-center text-white text-xs font-sans font-bold uppercase shadow-sm"
                title={`Profil, Design & Menü (${user.username})`}
                aria-label="Profil öffnen"
              >
                {user.username.slice(0, 1)}
              </button>
            ) : (
              <Link
                href="/login"
                className="px-3 py-1.5 rounded-xl bg-pink-600 text-white text-xs font-sans font-semibold"
              >
                Anmelden
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (True OLED Black, Minimal 3-Tab Listening Standard) */}
      <nav
        aria-label="Hauptnavigation"
        className="md:hidden fixed bottom-0 left-0 right-0 min-h-[3.5rem] pb-[env(safe-area-inset-bottom)] bg-black/95 backdrop-blur-lg border-t border-white/10 z-50 grid grid-cols-3 px-3 font-sans"
      >
        <button
          onClick={() => handleNavSection('discover')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
            isHomePage && section === 'discover' ? 'text-white' : 'text-slate-400'
          }`}
        >
          <Compass className={`w-5 h-5 ${isHomePage && section === 'discover' ? 'text-cyan-300' : ''}`} />
          <span>Start</span>
        </button>
        <button
          onClick={() => {
            if (isHomePage && (section === 'library' || section === 'radio')) {
              handleLibraryShortcut('tracks');
            } else {
              handleLibraryShortcut(librarySubTab);
            }
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
            isHomePage && (section === 'library' || section === 'radio') ? 'text-white' : 'text-slate-400'
          }`}
        >
          <Music
            className={`w-5 h-5 ${
              isHomePage && (section === 'library' || section === 'radio') ? 'text-pink-400' : ''
            }`}
          />
          <span>Sammlung</span>
        </button>
        <button
          onClick={() => {
            triggerMobileSearch();
            if (!isHomePage) router.push('/');
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-400 active:text-cyan-300 transition"
        >
          <Search className="w-5 h-5" />
          <span>Suche</span>
        </button>
      </nav>

      <WhatsNewModal isOpen={showWhatsNew} onClose={() => setShowWhatsNew(false)} />
      <TvRemoteModal
        isOpen={showTvRemote}
        initialCode={tvPairCode}
        onClose={() => {
          setShowTvRemote(false);
          setTvPairCode('');
        }}
      />
      <ProfileModal
        isOpen={isProfileOpen}
        initialTab={profileModalTab || 'password'}
        onClose={() => {
          setShowProfileModal(false);
          closeProfileModal();
        }}
        onOpenSuggestions={() => {
          setShowProfileModal(false);
          closeProfileModal();
          setShowSuggestions(true);
        }}
        onOpenCoinDrop={() => {
          setShowProfileModal(false);
          closeProfileModal();
          setShowCoinDrop(true);
        }}
        onOpenUpload={() => {
          setShowProfileModal(false);
          closeProfileModal();
          router.push('/import');
        }}
        onOpenBilling={() => {
          setShowProfileModal(false);
          closeProfileModal();
          setShowBillingModal(true);
        }}
      />
      <FeatureSuggestionsModal
        isOpen={showSuggestions}
        onClose={() => setShowSuggestions(false)}
      />
      <CoinDropModal
        isOpen={showCoinDrop}
        onClose={() => setShowCoinDrop(false)}
      />
      <BillingModal
        isOpen={showBillingModal}
        onClose={() => {
          setShowBillingModal(false);
          setBillingCheckoutStatus(null);
        }}
        checkoutStatus={billingCheckoutStatus}
        onClearCheckoutStatus={() => setBillingCheckoutStatus(null)}
      />
    </>
  );
}
