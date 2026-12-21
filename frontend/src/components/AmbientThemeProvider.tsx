'use client';

import React, { useEffect, useState } from 'react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useNavStore } from '@/store/useNavStore';
import { usePlatform } from '@/hooks/usePlatform';
import { extractCoverColors, ExtractedColors } from '@/utils/colorExtractor';

export default function AmbientThemeProvider({ children }: { children: React.ReactNode }) {
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const flightMode = useNavStore((state) => state.flightMode);
  const { isWideScreen } = usePlatform();
  const [colors, setColors] = useState<ExtractedColors>({
    primary: '#ff007f',
    secondary: '#00f0ff',
    glowBg: 'rgba(255, 0, 127, 0.35)',
  });

  useEffect(() => {
    if (flightMode) return;
    let isMounted = true;
    extractCoverColors(currentTrack?.cover_path).then((res) => {
      if (!isMounted) return;
      setColors(res);

      if (typeof document !== 'undefined') {
        const root = document.documentElement;
        root.style.setProperty('--cover-primary', res.primary);
        root.style.setProperty('--cover-secondary', res.secondary);
        root.style.setProperty('--cover-glow-bg', res.glowBg);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [currentTrack?.cover_path, flightMode]);

  if (flightMode) {
    return <>{children}</>;
  }

  return (
    <>
      {isWideScreen ? (
        /* Desktop/Tablet: Dynamic Cover-Colored Glowing Orbs (pure radial-gradient, 0px blur-filter GPU cost) */
        <div className="fixed inset-0 pointer-events-none z-[-1] overflow-hidden" aria-hidden="true">
          <div
            className="absolute -top-48 -left-48 w-[760px] h-[760px] rounded-full opacity-40 transition-all duration-1000 ease-in-out animate-fluid-1 will-change-transform"
            style={{ background: `radial-gradient(circle, ${colors.primary} 0%, transparent 68%)` }}
          />
          <div
            className="absolute top-1/4 -right-48 w-[800px] h-[800px] rounded-full opacity-35 transition-all duration-1000 ease-in-out animate-fluid-2 will-change-transform"
            style={{ background: `radial-gradient(circle, ${colors.secondary} 0%, transparent 68%)` }}
          />
          <div
            className="absolute -bottom-48 left-1/4 w-[820px] h-[820px] rounded-full opacity-30 transition-all duration-1000 ease-in-out animate-fluid-3 will-change-transform"
            style={{ background: `radial-gradient(circle, ${colors.primary} 0%, transparent 68%)` }}
          />
        </div>
      ) : (
        /* Mobile: Silky Apple-Music-style Cover-Color Aurora (0% blur/RAF cost, rich visual depth) */
        <div
          className="fixed inset-0 pointer-events-none z-[-1] transition-[background] duration-1000 ease-out"
          aria-hidden="true"
          style={{
            background: `radial-gradient(ellipse 95% 48% at 50% -6%, ${colors.glowBg}, transparent 72%), radial-gradient(ellipse 75% 38% at 88% 88%, color-mix(in srgb, ${colors.secondary} 22%, transparent), transparent 70%)`,
          }}
        />
      )}

      {children}
    </>
  );
}
