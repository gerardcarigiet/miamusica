import { Track } from '@/types';

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua);
}

/**
 * Returns true when `b` is the immediate next track on the same album & disc as `a`.
 * Used for album-aware gapless playback (avoiding artificial crossfade between consecutive album tracks).
 */
export function isConsecutiveAlbumPair(a: Track | null | undefined, b: Track | null | undefined): boolean {
  if (!a || !b || a.id === b.id) return false;
  const albA = (a.album || '').trim().toLowerCase();
  const albB = (b.album || '').trim().toLowerCase();
  if (!albA || albA !== albB || albA === 'unknown album' || albA === 'singles' || albA === 'web radio') {
    return false;
  }
  const discA = a.disc_number ?? 1;
  const discB = b.disc_number ?? 1;
  if (discA !== discB) return false;
  return typeof a.track_number === 'number' && typeof b.track_number === 'number' && b.track_number === a.track_number + 1;
}

/**
 * Normalizes a track's cover path to a full MediaSession artwork URL.
 */
export function resolveMediaSessionArtworkUrl(coverPath?: string | null, origin?: string): string {
  if (!coverPath) return '/icon-512.png';
  const normalized =
    coverPath.startsWith('/api/covers/') || coverPath.startsWith('http') || coverPath.startsWith('/')
      ? coverPath
      : `/api/covers/${coverPath}`;
  const resolvedOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (resolvedOrigin && normalized.startsWith('/')) {
    return `${resolvedOrigin}${normalized}`;
  }
  return normalized;
}
