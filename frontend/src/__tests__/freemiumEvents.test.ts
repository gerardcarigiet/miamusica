import { describe, expect, it, vi } from 'vitest';
import {
  emitPaywallPrompt,
  isSafeHttpsUrl,
  openBillingModal,
  subscribeOpenBillingModal,
  subscribePaywallPrompt,
} from '@/lib/freemiumEvents';

describe('freemiumEvents & safe billing redirects', () => {
  it('accepts only valid https URLs and blocks http/javascript/relative URLs', () => {
    expect(isSafeHttpsUrl('https://checkout.stripe.com/c/pay/cs_test_123')).toBe(true);
    expect(isSafeHttpsUrl('http://checkout.stripe.com/insecure')).toBe(false);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('/relative/path')).toBe(false);
    expect(isSafeHttpsUrl('')).toBe(false);
    expect(isSafeHttpsUrl(null)).toBe(false);
  });

  it('delivers paywall prompt events to subscribers and unsubscribes cleanly', () => {
    const listener = vi.fn();
    const unsub = subscribePaywallPrompt(listener);

    emitPaywallPrompt({
      code: 'feature_requires_upgrade',
      feature: 'audio_analysis_mood_radar',
      detail: 'Pro Studio required',
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'feature_requires_upgrade',
        feature: 'audio_analysis_mood_radar',
      })
    );

    unsub();
    emitPaywallPrompt({ code: 'storage_quota_exceeded' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('delivers billing modal open events with options', () => {
    const listener = vi.fn();
    const unsub = subscribeOpenBillingModal(listener);
    openBillingModal({ highlightProduct: 'pro_studio', checkoutStatus: 'success' });
    expect(listener).toHaveBeenCalledWith({
      highlightProduct: 'pro_studio',
      checkoutStatus: 'success',
    });
    unsub();
  });
});
