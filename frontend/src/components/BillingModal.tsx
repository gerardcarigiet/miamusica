'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, HardDrive, Users, Sparkles, Check, ExternalLink, Crown } from 'lucide-react';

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

interface PlanStatus {
  mode: string;
  plan: string;
  badge: string;
  notice: string;
  all_features_unlocked: boolean;
  trial_days_remaining: number | null;
  features: string[];
  family?: FamilySummary;
  customer_portal_url?: string | null;
}

interface BillingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 ** 2);
  return `${mb.toFixed(1)} MB`;
}

export default function BillingModal({ isOpen, onClose }: BillingModalProps) {
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setStatusMessage(null);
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
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCheckout = async (product: 'pro_studio' | 'family_cloud') => {
    setCheckoutLoading(product);
    setStatusMessage(null);
    try {
      const res = await axios.post(
        '/api/entitlements/checkout-url',
        { product },
        { withCredentials: true }
      );
      if (res.data?.configured && res.data?.checkout_url) {
        window.open(res.data.checkout_url, '_blank', 'noopener,noreferrer');
      } else {
        setStatusMessage(
          plan?.mode === 'open_beta'
            ? 'Während der Open Beta sind alle Funktionen bereits kostenlos freigeschaltet!'
            : 'Checkout-Link ist auf diesem Server noch nicht konfiguriert (Lemon Squeezy .env).'
        );
      }
    } catch (err: any) {
      setStatusMessage(err?.response?.data?.detail || 'Checkout konnte nicht gestartet werden.');
    } finally {
      setCheckoutLoading(null);
    }
  };

  const fam = plan?.family;
  const pct = Math.min(100, Math.max(0, fam?.storage_used_pct ?? 0));
  const barColor =
    pct >= 85 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Crown className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-white">Abo & Familienspeicher</h2>
              <p className="text-xs text-slate-400">
                {fam ? `${fam.name} · ${fam.member_count} / ${fam.max_members} Mitglieder` : 'MiaMusica Workspace'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-400">Lade Plan & Speicher...</div>
          ) : (
            <>
              {/* Active Plan & Storage Bar */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    <Sparkles className="w-3.5 h-3.5" />
                    {plan?.badge || 'MiaMusica'}
                  </span>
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

              {/* Upgrade Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-sm font-bold text-white">Digitizer Studio Pro</h3>
                      <span className="text-sm font-bold text-sky-300">CHF 19.90</span>
                    </div>
                    <p className="text-[11px] text-slate-400">Einmalzahlung · Lifetime-Lizenz</p>
                    <ul className="space-y-1.5 text-xs text-slate-300 pt-1">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        CD-Batch-Ripper & Album Bulk-Edit
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        Audio-Analyse, Mood-Radar & Auto-DJ
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        CarPlay / Subsonic & Offline-Batch
                      </li>
                    </ul>
                  </div>
                  <button
                    onClick={() => handleCheckout('pro_studio')}
                    disabled={checkoutLoading !== null}
                    className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                  >
                    {checkoutLoading === 'pro_studio' ? 'Wird geöffnet...' : 'Pro Studio wählen'}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="rounded-xl border border-amber-500/40 bg-gradient-to-b from-amber-500/10 to-slate-900/70 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-sm font-bold text-white">Family Cloud</h3>
                      <span className="text-sm font-bold text-amber-300">CHF 6.90 / Mt.</span>
                    </div>
                    <p className="text-[11px] text-amber-200/80">100 GB CH/EU Object Storage · bis 8 Mitglieder</p>
                    <ul className="space-y-1.5 text-xs text-slate-200 pt-1">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        100 GB sicherer CH/EU Familienspeicher
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        Bis zu 8 Familienmitglieder & Einladungen
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        Alle Pro-Features + Listen Together
                      </li>
                    </ul>
                  </div>
                  <button
                    onClick={() => handleCheckout('family_cloud')}
                    disabled={checkoutLoading !== null}
                    className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                  >
                    {checkoutLoading === 'family_cloud' ? 'Wird geöffnet...' : 'Family Cloud aktivieren'}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {plan?.customer_portal_url && (
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-400">
                    Rechnungen, Zahlungsmittel oder Kündigung jederzeit im Kundenportal verwalten.
                  </p>
                  <a
                    href={plan.customer_portal_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-500 text-xs text-slate-200 hover:text-white transition"
                  >
                    Kundenportal
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
