'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  X,
  HardDrive,
  Users,
  Sparkles,
  Check,
  ExternalLink,
  Crown,
  Server,
  ShieldCheck,
  CheckCircle2,
  CreditCard,
  Clock,
  Gift,
} from 'lucide-react';
import { isSafeHttpsUrl } from '@/lib/freemiumEvents';
import { isNativeIosApp } from '@/lib/platform';
import { useLangStore } from '@/store/useLangStore';
import LanguageSwitcher from '@/components/LanguageSwitcher';

interface FamilySummary {
  id: number;
  name: string;
  slug: string;
  plan: string;
  storage_used_bytes: number;
  storage_quota_bytes: number;
  storage_used_pct: number;
  member_count: number;
  max_members: number;
}

interface BillingProductInfo {
  price_chf: number;
  interval: string;
  configured: boolean;
}

interface BillingInfo {
  provider: string;
  portal_available: boolean;
  products?: {
    family_cloud?: BillingProductInfo;
    family_cloud_yearly?: BillingProductInfo;
    pro_studio?: BillingProductInfo;
  };
}

interface PlanStatus {
  mode: 'open_beta' | 'freemium' | string;
  plan: 'open_beta' | 'reverse_trial' | 'free' | 'pro' | 'family_cloud' | string;
  badge: string;
  notice: string;
  all_features_unlocked: boolean;
  trial_days_remaining: number | null;
  features: string[];
  family?: FamilySummary;
  billing?: BillingInfo;
  customer_portal_url?: string | null;
}

interface BillingModalProps {
  isOpen: boolean;
  onClose: () => void;
  checkoutStatus?: 'success' | 'cancel' | null;
  onClearCheckoutStatus?: () => void;
}

type CheckoutProduct = 'family_cloud' | 'family_cloud_yearly' | 'pro_studio';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 ** 2);
  return `${mb.toFixed(1)} MB`;
}

function formatChf(value: number, wholeIfInteger = false): string {
  if (wholeIfInteger && Number.isInteger(value)) {
    return `${value}.–`;
  }
  return value.toFixed(2);
}

