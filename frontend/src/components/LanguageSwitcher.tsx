'use client';

import React from 'react';
import { SUPPORTED_LANGS } from '@/lib/i18n';
import { useLangStore } from '@/store/useLangStore';

export default function LanguageSwitcher({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLangStore();

  return (
    <div
      role="group"
      aria-label="Sprache / Langue / Lingua / Lungatg"
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-white/5 border border-white/10 ${className}`}
    >
      {SUPPORTED_LANGS.map((item) => {
        const active = lang === item.code;
        return (
          <button
            key={item.code}
            type="button"
            title={item.label}
            aria-pressed={active}
            onClick={() => setLang(item.code)}
            className={`px-2 py-1 rounded-md text-[11px] font-bold tracking-wide transition ${
              active
                ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/30'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            {item.short}
          </button>
        );
      })}
    </div>
  );
}
