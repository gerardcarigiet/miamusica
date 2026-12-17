'use client';

import React from 'react';
import Link from 'next/link';
import { Upload, Users, Radio, Disc3 } from 'lucide-react';

interface EmptyLibraryOnboardingProps {
  username?: string;
  onOpenRadio: () => void;
  onInviteFamily?: () => void;
}

export default function EmptyLibraryOnboarding({
  username,
  onOpenRadio,
  onInviteFamily,
}: EmptyLibraryOnboardingProps) {
  return (
    <div className="w-full max-w-2xl mx-auto my-8 rounded-3xl border border-white/10 bg-slate-950/75 backdrop-blur-xl p-7 sm:p-10 text-center shadow-2xl shadow-purple-950/25">
      <div className="w-14 h-14 mx-auto mb-5 rounded-full bg-gradient-to-tr from-slate-950 via-purple-950 to-slate-900 border border-cyan-400/50 shadow-[0_0_28px_rgba(168,85,247,0.3)] flex items-center justify-center">
        <Disc3 className="w-7 h-7 text-pink-400" />
      </div>

      <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
        Willkommen{username ? `, ${username}` : ''}!
      </h2>
      <p className="text-sm text-slate-300 mt-2 max-w-md mx-auto leading-relaxed">
        Eure private Familien-Mediathek ist bereit. Lade eure ersten Songs oder Ordner hoch — oder höre sofort los.
      </p>

      <div className="mt-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link
          href="/import"
          className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white px-4 py-4 text-sm font-semibold shadow-lg shadow-pink-950/30 transition"
        >
          <Upload className="w-5 h-5" />
          <span>Musik hochladen</span>
        </Link>

        {onInviteFamily && (
          <button
            type="button"
            onClick={onInviteFamily}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900/70 hover:bg-slate-800/80 text-slate-100 px-4 py-4 text-sm font-medium transition"
          >
            <Users className="w-5 h-5 text-cyan-300" />
            <span>Familie einladen</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenRadio}
          className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900/70 hover:bg-slate-800/80 text-slate-100 px-4 py-4 text-sm font-medium transition"
        >
          <Radio className="w-5 h-5 text-purple-300" />
          <span>Webradio hören</span>
        </button>
      </div>
    </div>
  );
}
