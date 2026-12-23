'use client';

import React, { useState, useEffect } from 'react';
import axios from 'axios';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore, persistTokenIfNative } from '@/store/useAuthStore';
import { useLangStore } from '@/store/useLangStore';
import LanguageSwitcher from '@/components/LanguageSwitcher';

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export default function SignupPage() {
  const [familyName, setFamilyName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [baseDomain, setBaseDomain] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [countryCode, setCountryCode] = useState('CH');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherPreview, setVoucherPreview] = useState<{
    valid: boolean;
    status: string;
    months: number;
    label: string;
    partner_slug?: string | null;
  } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { user, isLoading, fetchUser } = useAuthStore();
  const { t } = useLangStore();
  const router = useRouter();

  useEffect(() => {
    axios
      .get('/api/auth/setup-status')
      .then((res) => {
        if (res.data?.app_base_domain) {
          setBaseDomain(String(res.data.app_base_domain));
        }
      })
      .catch(() => {});

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const v = (params.get('voucher') || params.get('code') || '').trim().toUpperCase();
      if (v) {
        setVoucherCode(v);
      }
    }
  }, []);

  useEffect(() => {
    const clean = voucherCode.trim().toUpperCase();
    if (clean.length < 5) {
      setVoucherPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      axios
        .get(`/api/entitlements/voucher-preview/${encodeURIComponent(clean)}`)
        .then((res) => setVoucherPreview(res.data || null))
        .catch(() => setVoucherPreview(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [voucherCode]);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace('/');
    }
  }, [isLoading, user, router]);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (familyName.trim().length < 2) {
      setError('Bitte einen Familiennamen eingeben (mind. 2 Zeichen).');
      return;
    }
    if (password.length < 8) {
      setError('Passwort muss mindestens 8 Zeichen lang sein.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwörter stimmen nicht überein.');
      return;
    }
    if (!acceptTerms) {
      setError(t.legalConsentError);
      return;
    }

    setLoading(true);
    try {
      const res = await axios.post(
        '/api/auth/register-family',
        {
          family_name: familyName.trim(),
          slug: slug.trim() || undefined,
          username: username.trim(),
          email: email.trim() || undefined,
          password,
          country_code: countryCode,
          accept_terms: acceptTerms,
        },
        { withCredentials: true }
      );
      persistTokenIfNative(res.data?.token);
      if (voucherCode.trim().length >= 5) {
        try {
          await axios.post(
            '/api/entitlements/redeem-voucher',
            { code: voucherCode.trim() },
            { withCredentials: true }
          );
        } catch {
          // Account was still created cleanly; user can retry in BillingModal
        }
      }
      const workspaceUrl: string | undefined = res.data?.workspace_url;
      if (workspaceUrl && typeof window !== 'undefined') {
        try {
          const parsedTarget = new URL(workspaceUrl);
          const isSafeProto = parsedTarget.protocol === 'https:' || parsedTarget.protocol === 'http:';
          const targetHost = parsedTarget.host;
          const onBaseDomain =
            baseDomain &&
            (window.location.host === baseDomain || window.location.host.endsWith(`.${baseDomain}`));
          const targetInBaseDomain =
            baseDomain &&
            (targetHost === baseDomain || targetHost.endsWith(`.${baseDomain}`));
          if (isSafeProto && targetHost && targetInBaseDomain && targetHost !== window.location.host && onBaseDomain) {
            window.location.href = `${parsedTarget.origin}/`;
            return;
          }
        } catch {
          // fallback to router.replace('/')
        }
      }
      await fetchUser();
      router.replace('/');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Registrierung fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-sm space-y-5">
      <div className="flex flex-col items-center text-center gap-2.5">
        <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-slate-950 via-purple-950 to-slate-900 border border-cyan-400/50 shadow-[0_0_24px_rgba(168,85,247,0.35)] flex items-center justify-center">
          <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-pink-500 to-cyan-400" />
        </div>
        <div>
          <p className="text-lg font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
            MiaMusica
          </p>
          <p className="text-xs text-slate-400">100 % privat &amp; werbefrei · CH &amp; LI</p>
        </div>
      </div>

      <div className="w-full rounded-2xl border border-white/10 bg-slate-950/75 backdrop-blur-xl p-6 shadow-2xl shadow-purple-950/30">
        <h1 className="text-base font-semibold text-white mb-1">{t.signupTitle}</h1>
        <p className="text-xs text-slate-400 mb-5 leading-relaxed">
          {t.signupSubtitle}
        </p>

        {error && (
          <div className="mb-4 px-3 py-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-lg">
            {error}
          </div>
        )}

        <form onSubmit={handleSignup} className="space-y-3.5">
          <div>
            <label htmlFor="signup-family" className="block text-xs text-slate-300 mb-1">
              {t.familyNameLabel}
            </label>
            <input
              id="signup-family"
              type="text"
              required
              minLength={2}
              maxLength={60}
              placeholder={t.familyNamePlaceholder}
              value={familyName}
              onChange={(e) => {
                const val = e.target.value;
                setFamilyName(val);
                if (!slugTouched) setSlug(toSlug(val));
              }}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
            />
          </div>

          {baseDomain && (
            <div>
              <label htmlFor="signup-slug" className="block text-xs text-slate-300 mb-1">
                Deine persönliche Adresse
              </label>
              <div className="flex items-center rounded-lg border border-white/10 bg-slate-900/80 focus-within:border-cyan-400/60 transition overflow-hidden">
                <input
                  id="signup-slug"
                  type="text"
                  minLength={3}
                  maxLength={40}
                  placeholder="sonounitaliano"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40));
                  }}
                  className="flex-1 min-w-0 bg-transparent px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none"
                />
                <span className="px-2.5 py-2 text-xs text-slate-400 bg-slate-950/60 border-l border-white/10 shrink-0 font-mono">
                  .{baseDomain}
                </span>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="signup-user" className="block text-xs text-slate-300 mb-1">
              {t.adminUsernameLabel}
            </label>
            <input
              id="signup-user"
              type="text"
              autoComplete="username"
              required
              minLength={2}
              maxLength={32}
              placeholder="z. B. anna"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-xs text-slate-300 mb-1">
              {t.emailOptionalLabel}
            </label>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              placeholder="name@beispiel.ch"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
            />
          </div>

          <div>
            <label htmlFor="signup-pass" className="block text-xs text-slate-300 mb-1">
              {t.passwordLabel} (min. 8)
            </label>
            <input
              id="signup-pass"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
            />
          </div>

          <div>
            <label htmlFor="signup-pass2" className="block text-xs text-slate-300 mb-1">
              {t.passwordLabel} (2×)
            </label>
            <input
              id="signup-pass2"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
            />
          </div>

          <div>
            <label htmlFor="signup-country" className="block text-xs text-slate-300 mb-1">
              {t.countryLabel}
            </label>
            <select
              id="signup-country"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-400/60 transition"
            >
              <option value="CH">{t.countryCh}</option>
              <option value="LI">{t.countryLi}</option>
            </select>
          </div>

          <div>
            <label htmlFor="signup-voucher" className="block text-xs text-slate-300 mb-1">
              🎁 CD-Retter / Gutschein-Code <span className="text-slate-500">(optional)</span>
            </label>
            <input
              id="signup-voucher"
              type="text"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
              placeholder="z. B. CDRETTER-7K4M-9P2X"
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 px-3 py-2 text-sm font-mono uppercase text-white placeholder-slate-500 focus:outline-none focus:border-amber-400/60 transition"
            />
            {voucherPreview && (
              <p
                className={`mt-1.5 text-xs rounded-lg px-2.5 py-1.5 border ${
                  voucherPreview.valid
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                }`}
              >
                {voucherPreview.valid
                  ? `✨ Gutschein erkannt: ${voucherPreview.label || `${voucherPreview.months} Monate Family Cloud`} wird direkt aktiviert.`
                  : voucherPreview.status === 'redeemed'
                    ? 'Dieser Gutschein-Code wurde bereits eingelöst.'
                    : voucherPreview.status === 'expired'
                      ? 'Dieser Gutschein-Code ist abgelaufen.'
                      : 'Code nicht erkannt — bitte Schreibweise prüfen.'}
              </p>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              required
              className="mt-0.5 rounded border-white/20 bg-slate-900 text-pink-500 focus:ring-cyan-400/60"
            />
            <span>
              {t.legalConsentPrefix}{' '}
              <Link href="/agb" target="_blank" className="text-cyan-300 hover:text-cyan-200 underline">
                {t.terms}
              </Link>{' '}
              {t.legalConsentAnd}{' '}
              <Link href="/datenschutz" target="_blank" className="text-cyan-300 hover:text-cyan-200 underline">
                {t.privacy}
              </Link>
              {t.legalConsentSuffix}
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 shadow-lg shadow-pink-950/30 transition"
          >
            {loading ? t.signupBusy : t.signupBtn}
          </button>
        </form>
      </div>

      <div className="text-center space-y-2.5 text-xs text-slate-400">
        <div className="flex justify-center">
          <LanguageSwitcher />
        </div>
        <p>
          {t.alreadyHaveAccount}{' '}
          <Link href="/login" className="text-cyan-300 hover:text-cyan-200 underline underline-offset-2 transition">
            {t.loginLink}
          </Link>
        </p>
        <p className="flex justify-center gap-3 text-[11px] text-slate-500">
          <Link href="/impressum" className="hover:text-slate-300 underline">{t.imprint}</Link>
          <Link href="/agb" className="hover:text-slate-300 underline">{t.terms}</Link>
          <Link href="/datenschutz" className="hover:text-slate-300 underline">{t.privacy}</Link>
        </p>
      </div>
    </div>
  );
}
