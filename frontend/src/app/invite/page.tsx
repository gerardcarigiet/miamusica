'use client';

import React, { Suspense, useEffect, useState } from 'react';
import axios from 'axios';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  Compass,
  Copy,
  Download,
  Music2,
  PlusSquare,
  Share,
  Smartphone,
  ArrowRight,
} from 'lucide-react';
import { useAuthStore, persistTokenIfNative } from '@/store/useAuthStore';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function InviteContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const router = useRouter();
  const { fetchUser } = useAuthStore();

  const [checking, setChecking] = useState(true);
  const [valid, setValid] = useState(false);
  const [inviteLabel, setInviteLabel] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activatedUser, setActivatedUser] = useState<string | null>(null);

  // Device / PWA install guidance states
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isInAppWebView, setIsInAppWebView] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installingPwa, setInstallingPwa] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = navigator.userAgent || '';
    const ios =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as any).standalone === true;
    const inApp =
      /FBAN|FBAV|Instagram|WhatsApp|Line|MicroMessenger|Snapchat|LinkedIn/i.test(ua) ||
      (ios && !/Safari|CriOS|FxiOS|EdgiOS/i.test(ua));

    setIsIOS(ios);
    setIsStandalone(standalone);
    setIsInAppWebView(inApp);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (!token) {
      setChecking(false);
      setValid(false);
      return;
    }
    let active = true;
    axios
      .get(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!active) return;
        setValid(Boolean(res.data?.valid));
        setInviteLabel(res.data?.label || '');
      })
      .catch(() => {
        if (active) setValid(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleCopyInviteLink = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2500);
      } catch {
        setError('Link konnte nicht automatisch kopiert werden — bitte direkt aus der Adresszeile kopieren.');
      }
    }
  };

  const handleNativeInstall = async () => {
    if (!deferredPrompt) return;
    setInstallingPwa(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } catch {
      // ignore
    } finally {
      setInstallingPwa(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.trim().length < 8) {
      setError('Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwörter stimmen nicht überein.');
      return;
    }
    setSubmitting(true);
    try {
      const cleanUsername = username.trim();
      const res = await axios.post(
        `/api/auth/invite/${encodeURIComponent(token)}/accept`,
        { username: cleanUsername, password: password.trim() },
        { withCredentials: true }
      );
      persistTokenIfNative(res.data?.token);
      await fetchUser();

      // Show guided Add-to-Home-Screen step on iPhone browser or when native PWA install is available
      if ((isIOS && !isStandalone) || deferredPrompt) {
        setActivatedUser(cleanUsername);
      } else {
        router.replace('/');
      }
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Konto konnte nicht erstellt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="w-full max-w-sm bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-2xl text-center text-xs text-slate-400">
        Prüfe Einladung...
      </div>
    );
  }

  // Step 2: Account active -> Guided Add-to-Home-Screen flow (iPhone / Android)
  if (activatedUser) {
    return (
      <div className="w-full max-w-sm bg-slate-900/95 border border-emerald-500/30 rounded-2xl p-6 shadow-2xl space-y-5 text-slate-100">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
          </div>
          <h1 className="text-lg font-bold text-white">Willkommen, {activatedUser}!</h1>
          <p className="text-xs text-slate-300">
            Dein MiaMusica-Konto ist aktiviert. Lege die App jetzt in 2 Tipps auf deinen Home-Bildschirm:
          </p>
        </div>

        {isIOS && !isStandalone && (
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center flex-shrink-0 text-sky-300">
                <Share className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-white">1. Unten auf „Teilen“ tippen</p>
                <p className="text-slate-400">Das Quadrat mit Pfeil nach oben in der Safari-Leiste.</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg bg-pink-500/20 border border-pink-400/30 flex items-center justify-center flex-shrink-0 text-pink-300">
                <PlusSquare className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-white">2. „Zum Home-Bildschirm“ wählen</p>
                <p className="text-slate-400">Kurz nach unten scrollen und oben rechts auf „Hinzufügen“ tippen.</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg bg-purple-500/20 border border-purple-400/30 flex items-center justify-center flex-shrink-0 text-purple-300">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-white">3. App vom Home-Bildschirm öffnen</p>
                <p className="text-slate-400">
                  Speichere dein Passwort im iPhone-Schlüsselbund — dann meldest du dich in der App per <strong className="text-slate-200">Face ID</strong> in 1 Sekunde an.
                </p>
              </div>
            </div>
          </div>
        )}

        {deferredPrompt && (
          <button
            type="button"
            onClick={handleNativeInstall}
            disabled={installingPwa}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition shadow-lg"
          >
            <Download className="w-4 h-4" />
            <span>{installingPwa ? 'Installiere...' : 'MiaMusica als App installieren'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => router.replace('/')}
          className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <span>Direkt im Browser weiter zur Musik</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (!valid) {
    return (
      <div className="w-full max-w-sm bg-slate-900/95 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-3 text-slate-100">
        <h1 className="text-base font-bold text-white">Einladung ungültig</h1>
        <p className="text-xs text-slate-400">
          Dieser Link ist abgelaufen oder wurde bereits verwendet.
        </p>
        <button
          type="button"
          onClick={() => router.replace('/login')}
          className="w-full bg-pink-600 hover:bg-pink-500 text-white text-sm font-semibold py-2.5 rounded-xl transition-colors"
        >
          Zur Anmeldung
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm space-y-3">
      {/* Helpful warning if opened inside WhatsApp / Mail / Instagram In-App Browser */}
      {isInAppWebView && (
        <div className="bg-amber-500/15 border border-amber-400/40 rounded-2xl p-3.5 text-xs text-amber-100 space-y-2 shadow-lg">
          <div className="flex items-start gap-2.5">
            <Compass className="w-4 h-4 text-amber-300 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-amber-200">Tipp: Zuerst in Safari öffnen</p>
              <p className="text-amber-100/85 leading-relaxed">
                Du bist gerade in einem In-App-Browser (z. B. WhatsApp). Tippe unten rechts auf das{' '}
                <strong>Safari-Symbol</strong>, damit du MiaMusica gleich auf deinen Home-Bildschirm legen kannst.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyInviteLink}
            className="w-full py-1.5 px-3 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-100 font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copiedLink ? 'Link kopiert ✓ — jetzt in Safari einfügen' : 'Einladungslink für Safari kopieren'}</span>
          </button>
        </div>
      )}

      <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-6 shadow-2xl text-slate-100">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-pink-600 to-purple-600 flex items-center justify-center shadow-lg">
            <Music2 className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white leading-tight">Konto erstellen</h1>
            <p className="text-[11px] text-slate-400">
              {inviteLabel ? `Einladung: ${inviteLabel}` : 'MiaMusica Familien-Einladung'}
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 px-3 py-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-xl">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="inv-user" className="block text-xs text-slate-300 mb-1 font-medium">
              Benutzername
            </label>
            <input
              id="inv-user"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              required
              minLength={2}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="z. B. anna"
              className="w-full border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white bg-slate-950 focus:outline-none focus:border-pink-500 transition"
            />
          </div>

          <div>
            <label htmlFor="inv-pass" className="block text-xs text-slate-300 mb-1 font-medium">
              Passwort (mind. 8 Zeichen)
            </label>
            <input
              id="inv-pass"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white bg-slate-950 focus:outline-none focus:border-pink-500 transition"
            />
          </div>

          <div>
            <label htmlFor="inv-pass2" className="block text-xs text-slate-300 mb-1 font-medium">
              Passwort wiederholen
            </label>
            <input
              id="inv-pass2"
              name="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white bg-slate-950 focus:outline-none focus:border-pink-500 transition"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-xl transition shadow-lg"
          >
            {submitting ? 'Erstelle Konto...' : 'Konto aktivieren'}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-sm bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-2xl text-center text-xs text-slate-400">
          Lade...
        </div>
      }
    >
      <InviteContent />
    </Suspense>
  );
}
