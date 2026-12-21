import { create } from 'zustand';
import { APP_STRINGS, AppStrings, normalizeLang, SupportedLang } from '@/lib/i18n';

const STORAGE_KEY = 'miamusica_lang';

interface LangState {
  lang: SupportedLang;
  t: AppStrings;
  initLang: () => void;
  setLang: (lang: SupportedLang) => void;
}

function detectInitialLang(): SupportedLang {
  if (typeof window === 'undefined') return 'de';
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('lang');
    if (fromQuery) return normalizeLang(fromQuery);
  } catch {
    // ignore
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return normalizeLang(saved);
  } catch {
    // ignore
  }
  return normalizeLang(navigator.language || 'de');
}

export const useLangStore = create<LangState>((set) => ({
  lang: 'de',
  t: APP_STRINGS.de,
  initLang: () => {
    const detected = detectInitialLang();
    if (typeof document !== 'undefined') {
      document.documentElement.lang = detected;
    }
    try {
      localStorage.setItem(STORAGE_KEY, detected);
    } catch {
      // ignore
    }
    set({ lang: detected, t: APP_STRINGS[detected] });
  },
  setLang: (lang: SupportedLang) => {
    const clean = normalizeLang(lang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = clean;
    }
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {
      // ignore
    }
    set({ lang: clean, t: APP_STRINGS[clean] });
  },
}));
