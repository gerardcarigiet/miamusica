'use client';

import React from 'react';
import { usePlatform } from '@/hooks/usePlatform';

export default function FluidBackground() {
  const { isWideScreen } = usePlatform();

  if (!isWideScreen) return null;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-[-2]" aria-hidden="true">
      {/* GPU-friendly radial-gradient morphing orbs (zero blur-filter rasterization cost) */}
      <div
        className="absolute top-[-15%] left-[-15%] w-[75vw] h-[75vw] rounded-full opacity-35 animate-fluid-1 will-change-transform"
        style={{ background: 'radial-gradient(circle, rgba(255,0,127,0.55) 0%, rgba(162,0,255,0.28) 42%, transparent 70%)' }}
      />
      <div
        className="absolute bottom-[-20%] right-[-15%] w-[70vw] h-[70vw] rounded-full opacity-30 animate-fluid-2 will-change-transform"
        style={{ background: 'radial-gradient(circle, rgba(0,240,255,0.5) 0%, rgba(59,130,246,0.25) 44%, transparent 70%)' }}
      />
    </div>
  );
}
