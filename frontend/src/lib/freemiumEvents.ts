'use client';

import axios from 'axios';

export type PaywallCode =
  | 'FEATURE_UPGRADE_REQUIRED'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'MEMBER_LIMIT_REACHED'
  | string;

export interface PaywallEventDetail {
  code: PaywallCode;
  feature?: string;
  plan?: string;
  message?: string;
}

export interface OpenBillingModalOptions {
  checkoutStatus?: 'success' | 'cancel' | null;
}

type PaywallListener = (detail: PaywallEventDetail) => void;
type BillingModalListener = (options?: OpenBillingModalOptions) => void;

const paywallListeners = new Set<PaywallListener>();
const billingModalListeners = new Set<BillingModalListener>();

let interceptorInstalled = false;

export function subscribePaywallPrompt(fn: PaywallListener): () => void {
  paywallListeners.add(fn);
  return () => {
    paywallListeners.delete(fn);
  };
}

export function emitPaywallPrompt(detail: PaywallEventDetail): void {
  paywallListeners.forEach((fn) => fn(detail));
}

export function subscribeOpenBillingModal(fn: BillingModalListener): () => void {
  billingModalListeners.add(fn);
  return () => {
    billingModalListeners.delete(fn);
  };
}

export function openBillingModal(options?: OpenBillingModalOptions): void {
  billingModalListeners.forEach((fn) => fn(options));
}

export function isSafeHttpsUrl(raw?: string | null): raw is string {
  if (!raw) return false;
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

export function installFreemiumInterceptor(): void {
  if (typeof window === 'undefined' || interceptorInstalled) return;
  interceptorInstalled = true;

  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error?.response?.status === 402) {
        const rawDetail = error?.response?.data?.detail;
        let payload: PaywallEventDetail;

        if (rawDetail && typeof rawDetail === 'object') {
          payload = {
            code: typeof rawDetail.code === 'string' ? rawDetail.code : 'FEATURE_UPGRADE_REQUIRED',
            feature: typeof rawDetail.feature === 'string' ? rawDetail.feature : undefined,
            plan: typeof rawDetail.plan === 'string' ? rawDetail.plan : undefined,
            message: typeof rawDetail.message === 'string' ? rawDetail.message : undefined,
          };
        } else if (typeof rawDetail === 'string' && rawDetail.trim()) {
          payload = {
            code: 'FEATURE_UPGRADE_REQUIRED',
            message: rawDetail,
          };
        } else {
          payload = {
            code: 'FEATURE_UPGRADE_REQUIRED',
          };
        }

        emitPaywallPrompt(payload);
      }

      return Promise.reject(error);
    }
  );
}
