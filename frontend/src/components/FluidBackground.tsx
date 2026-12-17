'use client';

import React from 'react';
import { usePlatform } from '@/hooks/usePlatform';

export default function FluidBackground() {
  const { isWideScreen } = usePlatform();

  if (!isWideScreen) return null;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-[-2]" aria-hidden="true">
      {/* 3D Liquid Morphing Blob 1 (Neon Pink & Cyan) */}
      <div className="absolute top-[-10%] left-[-10%] w-[65vw] h-[65vw] rounded-full bg-gradient-to-r from-[#ff007f] via-[#a200ff] to-[#00f0ff] blur-[110px] opacity-35 animate-fluid-1" />

      {/* 3D Liquid Morphing Blob 2 (Cyber Cyan & Magenta) */}
      <div className="absolute bottom-[-15%] right-[-10%] w-[60vw] h-[60vw] rounded-full bg-gradient-to-r from-[#00f0ff] via-[#3b82f6] to-[#ff007f] blur-[100px] opacity-30 animate-fluid-2" />

      {/* 3D Liquid Morphing Blob 3 (Laser Purple & Sun Gold) */}
      <div className="absolute top-[35%] left-[25%] w-[45vw] h-[45vw] rounded-full bg-gradient-to-r from-[#a200ff] via-[#facc15] to-[#ff007f] blur-[120px] opacity-25 animate-fluid-3" />
    </div>
  );
}
