'use client';

import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Coins, Music2 } from 'lucide-react';
import { SkinId, loadSavedSkin } from '@/components/SkinSwitcher';
import CoinDropModal from '@/components/CoinDropModal';
import { usePlayerStore } from '@/store/usePlayerStore';
import { usePlatform } from '@/hooks/usePlatform';
import { Track } from '@/types';

interface CoinDropEvent {
  id: number;
  username: string;
  coin_image_data_url: string | null;
  track: Track;
  created_at: number;
}

function playCoinDropSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // 1. Metallic coin chime 1 (~2450 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(2450, now);
    osc1.frequency.exponentialRampToValueAtTime(2720, now + 0.11);
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.18, now + 0.012);
    gain1.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.25);

    // 2. Metallic coin chime 2 (~3680 Hz, delayed slightly)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(3680, now + 0.08);
    osc2.frequency.exponentialRampToValueAtTime(3250, now + 0.28);
    gain2.gain.setValueAtTime(0.001, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.14, now + 0.095);
    gain2.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.36);

    // 3. Mechanical jukebox relay clunk (~145 Hz)
    const osc3 = ctx.createOscillator();
    const gain3 = ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(165, now + 0.26);
    osc3.frequency.exponentialRampToValueAtTime(62, now + 0.42);
    gain3.gain.setValueAtTime(0.001, now + 0.26);
    gain3.gain.exponentialRampToValueAtTime(0.22, now + 0.275);
    gain3.gain.exponentialRampToValueAtTime(0.0008, now + 0.44);
    osc3.connect(gain3);
    gain3.connect(ctx.destination);
    osc3.start(now + 0.26);
    osc3.stop(now + 0.46);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore autoplay blocks
  }
}

