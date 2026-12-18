'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="de">
      <body className="min-h-screen w-full flex items-center justify-center bg-[#0a0512] text-slate-100 p-6 font-mono m-0">
        <div className="max-w-md w-full rounded-3xl border border-pink-500/30 bg-slate-950/90 p-6 text-center space-y-4">
          <h1 className="text-lg font-extrabold text-pink-400">MiaMusica — Unerwarteter Fehler</h1>
          <p className="text-xs text-slate-400">
            Bitte lade die App neu, um fortzufahren.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-xl bg-pink-600 text-white text-xs font-bold hover:bg-pink-500 transition"
          >
            App neu laden
          </button>
        </div>
      </body>
    </html>
  );
}
