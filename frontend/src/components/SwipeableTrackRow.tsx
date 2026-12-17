'use client';

import React, { useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';

interface SwipeableTrackRowProps {
  children: React.ReactNode;
  onRemove: () => void;
  removeLabel?: string;
  showDesktopRemove?: boolean;
}

/**
 * Reusable iOS / Spotify-style swipe-to-remove wrapper for track rows.
 * - Short left swipe reveals the red "Entfernen" button.
 * - Full left swipe (> 150px) triggers onRemove immediately (intended to be paired with an Undo toast).
 * - Vertical scrolling is never hijacked.
 */
export default function SwipeableTrackRow({
  children,
  onRemove,
  removeLabel = 'Entfernen',
  showDesktopRemove = true,
}: SwipeableTrackRowProps) {
  const [offsetX, setOffsetX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const startRef = useRef<{ x: number; y: number; baseOffset: number; locked: 'x' | 'y' | null } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const REVEAL_WIDTH = 88;
  const FULL_SWIPE_THRESHOLD = 155;

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    startRef.current = {
      x: t.clientX,
      y: t.clientY,
      baseOffset: offsetX,
      locked: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const st = startRef.current;
    const t = e.touches[0];
    if (!st || !t) return;

    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        st.locked = 'y';
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        st.locked = 'x';
        setIsSwiping(true);
      } else {
        return;
      }
    }

    if (st.locked === 'x') {
      const next = Math.min(0, Math.max(-220, st.baseOffset + dx));
      setOffsetX(next);
    }
  };

  const handleTouchEnd = () => {
    const st = startRef.current;
    startRef.current = null;
    setIsSwiping(false);

    if (!st || st.locked !== 'x') return;

    const rowWidth = containerRef.current?.offsetWidth || 360;
    const triggerThreshold = Math.min(FULL_SWIPE_THRESHOLD, rowWidth * 0.45);

    if (Math.abs(offsetX) >= triggerThreshold) {
      setOffsetX(0);
      onRemove();
    } else if (Math.abs(offsetX) >= REVEAL_WIDTH * 0.5) {
      setOffsetX(-REVEAL_WIDTH);
    } else {
      setOffsetX(0);
    }
  };

  const handleTouchCancel = () => {
    startRef.current = null;
    setIsSwiping(false);
    setOffsetX(0);
  };

  return (
    <div ref={containerRef} className="relative overflow-hidden group/swipe">
      {/* Red Swipe-Reveal Action Layer (underneath) */}
      <div className="absolute inset-y-0 right-0 flex items-center justify-end bg-rose-600/95">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOffsetX(0);
            onRemove();
          }}
          className="h-full px-4 flex flex-col items-center justify-center gap-0.5 text-white text-[10px] font-bold tracking-wide active:bg-rose-700 transition min-w-[88px]"
          aria-label={removeLabel}
        >
          <Trash2 className="w-4 h-4" />
          <span>{removeLabel}</span>
        </button>
      </div>

      {/* Foreground Row Content */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onClick={() => {
          if (offsetX !== 0) {
            setOffsetX(0);
          }
        }}
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: isSwiping ? 'none' : 'transform 0.2s ease-out',
        }}
        className="relative bg-[#0a0a0d] sm:bg-[#0e071b] flex items-center"
      >
        <div className="flex-1 min-w-0">{children}</div>
        {showDesktopRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="hidden sm:inline-flex opacity-0 group-hover/swipe:opacity-100 focus:opacity-100 mr-2 p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition flex-shrink-0"
            title={removeLabel}
            aria-label={removeLabel}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
