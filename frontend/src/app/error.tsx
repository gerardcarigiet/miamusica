'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('MiaMusica route error:', error);
  }, [error]);

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#0a0512] text-slate-100 p-6 font-mono">
      <div className="max-w-md w-full rounded-3xl border border-pink-500/30 bg-slate-950/85 p-6 text-center space-y-4 shadow-2xl">
        <h1 className="text-lg font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pink-400 to-cyan-300">
          Etwas ist schiefgelaufen
        </h1>
        <p className="text-xs text-slate-400 leading-relaxed">
          Ein unerwarteter Fehler ist aufgetreten. Du kannst die Ansicht neu laden oder zur Startseite zurückkehren.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 text-white text-xs font-bold hover:opacity-90 transition"
          >
            Neu laden
          </button>
          <Link
            href="/"
            className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 text-xs font-bold hover:border-cyan-400/60 transition"
          >
            Zur Startseite
          </Link>
        </div>
      </div>
    </div>
  );
}