export default function WurlitzerCoinOverlay() {
  const { isWideScreen } = usePlatform();
  const [skin, setSkin] = useState<SkinId>('synthwave');
  const [credits, setCredits] = useState(0);
  const [droppingEvent, setDroppingEvent] = useState<CoinDropEvent | null>(null);
  const [toastEvent, setToastEvent] = useState<CoinDropEvent | null>(null);
  const [showCoinModal, setShowCoinModal] = useState(false);

  const lastIdRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const dropTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const sync = () => {
      const attr = document.documentElement.getAttribute('data-skin') as SkinId | null;
      setSkin(attr || loadSavedSkin());
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (skin !== 'wurlitzer' || !isWideScreen) {
      initializedRef.current = false;
      return;
    }

    let cancelled = false;

    const triggerCoinEvent = (ev: CoinDropEvent) => {
      playCoinDropSound();
      setCredits((c) => c + 1);
      setDroppingEvent(ev);
      setToastEvent(ev);

      if (dropTimerRef.current) window.clearTimeout(dropTimerRef.current);
      dropTimerRef.current = window.setTimeout(() => {
        setDroppingEvent(null);
      }, 1400);

      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToastEvent(null);
      }, 5000);

      // Push song directly into the player pipeline (start immediately if idle, else queue next)
      if (ev.track) {
        const store = usePlayerStore.getState();
        if (!store.currentTrack) {
          store.playTrack(ev.track, [ev.track]);
        } else {
          store.addToQueue(ev.track);
        }
      }
    };

    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const url = !initializedRef.current
          ? '/api/jukebox/coin-events?init=true'
          : `/api/jukebox/coin-events?since_id=${lastIdRef.current}`;
        const res = await axios.get(url, { withCredentials: true });
        if (cancelled) return;
        const latestId = Number(res.data?.latest_id || 0);
        if (!initializedRef.current) {
          lastIdRef.current = latestId;
          initializedRef.current = true;
          return;
        }
        const events: CoinDropEvent[] = Array.isArray(res.data?.events) ? res.data.events : [];
        if (latestId > lastIdRef.current) {
          lastIdRef.current = latestId;
        }
        events.forEach((ev, idx) => {
          window.setTimeout(() => {
            if (!cancelled) triggerCoinEvent(ev);
          }, idx * 900);
        });
      } catch {
        // silent retry on next interval
      }
    };

    poll();
    const interval = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      if (dropTimerRef.current) window.clearTimeout(dropTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [skin, isWideScreen]);

  if (skin !== 'wurlitzer' || !isWideScreen) return null;

  return (
    <>
      {/* Chrome 1956 Wurlitzer Coin Slot (Desktop/Tablet Top Center, works in normal & Zen Screensaver mode; hidden on Mobile so it never overlaps the header) */}
      <div className="hidden md:flex fixed top-3 left-1/2 -translate-x-1/2 z-[75] flex-col items-center pointer-events-none select-none">
        <button
          type="button"
          onClick={() => setShowCoinModal(true)}
          title="Münze fotografieren oder einwerfen"
          className="pointer-events-auto group flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-gradient-to-b from-[#f3efe8] via-[#b8b0a4] to-[#6d655b] p-[1.5px] shadow-[0_6px_24px_rgba(0,0,0,0.65),0_0_20px_rgba(255,179,71,0.35)] hover:scale-[1.03] transition"
        >
          <div className="flex items-center gap-2.5 px-3 py-1 rounded-full bg-gradient-to-b from-[#2b1208] via-[#1c0b05] to-[#120603] border border-amber-300/35">
            {/* Vertical Chrome Coin Slit */}
            <div className="w-5 h-7 rounded-md bg-gradient-to-b from-[#e5e0d8] via-[#a39a8e] to-[#635b52] border border-white/40 flex items-center justify-center shadow-inner">
              <div
                className={`w-1.5 h-5 rounded-full bg-black border border-amber-400/50 transition-all ${
                  droppingEvent
                    ? 'shadow-[0_0_12px_rgba(255,204,102,0.95)] bg-amber-300'
                    : 'group-hover:shadow-[0_0_8px_rgba(255,179,71,0.75)]'
                }`}
              />
            </div>

            <div className="text-left font-mono">
              <div className="flex items-center gap-1.5">
                <Coins className="w-3 h-3 text-amber-300" />
                <span className="text-[10px] font-black tracking-widest uppercase text-amber-200">
                  Wurlitzer · Münzeinwurf
                </span>
              </div>
              <div className="flex items-center gap-2 text-[9px] text-amber-300/80">
                <span>1.– CHF · Foto vom Handy</span>
                {credits > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-rose-600/90 text-amber-100 font-black tracking-wider shadow-[0_0_8px_rgba(225,29,72,0.7)]">
                    CREDITS {credits}
                  </span>
                )}
              </div>
            </div>
          </div>
        </button>

        {/* Falling Coin Animation straight into the Chrome Slot */}
        {droppingEvent && (
          <div
            key={droppingEvent.id}
            className="wurlitzer-coin-anim fixed top-12 left-1/2 -translate-x-1/2 pointer-events-none z-[80]"
          >
            {droppingEvent.coin_image_data_url ? (
              <img
                src={droppingEvent.coin_image_data_url}
                alt="Eingeworfene Münze"
                className="w-20 h-20 rounded-full object-cover border-4 border-amber-300 shadow-[0_0_30px_rgba(255,204,102,0.9)]"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-700 border-4 border-amber-100 shadow-[0_0_30px_rgba(255,204,102,0.9)] flex flex-col items-center justify-center text-[#3a1608] font-mono">
                <span className="text-base font-black leading-none">1.–</span>
                <span className="text-[8px] font-black tracking-widest uppercase">1956</span>
              </div>
            )}
          </div>
        )}

        {/* Retro Amber Toast confirming queued song */}
        {toastEvent && (
          <div className="mt-2 px-3.5 py-2 rounded-2xl bg-[#240e06]/95 border border-amber-400/60 shadow-[0_0_24px_rgba(255,179,71,0.45)] flex items-center gap-2.5 font-mono max-w-[90vw]">
            <Music2 className="w-4 h-4 text-amber-300 flex-shrink-0 animate-bounce" />
            <div className="text-[11px] text-amber-100 truncate">
              <span className="text-amber-300 font-black">🪙 {toastEvent.username}</span>
              <span className="mx-1.5 text-amber-500">→</span>
              <span className="font-bold">{toastEvent.track.title}</span>
              <span className="text-amber-300/80"> · {toastEvent.track.artist}</span>
            </div>
          </div>
        )}
      </div>

      <CoinDropModal isOpen={showCoinModal} onClose={() => setShowCoinModal(false)} />
    </>
  );
}
