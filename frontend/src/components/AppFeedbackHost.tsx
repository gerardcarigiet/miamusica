'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import {
  ConfirmRequestPayload,
  ToastEventPayload,
  subscribeConfirms,
  subscribeToasts,
} from '@/lib/appFeedback';

export default function AppFeedbackHost() {
  const [mounted, setMounted] = useState(false);
  const [toasts, setToasts] = useState<ToastEventPayload[]>([]);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequestPayload | null>(null);

  useEffect(() => {
    setMounted(true);
    const unsubToast = subscribeToasts((toast) => {
      setToasts((prev) => [...prev.slice(-3), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 4500);
    });
    const unsubConfirm = subscribeConfirms((req) => {
      setConfirmReq(req);
    });
    return () => {
      unsubToast();
      unsubConfirm();
    };
  }, []);

  useEffect(() => {
    if (!confirmReq) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        confirmReq.resolve(false);
        setConfirmReq(null);
      } else if (e.key === 'Enter') {
        confirmReq.resolve(true);
        setConfirmReq(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmReq]);

  if (!mounted) return null;

  const dismissToast = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const handleConfirm = (accepted: boolean) => {
    if (!confirmReq) return;
    confirmReq.resolve(accepted);
    setConfirmReq(null);
  };

  return createPortal(
    <>
      {/* Floating Skin-Aware Toasts */}
      {toasts.length > 0 && (
        <div className="fixed bottom-24 right-4 z-[320] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none font-mono">
          {toasts.map((t) => {
            const style =
              t.kind === 'success'
                ? 'border-emerald-400/60 bg-[#0b1b16]/95 text-emerald-100'
                : t.kind === 'error'
                ? 'border-rose-400/70 bg-[#1f0a12]/95 text-rose-100'
                : t.kind === 'warning'
                ? 'border-amber-400/70 bg-[#1d1408]/95 text-amber-100'
                : 'border-cyan-400/60 bg-[#0d0a1f]/95 text-slate-100';
            const Icon =
              t.kind === 'success'
                ? CheckCircle2
                : t.kind === 'error'
                ? AlertCircle
                : t.kind === 'warning'
                ? AlertTriangle
                : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto scratchy-glass-card rounded-2xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-xl flex items-start gap-2.5 text-xs ${style}`}
              >
                <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <p className="flex-1 leading-snug whitespace-pre-line">{t.message}</p>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="p-0.5 opacity-70 hover:opacity-100 transition"
                  aria-label="Meldung schliessen"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Skin-Aware Confirmation Dialog */}
      {confirmReq && (
        <div
          className="fixed inset-0 z-[330] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md font-mono"
          onClick={() => handleConfirm(false)}
        >
          <div
            className="scratchy-glass-card w-full max-w-md rounded-3xl border border-cyan-400/50 bg-[#0e071b]/96 p-5 shadow-2xl space-y-4 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className={`w-5 h-5 flex-shrink-0 ${confirmReq.danger ? 'text-rose-400' : 'text-amber-400'}`} />
                <h3 className="text-sm font-black uppercase tracking-wider text-white">
                  {confirmReq.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => handleConfirm(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
              {confirmReq.message}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleConfirm(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold transition"
              >
                {confirmReq.cancelLabel}
              </button>
              <button
                type="button"
                onClick={() => handleConfirm(true)}
                className={`px-4 py-2 rounded-xl text-xs font-black text-white shadow-lg transition ${
                  confirmReq.danger
                    ? 'bg-rose-600 hover:bg-rose-500 border border-rose-400/60'
                    : 'bg-gradient-to-r from-cyan-500 to-pink-600 hover:from-cyan-400 hover:to-pink-500'
                }`}
              >
                {confirmReq.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
