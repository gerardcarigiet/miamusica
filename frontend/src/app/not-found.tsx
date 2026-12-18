import React from 'react';
import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#0a0512] text-slate-100 p-6 font-mono">
      <div className="max-w-md w-full rounded-3xl border border-cyan-500/30 bg-slate-950/85 p-6 text-center space-y-4 shadow-2xl">
        <p className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 to-cyan-300">
          404
        </p>
        <h1 className="text-base font-bold text-white">Seite nicht gefunden</h1>
        <p className="text-xs text-slate-400">
          Diese Adresse existiert nicht oder wurde verschoben.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-block px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-cyan-600 text-white text-xs font-bold hover:opacity-90 transition"
          >
            Zur Startseite
          </Link>
        </div>
      </div>
    </div>
  );
}
