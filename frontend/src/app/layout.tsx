'use client';

import React, { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import '@/app/globals.css';
import Navbar from '@/components/Navbar';
import AudioPlayer from '@/components/AudioPlayer';
import CloudHandoffBanner from '@/components/CloudHandoffBanner';
import MiaAssistantWidget from '@/components/MiaAssistantWidget';
import UpdatePrompt from '@/components/UpdatePrompt';
import FluidBackground from '@/components/FluidBackground';
import SkinWorldBackdrop from '@/components/SkinWorldBackdrop';
import ImportProgressToast from '@/components/ImportProgressToast';
import AmbientThemeProvider from '@/components/AmbientThemeProvider';
import AuthGuard from '@/components/AuthGuard';
import ZenScreensaverOverlay from '@/components/ZenScreensaverOverlay';
import ScreensaverMenuModal from '@/components/ScreensaverMenuModal';
import WurlitzerCoinOverlay from '@/components/WurlitzerCoinOverlay';
import FlightModeOverlay from '@/components/FlightModeOverlay';
import AppFeedbackHost from '@/components/AppFeedbackHost';
import UpgradePromptModal from '@/components/UpgradePromptModal';
import TrialStatusBanner from '@/components/TrialStatusBanner';
import { installFreemiumInterceptor } from '@/lib/freemiumEvents';
import { applySkinToDocument, loadSavedSkin } from '@/components/SkinSwitcher';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useLangStore } from '@/store/useLangStore';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, isLoading, fetchUser } = useAuthStore();
  const initLang = useLangStore((state) => state.initLang);
  const zenMode = useNavStore((state) => state.zenMode);
  const flightMode = useNavStore((state) => state.flightMode);
  const autoOfflineRef = useRef(false);
  const pathname = usePathname();
  const isPublicAuthPage =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/invite' ||
    pathname === '/party' ||
    pathname === '/share' ||
    pathname === '/signage' ||
    pathname === '/impressum' ||
    pathname === '/datenschutz' ||
    pathname === '/agb';
  const showStealthShell = isPublicAuthPage || isLoading || !user;

  useEffect(() => {
    initLang();
    installFreemiumInterceptor();
    fetchUser();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.error('Service Worker registration failed:', err);
      });
    }
    // Battery saver: pause all decorative CSS animations/transitions while tab/app is backgrounded
    // (HTML5 <audio> playback continues unaffected in the background)
    const syncBackgroundClass = () => {
      document.documentElement.classList.toggle('app-backgrounded', document.hidden);
    };
    syncBackgroundClass();
    document.addEventListener('visibilitychange', syncBackgroundClass);
    return () => {
      document.removeEventListener('visibilitychange', syncBackgroundClass);
      document.documentElement.classList.remove('app-backgrounded');
    };
  }, [fetchUser]);

  useEffect(() => {
    document.title = user ? 'MiaMusica' : pathname === '/signup' ? 'MiaMusica – Starten' : 'MiaMusica – Anmeldung';
    if (user && !isPublicAuthPage) {
      applySkinToDocument(loadSavedSkin());
    } else {
      applySkinToDocument('studio');
    }
  }, [user, isPublicAuthPage]);

  // Automatic Offline Mode: when the device loses network connectivity, switch into
  // FlightModeOverlay so only locally downloaded offline music & offline controls are shown.
  // Automatically returns to normal view when connectivity comes back (without interrupting playback).
  useEffect(() => {
    if (typeof window === 'undefined' || !user || isPublicAuthPage) return;

    const enterAutoOffline = () => {
      const store = useNavStore.getState();
      if (!store.flightMode) {
        autoOfflineRef.current = true;
        store.setFlightMode(true);
      }
    };

    const exitAutoOffline = () => {
      if (autoOfflineRef.current) {
        autoOfflineRef.current = false;
        useNavStore.getState().setFlightMode(false);
      }
    };

    if (navigator.onLine === false) {
      enterAutoOffline();
    }

    window.addEventListener('offline', enterAutoOffline);
    window.addEventListener('online', exitAutoOffline);
    return () => {
      window.removeEventListener('offline', enterAutoOffline);
      window.removeEventListener('online', exitAutoOffline);
    };
  }, [user, isPublicAuthPage]);

  return (
    <html lang="de" data-skin="studio">
      <head>
        <title>MiaMusica</title>
        <meta name="robots" content="noindex, nofollow, noarchive" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0F0E0C" />

        {/* Apple iOS PWA support */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="MiaMusica" />
        <link rel="apple-touch-icon" href="/icon-192.png" />

        {/* Mobile Viewport Optimizations */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </head>
      <body
        className={
          showStealthShell
            ? 'bg-[#0F0E0C] text-[#F5F2EB] flex flex-col min-h-screen antialiased font-sans relative selection:bg-[#C9A96E] selection:text-[#14120E]'
            : 'bg-[#0F0E0C] text-[#F5F2EB] flex flex-col min-h-screen antialiased font-sans relative selection:bg-[#C9A96E] selection:text-[#14120E]'
        }
        style={
          showStealthShell
            ? {
                backgroundImage:
                  'radial-gradient(ellipse 75% 45% at 50% -12%, rgba(201, 169, 110, 0.11), transparent 62%)',
              }
            : undefined
        }
      >
        {isPublicAuthPage ? (
          pathname?.startsWith('/signage') ? (
            <div className="w-full min-h-screen">{children}</div>
          ) : (
            <main className="flex-1 w-full min-h-screen flex items-center justify-center p-4">
              {children}
            </main>
          )
        ) : (
          <AuthGuard>
            <AmbientThemeProvider>
              <FluidBackground />
              <SkinWorldBackdrop />
              <div className={zenMode || flightMode ? 'hidden' : 'contents'}>
                <UpdatePrompt />
                <ImportProgressToast />
                <Navbar />
                <main className="relative flex-1 w-full md:pl-60">
                  <div className="max-w-6xl w-full mx-auto px-3 py-3 md:p-6 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:pb-28">
                    <TrialStatusBanner />
                    {children}
                  </div>
                </main>
                <MiaAssistantWidget />
              </div>
              <UpgradePromptModal />
              <AudioPlayer />
              <CloudHandoffBanner />
              <ZenScreensaverOverlay />
              <ScreensaverMenuModal />
              <WurlitzerCoinOverlay />
              <FlightModeOverlay />
            </AmbientThemeProvider>
          </AuthGuard>
        )}
        <AppFeedbackHost />
      </body>
    </html>
  );
}