export default function BillingModal({
  isOpen,
  onClose,
  checkoutStatus = null,
  onClearCheckoutStatus,
}: BillingModalProps) {
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'yearly'>('yearly');
  const [checkoutLoading, setCheckoutLoading] = useState<CheckoutProduct | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showSuccessBanner, setShowSuccessBanner] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [voucherFeedback, setVoucherFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setStatusMessage(null);

    const urlHasSuccess =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('checkout') === 'success';
    setShowSuccessBanner(checkoutStatus === 'success' || urlHasSuccess);

    axios
      .get('/api/extras/plan', { withCredentials: true })
      .then((res) => {
        if (active) setPlan(res.data);
      })
      .catch(() => {
        if (active) setStatusMessage('Plan-Informationen konnten nicht geladen werden.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, checkoutStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const { lang, t } = useLangStore();
  const isNativeIos = typeof window !== 'undefined' && isNativeIosApp();
  const isOpenBeta = plan?.mode === 'open_beta';
  const currentPlan = plan?.plan || 'free';
  const isFamilyCloudActive = currentPlan === 'family_cloud';
  const isProStudioActive = currentPlan === 'pro';
  const isFreeActive = currentPlan === 'free';
  const isReverseTrial = currentPlan === 'reverse_trial';

  const monthlyPrice = plan?.billing?.products?.family_cloud?.price_chf ?? 6.9;
  const yearlyPrice = plan?.billing?.products?.family_cloud_yearly?.price_chf ?? 69;

  const selectedCloudProduct: CheckoutProduct =
    billingInterval === 'yearly' ? 'family_cloud_yearly' : 'family_cloud';

  const handleCheckout = async (product: CheckoutProduct) => {
    setCheckoutLoading(product);
    setStatusMessage(null);
    try {
      const res = await axios.post(
        '/api/entitlements/checkout-url',
        { product, locale: lang },
        { withCredentials: true }
      );
      if (res.data?.configured && isSafeHttpsUrl(res.data?.checkout_url)) {
        window.open(res.data.checkout_url, '_blank', 'noopener,noreferrer');
      } else {
        setStatusMessage(
          isOpenBeta
            ? 'Während der Open Beta sind alle Funktionen bereits kostenlos freigeschaltet!'
            : 'Der Online-Checkout ist aktuell noch nicht konfiguriert. Bitte versuche es später erneut.'
        );
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      const msg =
        typeof detail === 'string'
          ? detail
          : typeof detail?.message === 'string'
          ? detail.message
          : 'Checkout konnte nicht gestartet werden.';
      setStatusMessage(msg);
    } finally {
      setCheckoutLoading(null);
    }
  };

  const handleRedeemVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = voucherCode.trim().toUpperCase();
    if (clean.length < 5) {
      setVoucherFeedback({ ok: false, text: 'Bitte einen gültigen Gutschein-Code eingeben.' });
      return;
    }
    setVoucherLoading(true);
    setVoucherFeedback(null);
    try {
      const res = await axios.post(
        '/api/entitlements/redeem-voucher',
        { code: clean },
        { withCredentials: true }
      );
      setVoucherFeedback({
        ok: true,
        text: res.data?.message || 'Gutschein erfolgreich eingelöst!',
      });
      setVoucherCode('');
      if (res.data?.plan) {
        setPlan(res.data.plan);
      } else {
        const refreshed = await axios.get('/api/extras/plan', { withCredentials: true });
        setPlan(refreshed.data);
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setVoucherFeedback({
        ok: false,
        text: typeof detail === 'string' ? detail : 'Gutschein konnte nicht eingelöst werden.',
      });
    } finally {
      setVoucherLoading(false);
    }
  };

  const handleOpenPortal = async () => {
    setPortalLoading(true);
    setStatusMessage(null);
    try {
      const res = await axios.post('/api/entitlements/portal-url', { locale: lang }, { withCredentials: true });
      if (res.data?.configured && isSafeHttpsUrl(res.data?.portal_url)) {
        window.open(res.data.portal_url, '_blank', 'noopener,noreferrer');
        return;
      }
      if (isSafeHttpsUrl(plan?.customer_portal_url)) {
        window.open(plan.customer_portal_url, '_blank', 'noopener,noreferrer');
        return;
      }
      setStatusMessage(
        res.data?.reason ||
          'Für diesen Account ist aktuell noch kein Stripe-Kundenportal hinterlegt.'
      );
    } catch {
      if (isSafeHttpsUrl(plan?.customer_portal_url)) {
        window.open(plan.customer_portal_url, '_blank', 'noopener,noreferrer');
      } else {
        setStatusMessage('Das Kundenportal konnte gerade nicht geöffnet werden.');
      }
    } finally {
      setPortalLoading(false);
    }
  };

  const fam = plan?.family;
  const pct = Math.min(100, Math.max(0, fam?.storage_used_pct ?? 0));
  const barColor =
    pct >= 85 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-400' : 'bg-emerald-400';

  const showPortalSection = Boolean(
    plan?.billing?.portal_available ||
      isSafeHttpsUrl(plan?.customer_portal_url) ||
      isFamilyCloudActive ||
      isProStudioActive
  );

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="billing-modal-title"
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="billing-modal-title" className="text-base font-bold text-white truncate">
                Abo, Pläne &amp; Familienspeicher
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {fam
                  ? `${fam.name} · ${fam.member_count} / ${fam.max_members} Mitglieder`
                  : 'MiaMusica Workspace'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Lade Plan &amp; Speicher...
            </div>
          ) : (
            <>
              {/* Checkout Success Banner */}
              {showSuccessBanner && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-emerald-100 space-y-0.5">
                      <p className="font-bold text-emerald-50">
                        Willkommen in der Family Cloud!
                      </p>
                      <p className="text-emerald-200/90 leading-relaxed">
                        Vielen Dank für deine Unterstützung. Dein Upgrade wurde erfolgreich gestartet und wird innerhalb weniger Augenblicke vollständig aktiviert.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSuccessBanner(false);
                      onClearCheckoutStatus?.();
                    }}
                    className="p-1 rounded-lg text-emerald-200/70 hover:text-white hover:bg-emerald-500/20 transition"
                    aria-label="Bestätigung schliessen"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Active Plan & Storage Bar */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <Sparkles className="w-3.5 h-3.5" />
                      {plan?.badge || 'MiaMusica'}
                    </span>
                    {isReverseTrial && typeof plan?.trial_days_remaining === 'number' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-200 border border-indigo-400/30">
                        <Clock className="w-3.5 h-3.5 text-indigo-300" />
                        Noch {Math.max(0, Math.ceil(plan.trial_days_remaining))}{' '}
                        {Math.ceil(plan.trial_days_remaining) === 1 ? 'Tag' : 'Tage'} Pro-Testphase
                      </span>
                    )}
                  </div>
                  {fam && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                      <Users className="w-3.5 h-3.5 text-sky-400" />
                      {fam.member_count} / {fam.max_members} Mitglieder
                    </span>
                  )}
                </div>

                {plan?.notice && (
                  <p className="text-xs text-slate-300 leading-relaxed">{plan.notice}</p>
                )}

                {fam && (
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
                        <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                        Belegter Speicher
                      </span>
                      <span className="font-mono text-slate-200">
                        {formatBytes(fam.storage_used_bytes)} / {formatBytes(fam.storage_quota_bytes)} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {statusMessage && (
                <div className="px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200">
                  {statusMessage}
                </div>
              )}

              {/* 2 Main Plan Cards: Free vs Family Cloud */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Plan 1: MiaMusica Free */}
                <div
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-4 ${
                    isFreeActive
                      ? 'border-cyan-500/45 bg-slate-900/85'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">{t.billingFreeTitle}</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {t.billingFreeSub}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-extrabold text-white">CHF 0</span>
                        <p className="text-[10px] text-slate-400">für immer</p>
                      </div>
                    </div>

                    <ul className="space-y-2 text-xs text-slate-200 pt-1">
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>Eigene Musik immer frei abspielbar, Playlists &amp; Favoriten</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>3 GB Schweizer Cloud (1 Nutzer) &amp; Einzel-Offline-Download</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>Basis-Import (Dateien, Einzel-CDs, MP3-CDs &amp; Vinyl)</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>Mobile Web-App (PWA) &amp; Auto-/Drive-Modus</span>
                      </li>
                    </ul>
                  </div>

                  <div className="pt-2">
                    <div
                      className={`w-full py-2 px-3 rounded-lg border text-center text-xs font-semibold ${
                        isFreeActive
                          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400'
                      }`}
                    >
                      {isFreeActive ? t.billingFreeCurrent : t.billingFreeIncluded}
                    </div>
                  </div>
                </div>

                {/* Plan 2: Family Cloud (Recommended) */}
                <div className="rounded-xl border border-amber-500/50 bg-gradient-to-b from-amber-500/12 via-slate-900/85 to-slate-900/80 p-4 flex flex-col justify-between gap-4 shadow-[0_0_28px_rgba(245,158,11,0.1)]">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-white">Family Cloud</h3>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-400 text-slate-950">
                            {t.billingRecommended}
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-200/80 mt-0.5">
                          {t.billingFamilySub}
                        </p>
                      </div>
                    </div>

                    {/* Monthly / Yearly Toggle & Price Display (hidden on native iOS per App Store Guideline 3.1.1) */}
                    {!isNativeIos && (
                      <>
                        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
                          <button
                            type="button"
                            onClick={() => setBillingInterval('monthly')}
                            className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold transition ${
                              billingInterval === 'monthly'
                                ? 'bg-slate-800 text-white shadow'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {t.billingMonthly}
                          </button>
                          <button
                            type="button"
                            onClick={() => setBillingInterval('yearly')}
                            className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
                              billingInterval === 'yearly'
                                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40 shadow'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <span>{t.billingYearly}</span>
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                              {t.billingTwoMonthsFree}
                            </span>
                          </button>
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            {billingInterval === 'yearly' ? (
                              <>
                                <span className="text-xl font-extrabold text-white">
                                  CHF {formatChf(yearlyPrice, true)}
                                </span>
                                <span className="text-xs text-slate-400 ml-1">/ Jahr</span>
                              </>
                            ) : (
                              <>
                                <span className="text-xl font-extrabold text-white">
                                  CHF {formatChf(monthlyPrice)}
                                </span>
                                <span className="text-xs text-slate-400 ml-1">/ Mt.</span>
                              </>
                            )}
                          </div>
                          {billingInterval === 'yearly' && (
                            <span className="text-[11px] text-emerald-300 font-medium">
                              nur CHF {(yearlyPrice / 12).toFixed(2)}/Mt.
                            </span>
                          )}
                        </div>
                      </>
                    )}

                    <ul className="space-y-2 text-xs text-slate-200 pt-0.5">
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>100 GB Schweizer Cloud inkl. automatischer Backups</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>Bis zu 6 Familienmitglieder mit eigenem Profil</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>Alle Pro-Features &amp; alle 25+ Welten inklusive</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>CarPlay / Subsonic &amp; Listen Together</span>
                      </li>
                    </ul>
                  </div>

                  {isNativeIos ? (
                    <div className="rounded-xl border border-slate-700/80 bg-slate-900/80 p-3 text-[11px] text-slate-300 leading-relaxed">
                      Die Kontoverwaltung für MiaMusica Family Cloud erfolgt direkt über deinen Webbrowser.
                      Deine bestehende Mediathek und Self-Hosting-Funktionen bleiben jederzeit voll nutzbar.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {!isOpenBeta && !isFamilyCloudActive && (
                        <p className="text-[10px] leading-relaxed text-slate-400">
                          Erstbuchung: 30 Tage kostenlos (heute CHF 0.–), danach automatische Verlängerung zum
                          gewählten Tarif (CHF {billingInterval === 'yearly' ? `${formatChf(yearlyPrice, true)}/Jahr` : `${formatChf(monthlyPrice)}/Mt.`},
                          nicht MwSt.-pflichtig gemäss Art. 10 MWSTG), jederzeit im Stripe-Portal kündbar. Es gelten{' '}
                          <a href="/agb" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-200">
                            AGB
                          </a>{' '}
                          &amp;{' '}
                          <a href="/datenschutz" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-200">
                            Datenschutz
                          </a>
                          .
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCheckout(selectedCloudProduct)}
                        disabled={checkoutLoading !== null || isOpenBeta || isFamilyCloudActive}
                        className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/15 transition disabled:opacity-60 disabled:cursor-default"
                      >
                        {checkoutLoading === selectedCloudProduct
                          ? t.billingOpening
                          : isOpenBeta
                          ? 'Open Beta · bereits aktiv'
                          : isFamilyCloudActive
                          ? t.billingActivePlan
                          : billingInterval === 'yearly'
                          ? `${t.billingCtaYearly} (CHF ${formatChf(yearlyPrice, true)})`
                          : `${t.billingCtaMonthly} (CHF ${formatChf(monthlyPrice)})`}
                        {!isOpenBeta && !isFamilyCloudActive && checkoutLoading !== selectedCloudProduct && (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* CD-Retter / Gift Voucher Redemption (hidden on native iOS per App Store Guideline 3.1.1) */}
              {!isNativeIos && (
                <div className="rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-950/30 via-slate-900/80 to-slate-900/75 p-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-amber-400 shrink-0" />
                    <h3 className="text-xs font-bold text-amber-100">
                      CD-Retter oder Gutschein-Code einlösen
                    </h3>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Du hast eine CD-Retter Box oder eine MiaMusica-Gutscheinkarte erhalten? Gib deinen Code hier ein, um dein Family-Cloud-Jahr sofort zu aktivieren.
                  </p>
                  <form onSubmit={handleRedeemVoucher} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                      placeholder="CDRETTER-XXXX-XXXX"
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950/85 px-3 py-2 text-xs font-mono uppercase text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      disabled={voucherLoading || voucherCode.trim().length < 5}
                      className="shrink-0 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition disabled:opacity-50"
                    >
                      {voucherLoading ? 'Prüfe…' : 'Einlösen'}
                    </button>
                  </form>
                  {voucherFeedback && (
                    <p
                      className={`text-xs rounded-lg px-3 py-2 border ${
                        voucherFeedback.ok
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                          : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                      }`}
                    >
                      {voucherFeedback.text}
                    </p>
                  )}
                </div>
              )}

              {/* Self-Hosting & Independence Info Block */}
              <div className="rounded-xl border border-indigo-500/25 bg-gradient-to-r from-indigo-950/35 via-slate-900/75 to-slate-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                      <Server className="w-4 h-4 text-indigo-400" />
                      {t.billingSelfHostTitle}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                      Open Source · AGPL-3.0
                    </span>
                    {isProStudioActive && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                        Pro aktiv
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {t.billingSelfHostDesc}
                  </p>
                </div>
                <a
                  href="https://github.com/gerardcarigiet/miamusica"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 py-2 px-4 rounded-xl border border-indigo-400/40 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-100 text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <span>GitHub &amp; Docker</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Trust Anchor Footer + Language Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed flex-1 min-w-[220px]">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <p>{t.billingTrustNote}</p>
                </div>
                <LanguageSwitcher />
              </div>

              {/* Stripe Customer Portal (hidden on native iOS per App Store Guideline 3.1.1) */}
              {showPortalSection && !isNativeIos && (
                <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-400">
                    {t.billingPortalHint}
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenPortal}
                    disabled={portalLoading}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-700 hover:border-slate-500 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-200 hover:text-white transition disabled:opacity-60"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-amber-400" />
                    <span>{portalLoading ? t.billingPortalBusy : t.billingPortalBtn}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
