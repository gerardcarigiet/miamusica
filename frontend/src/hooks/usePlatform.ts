'use client';

import { useEffect, useState } from 'react';

export type PlatformKind = 'mobile' | 'web' | 'desktop';

export interface PlatformInfo {
  platform: PlatformKind;
  isMobile: boolean;
  isWeb: boolean;
  isDesktopApp: boolean;
  /** True on Tablet & Desktop viewports (>= 768px) or Electron Desktop App */
  isWideScreen: boolean;
}

export function detectPlatform(): PlatformInfo {
  if (typeof window === 'undefined') {
    return {
      platform: 'web',
      isMobile: false,
      isWeb: true,
      isDesktopApp: false,
      isWideScreen: true,
    };
  }
  const isDesktopApp = Boolean((window as any).miamusicaDesktop?.isDesktop);
  const isWideScreen = isDesktopApp || window.innerWidth >= 768;
  const platform: PlatformKind = isDesktopApp ? 'desktop' : isWideScreen ? 'web' : 'mobile';

  return {
    platform,
    isMobile: platform === 'mobile',
    isWeb: platform === 'web',
    isDesktopApp,
    isWideScreen,
  };
}

/**
 * Single source of truth for the active presentation form:
 * - 'mobile': Phone viewport (< 768px, Mobile App or mobile browser)
 * - 'web': PC/Tablet browser (>= 768px)
 * - 'desktop': Installed Electron Desktop App
 */
export function usePlatform(): PlatformInfo {
  const [info, setInfo] = useState<PlatformInfo>({
    platform: 'web',
    isMobile: false,
    isWeb: true,
    isDesktopApp: false,
    isWideScreen: false, // Safe SSR default: avoid mounting heavy desktop canvases during hydration
  });

  useEffect(() => {
    const sync = () => setInfo(detectPlatform());
    sync();

    const mq = window.matchMedia('(min-width: 768px)');
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return info;
}
