'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore, NavSection, LibrarySubTab } from '@/store/useNavStore';
import { useLangStore } from '@/store/useLangStore';
import LanguageSwitcher from '@/components/LanguageSwitcher';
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
import SkinSwitcher from '@/components/SkinSwitcher';

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { t } = useLangStore();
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
    `w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-sans font-medium transition ${
      active
        ? 'bg-white/[0.07] text-[#F4F3EF] border border-white/[0.10]'
        : 'text-[#A3A19C] hover:text-[#F4F3EF] hover:bg-white/[0.04] border border-transparent'
    }`;

  return (
    <>
      {/* Desktop & Web Left Sidebar — Swiss Hi-Fi Precision Instrumentarium */}
      <aside className="hidden md:flex fixed top-0 left-0 bottom-0 w-60 bg-[#131315] border-r border-white/[0.07] z-40 flex-col justify-between p-4 pb-24">
        <div className="space-y-5 overflow-y-auto pr-1">
          {/* Brand Logo — Monolith Vinyl Emblem + Clean Wordmark */}
          <button
            onClick={() => handleNavSection('discover')}
            className="flex items-center gap-2.5 group w-full text-left px-1"
          >
            <div className="relative flex items-center justify-center flex-shrink-0 w-8 h-8 rounded-lg bg-[#0B0B0C] border border-white/10">
              <div
                className={`w-5 h-5 rounded-full border border-white/20 flex items-center justify-center ${
                  isPlaying ? 'animate-[spin_6s_linear_infinite]' : ''
                }`}
              >
                <div className="w-2 h-2 rounded-full bg-[#E84A27]" />
              </div>
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-[#F4F3EF] font-sans block leading-tight">
              MiaMusica
            </span>
          </button>

          {/* Main Navigation (Tailored for Desktop vs. Web) */}
          <nav className="space-y-1">
            <p className="px-3 text-[11px] font-sans uppercase tracking-[0.12em] text-[#6E6D68] mb-1.5">
              Navigation
            </p>
            <button
              onClick={() => handleNavSection('discover')}
              className={navItemClass(isHomePage && section === 'discover')}
            >
              <Compass className={`w-4 h-4 flex-shrink-0 ${isHomePage && section === 'discover' ? 'text-[#E84A27]' : 'text-[#A3A19C]'}`} strokeWidth={1.5} />
              <span>{t.navDiscover}</span>
            </button>

            <button
              onClick={() => handleNavSection('radio')}
              className={navItemClass(isHomePage && section === 'radio')}
            >
              <Radio className={`w-4 h-4 flex-shrink-0 ${isHomePage && section === 'radio' ? 'text-[#E84A27]' : 'text-[#A3A19C]'}`} strokeWidth={1.5} />
              <span>{t.navRadio}</span>
            </button>

            {user && (
              <Link
                href={isDesktopApp ? '/import?tab=cd' : '/import'}
                className={navItemClass(isImportPage)}
              >
                {isDesktopApp ? (
                  <Disc3 className={`w-4 h-4 flex-shrink-0 ${isImportPage ? 'text-[#E84A27]' : 'text-[#A3A19C]'}`} strokeWidth={1.5} />
                ) : (
                  <Upload className={`w-4 h-4 flex-shrink-0 ${isImportPage ? 'text-[#E84A27]' : 'text-[#A3A19C]'}`} strokeWidth={1.5} />
                )}
                <span className="truncate">{isDesktopApp ? t.navCdImport : t.navUpload}</span>
              </Link>
            )}
          </nav>

          {/* Quick Library Shortcuts */}
          {user && (
            <div className="space-y-0.5 pt-2 border-t border-white/[0.07]">
              <p className="px-3 text-[11px] font-sans uppercase tracking-[0.12em] text-[#6E6D68] mb-1.5">
                {t.navLibrarySection}
              </p>
              {[
                { id: 'tracks' as const, label: t.navTracks, icon: Music },
                { id: 'playlists' as const, label: t.navPlaylists, icon: ListMusic },
                { id: 'favorites' as const, label: t.navFavorites, icon: Heart },
                { id: 'albums' as const, label: t.navAlbums, icon: Disc },
                { id: 'artists' as const, label: t.navArtists, icon: UserIcon },
              ].map((item) => {
                const Icon = item.icon;
                const active = isHomePage && section === 'library' && librarySubTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleLibraryShortcut(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[13px] font-sans font-medium transition ${
                      active
                        ? 'text-[#F4F3EF] bg-white/[0.07]'
                        : 'text-[#A3A19C] hover:text-[#F4F3EF] hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#E84A27]' : 'text-[#A3A19C]'}`} strokeWidth={1.5} />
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
              <button
                type="button"
                onClick={() => setShowScreensaverMenu(true)}
                className="w-full flex items-center justify-start gap-2.5 px-3 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold text-slate-300 hover:text-purple-200 hover:bg-purple-500/15 transition"
                title="Themenwelten-Bildschirmschoner oder 3D-Musik-Visualizer auswählen"
              >
                <Minimize2 className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                <span className="truncate">Visuals</span>
              </button>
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
                    <Disc3 className="w-4 h-4 text-[#A3A19C]" strokeWidth={1.5} />
                    <span>Jukebox-Modus</span>
                  </button>
                  <button
                    onClick={() => setShowCoinDrop(true)}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[12px] font-sans font-medium text-[#A3A19C] hover:text-[#F4F3EF] hover:bg-white/[0.04] transition"
                    title="Münze fotografieren & in die Jukebox einwerfen"
                  >
                    <Coins className="w-3.5 h-3.5 text-[#A3A19C]" strokeWidth={1.5} />
                    <span>Münze einwerfen</span>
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
        <div className="pt-3 border-t border-white/[0.07]">
          {user ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SkinSwitcher />
                <LanguageSwitcher />
              </div>
              <button
                type="button"
                onClick={() => setShowBillingModal(true)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[#F4F3EF] text-xs font-sans font-medium transition"
                title="Abo, Plan & Familienspeicher anzeigen"
              >
                <span className="flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-[#D99B26]" strokeWidth={1.5} />
                  <span>{t.navPlan}</span>
                </span>
                <span className="text-[10px] font-mono uppercase text-[#A3A19C]">Plan</span>
              </button>
              <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#1B1B1E] border border-white/[0.08]">
                <button
                  onClick={() => setShowProfileModal(true)}
                  className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 transition flex-1"
                  title="Profil, Passwort & Familie verwalten"
                >
                  <div className="w-7 h-7 rounded-full bg-[#252529] border border-white/10 flex items-center justify-center text-[#F4F3EF] text-xs font-semibold uppercase flex-shrink-0">
                    {user.username.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-sans font-semibold text-[#F4F3EF] truncate">{user.username}</p>
                    <p className="text-[10px] font-sans text-[#A3A19C]">Profil &amp; Familie</p>
                  </div>
                </button>
                <button
                  onClick={() => logout()}
                  className="p-1.5 text-[#A3A19C] hover:text-[#E84A27] transition rounded-lg hover:bg-white/[0.05]"
                  title={t.navLogout}
                  aria-label={t.navLogout}
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          ) : (
            <Link
              href="/login"
              className="w-full flex items-center justify-center gap-1.5 bg-[#E84A27] hover:bg-[#FF5B36] text-white font-semibold px-3 py-2 rounded-lg text-xs font-sans transition"
            >
              <LogIn className="w-4 h-4" strokeWidth={1.75} />
              <span>{t.loginBtn}</span>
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
            <div className="w-7 h-7 rounded-full vinyl-grooves border border-cyan-400/60 flex items-center justify-center flex-shrink-0">
              <div className="w-2.5 h-2.5 rounded-full bg-pink-500"></div>
            </div>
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
