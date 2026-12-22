import { describe, expect, it } from 'vitest';
import {
  computeClampedSeekTarget,
  computeHoldSeekStepSec,
} from '@/hooks/useHoldToSeek';

describe('useHoldToSeek math helpers', () => {
  it('clamps forward and backward seek jumps within [0, duration - 0.5]', () => {
    expect(computeClampedSeekTarget(10, 200, 4)).toBe(14);
    expect(computeClampedSeekTarget(2, 200, -4)).toBe(0);
    expect(computeClampedSeekTarget(198, 200, 10)).toBe(199.5);
    expect(computeClampedSeekTarget(0, 0, 10)).toBe(0);
  });

  it('uses ±4s initially and accelerates to ±10s after 2s held', () => {
    expect(computeHoldSeekStepSec(0, 1)).toBe(4);
    expect(computeHoldSeekStepSec(1500, 1)).toBe(4);
    expect(computeHoldSeekStepSec(2000, 1)).toBe(10);
    expect(computeHoldSeekStepSec(500, -1)).toBe(-4);
    expect(computeHoldSeekStepSec(2500, -1)).toBe(-10);
  });
});
