'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isVirtualRadioTrack, usePlayerStore } from '@/store/usePlayerStore';

export const SEEK_DELTA_EVENT = 'miamusica:seek-delta';

/**
 * Pure helper to clamp a relative seek jump within [0, duration - 0.5].
 */
export function computeClampedSeekTarget(
  currentTime: number,
  duration: number,
  deltaSec: number
): number {
  const safeCur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const maxPos = safeDur > 1 ? safeDur - 0.5 : safeDur;
  return Math.max(0, Math.min(maxPos, safeCur + deltaSec));
}

/**
 * Computes the step size in seconds for Hi-Fi audible scrubbing:
 * ±4s initially, accelerating to ±10s after holding for 2+ seconds.
 */
export function computeHoldSeekStepSec(
  elapsedHoldMs: number,
  direction: -1 | 1,
  baseStepSec = 4,
  fastStepSec = 10,
  fastAfterMs = 2000
): number {
  const step = elapsedHoldMs >= fastAfterMs ? fastStepSec : baseStepSec;
  return direction * step;
}

export function dispatchSeekDelta(deltaSec: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(deltaSec) || deltaSec === 0) return;
  window.dispatchEvent(new CustomEvent(SEEK_DELTA_EVENT, { detail: { delta: deltaSec } }));
}

export interface UseHoldToSeekOptions {
  direction: -1 | 1;
  onTap: () => void;
  onSeekDelta?: (deltaSec: number) => void;
  canSeek?: () => boolean;
  holdDelayMs?: number;
  intervalMs?: number;
  baseStepSec?: number;
  fastStepSec?: number;
  fastAfterMs?: number;
}

/**
 * Classic Hi-Fi CD/Tape-deck Prev/Next behavior:
 * - Short tap (< 350 ms) triggers `onTap` (normal previous/next track)
 * - Holding (>= 350 ms) enters audible fast-rewind / fast-forward scrubbing
 *   (±4s every 180 ms, accelerating to ±10s after 2s held).
 */
export function useHoldToSeek({
  direction,
  onTap,
  onSeekDelta,
  canSeek,
  holdDelayMs = 350,
  intervalMs = 180,
  baseStepSec = 4,
  fastStepSec = 10,
  fastAfterMs = 2000,
}: UseHoldToSeekOptions) {
  const [isSeeking, setIsSeeking] = useState(false);

  const holdTimerRef = useRef<number | null>(null);
  const repeatTimerRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef<number>(0);
  const didHoldSeekRef = useRef<boolean>(false);
  const pointerActiveRef = useRef<boolean>(false);

  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const onSeekDeltaRef = useRef(onSeekDelta);
  onSeekDeltaRef.current = onSeekDelta;
  const canSeekRef = useRef(canSeek);
  canSeekRef.current = canSeek;

  const clearTimers = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (repeatTimerRef.current !== null) {
      window.clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
    setIsSeeking(false);
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const checkSeekable = useCallback((): boolean => {
    if (canSeekRef.current && !canSeekRef.current()) return false;
    const st = usePlayerStore.getState();
    if (!st.currentTrack || isVirtualRadioTrack(st.currentTrack)) return false;
    return Number.isFinite(st.duration) && st.duration > 1;
  }, []);

  const performSeekTick = useCallback(() => {
    const elapsed = performance.now() - holdStartedAtRef.current;
    const delta = computeHoldSeekStepSec(elapsed, direction, baseStepSec, fastStepSec, fastAfterMs);
    if (onSeekDeltaRef.current) {
      onSeekDeltaRef.current(delta);
    } else {
      dispatchSeekDelta(delta);
    }
  }, [direction, baseStepSec, fastStepSec, fastAfterMs]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      // Ignore right-clicks
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearTimers();
      pointerActiveRef.current = true;
      didHoldSeekRef.current = false;

      if (!checkSeekable()) return;

      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        if (!pointerActiveRef.current || !checkSeekable()) return;
        didHoldSeekRef.current = true;
        holdStartedAtRef.current = performance.now();
        setIsSeeking(true);
        performSeekTick();
        repeatTimerRef.current = window.setInterval(() => {
          if (!pointerActiveRef.current || !checkSeekable()) {
            clearTimers();
            return;
          }
          performSeekTick();
        }, intervalMs);
      }, holdDelayMs);
    },
    [clearTimers, checkSeekable, performSeekTick, holdDelayMs, intervalMs]
  );

  const stopHolding = useCallback(() => {
    pointerActiveRef.current = false;
    clearTimers();
  }, [clearTimers]);

  const onClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (didHoldSeekRef.current) {
        didHoldSeekRef.current = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      onTapRef.current();
    },
    []
  );

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  }, []);

  return {
    isSeeking,
    buttonProps: {
      onPointerDown,
      onPointerUp: stopHolding,
      onPointerLeave: stopHolding,
      onPointerCancel: stopHolding,
      onClick,
      onContextMenu,
    },
  };
}
