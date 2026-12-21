'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Clock, HardDrive, Sparkles, X } from 'lucide-react';
import { openBillingModal } from '@/lib/freemiumEvents';

export interface PlanFamilySummary {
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

export interface PlanStatusResponse {
  mode: 'open_beta' | 'freemium' | string;
  plan: 'open_beta' | 'reverse_trial' | 'free' | 'pro' | 'family_cloud' | string;
  badge: string;
  notice: string;
  all_features_unlocked: boolean;
  trial_days_remaining: number | null;
  features: string[];
  family?: PlanFamilySummary;
  customer_portal_url?: string | null;
}

interface TrialStatusBannerProps {
  planData?: PlanStatusResponse | null;
}

const DISMISS_SESSION_KEY = 'miamusica_trial_banner_dismissed_v1';

export default function TrialStatusBanner({ planData }: TrialStatusBannerProps) {
  const [fetchedPlan, setFetchedPlan] = useState<PlanStatusResponse | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (sessionStorage.getItem(DISMISS_SESSION_KEY) === '1') {
        setDismissed(true);
      }
    } catch {
      // ignore sessionStorage errors
    }
  }, []);

  useEffect(() => {
    if (planData !== undefined) return;
    let active = true;

    const loadPlan = () => {
      axios
        .get('/api/extras/plan', { withCredentials: true })
        .then((res) => {
          if (active && res.data) {
            setFetchedPlan(res.data as PlanStatusResponse);
          }
        })
        .catch(() => {
          // Silently ignore — banner is non-critical
        });
    };

    loadPlan();
    const onRefresh = () => loadPlan();
    window.addEventListener('miamusica:plan-updated', onRefresh);
    return () => {
      active = false;
      window.removeEventListener('miamusica:plan-updated', onRefresh);
    };
  }, [planData]);

  const plan = planData !== undefined ? planData : fetchedPlan;

  if (dismissed || !plan || plan.mode !== 'freemium') {
    return null;
  }

  const pct = Math.min(100, Math.max(0, plan.family?.storage_used_pct ?? 0));
  const roundedPct = Math.round(pct);

  const showReverseTrial =
    plan.plan === 'reverse_trial' &&
    typeof plan.trial_days_remaining === 'number' &&
    plan.trial_days_remaining <= 10;

  const showFreeStorageWarning = plan.plan === 'free' && pct >= 80;
  const showPaidStorageWarning =
    (plan.plan === 'family_cloud' || plan.plan === 'pro') && pct >= 85;

  if (!showReverseTrial && !showFreeStorageWarning && !showPaidStorageWarning) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    } catch {
      // ignore
    }
  };

  if (showReverseTrial) {
    const days = Math.max(0, Math.ceil(plan.trial_days_remaining ?? 0));
    const dayLabel = days === 1 ? '1 Tag' : `${days} Tage`;
    return (
      <div className="mb-3 rounded-xl border border-indigo-400/30 bg-gradient-to-r from-indigo-950/75 via-slate-900/85 to-amber-950/50 backdrop-blur-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[11px] font-semibold shrink-0">
            <Clock className="w-3 h-3" />
            Pro-Testphase · noch {dayLabel}
          </span>
          <span className="text-slate-300 truncate">
            danach bleiben deine Songs kostenlos abspielbar
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openBillingModal()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 hover:text-amber-100 text-[11px] font-semibold transition"
          >
            <Sparkles className="w-3 h-3" />
            <span>Pläne ansehen</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition"
            aria-label="Hinweis ausblenden"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-3 rounded-xl border border-amber-500/35 bg-gradient-to-r from-amber-950/65 via-slate-900/85 to-rose-950/50 backdrop-blur-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100 shadow-sm">
      <div className="flex items-center gap-2 min-w-0">
        <HardDrive className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="truncate">
          {showFreeStorageWarning
            ? `${roundedPct} % deiner 3 GB Free-Cloud belegt — auf 100 GB Family Cloud upgraden`
            : `${roundedPct} % deines Cloud-Speichers belegt — Speicherübersicht prüfen`}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => openBillingModal()}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold transition"
        >
          <span>{showFreeStorageWarning ? 'Upgraden' : 'Pläne ansehen'}</span>
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-lg text-amber-200/70 hover:text-white hover:bg-slate-800/70 transition"
          aria-label="Hinweis ausblenden"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
