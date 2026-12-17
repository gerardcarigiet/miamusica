'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';

export default function UpdatePrompt() {
  const [showUpdate, setShowUpdate] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const userTriggeredRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;

      if (reg.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(reg.waiting);
        setShowUpdate(true);
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            setWaitingWorker(newWorker);
            setShowUpdate(true);
          }
        });
      });
    });

    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      // Never interrupt active audio playback with an automatic page reload.
      // Only reload automatically when the user clicked "Aktualisieren" or playback is paused/idle.
      const isPlaying = usePlayerStore.getState().isPlaying;
      if (isPlaying && !userTriggeredRef.current) {
        setShowUpdate(true);
        return;
      }
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  const handleUpdate = () => {
    userTriggeredRef.current = true;
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      window.setTimeout(() => {
        window.location.reload();
      }, 400);
      return;
    }
    window.location.reload();
  };

  if (!showUpdate) return null;

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-11/12 max-w-md bg-gradient-to-r from-sky-600 to-blue-700 text-white p-3.5 rounded-2xl shadow-2xl border border-sky-400/30 flex items-center justify-between gap-3 animate-bounce">
      <div className="flex items-center gap-2.5">
        <Sparkles className="w-5 h-5 text-amber-300 flex-shrink-0 animate-pulse" />
        <div className="text-xs">
          <p className="font-bold">Neue Version verfügbar!</p>
          <p className="text-sky-100">Ein Update für MiaMusica steht bereit.</p>
        </div>
      </div>
      <button
        onClick={handleUpdate}
        className="bg-white text-sky-700 hover:bg-sky-50 font-semibold px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition shadow flex-shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>Aktualisieren</span>
      </button>
    </div>
  );
}
