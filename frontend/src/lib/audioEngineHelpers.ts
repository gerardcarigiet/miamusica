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

/**
 * Adaptive Radio Crossfade:
 * Extends crossfade smoothly when consecutive tracks share BPM & energy,
 * and tightens it on strong tempo/energy contrasts to avoid clashing transitions.
 */
export function computeAdaptiveCrossfadeSec(
  baseDuration: number,
  currentTrack: Track | null | undefined,
  nextTrack: Track | null | undefined
): number {
  if (!Number.isFinite(baseDuration) || baseDuration <= 0) return 0;
  if (!currentTrack || !nextTrack) return baseDuration;

  let factor = 1.0;
  const energyDiff =
    typeof currentTrack.energy === 'number' && typeof nextTrack.energy === 'number'
      ? Math.abs(currentTrack.energy - nextTrack.energy)
      : null;

  if (
    typeof currentTrack.bpm === 'number' &&
    typeof nextTrack.bpm === 'number' &&
    currentTrack.bpm > 0 &&
    nextTrack.bpm > 0
  ) {
    const bpmDiff = Math.min(
      Math.abs(currentTrack.bpm - nextTrack.bpm),
      Math.abs(currentTrack.bpm - nextTrack.bpm * 2),
      Math.abs(currentTrack.bpm * 2 - nextTrack.bpm)
    );
    if (bpmDiff <= 8 && (energyDiff === null || energyDiff < 0.35)) {
      factor += 0.25;
    } else if (bpmDiff >= 26) {
      factor -= 0.30;
    }
  }

  if (energyDiff !== null) {
    if (energyDiff <= 0.18) {
      factor += 0.15;
    } else if (energyDiff >= 0.38) {
      factor -= 0.30;
    }
  }

  const adapted = baseDuration * Math.max(0.55, Math.min(1.4, factor));
  return Math.max(1.2, Math.min(10, Math.round(adapted * 10) / 10));
}

/**
 * Broadcast LUFS Loudness Leveling:
 * Returns a gentle linear gain factor in [0.55, 1.0] to tame overly loud masters
 * (e.g. -6 LUFS) relative to a -14 LUFS broadcast target without clipping.
 */
export function computeLufsGainFactor(
  track: Track | null | undefined,
  enabled: boolean,
  targetLufs: number = -14
): number {
  if (!enabled || !track) return 1.0;
  const lufs = typeof track.loudness_lufs === 'number' && Number.isFinite(track.loudness_lufs)
    ? track.loudness_lufs
    : null;
  if (lufs === null || lufs >= 0 || lufs < -40) return 1.0;
  const deltaDb = targetLufs - lufs;
  // Only attenuate loud tracks (> targetLufs) on HTML5 volume (0..1); never boost above 1.0
  if (deltaDb >= 0) return 1.0;
  const linear = Math.pow(10, deltaDb / 20);
  return Math.max(0.55, Math.min(1.0, linear));
}

/**
 * Lightweight 1:1 Personal Radio DJ note registry keyed by track ID
 * so DJ Voice announcements can reference personal listening context.
 */
const personalDjNotes = new Map<number, string>();

export function setPersonalDjNotes(entries: Array<{ trackId: number; note?: string | null }>): void {
  for (const entry of entries) {
    if (entry.note && entry.note.trim()) {
      personalDjNotes.set(entry.trackId, entry.note.trim());
    }
  }
  if (personalDjNotes.size > 120) {
    const keys = Array.from(personalDjNotes.keys()).slice(0, personalDjNotes.size - 120);
    for (const k of keys) personalDjNotes.delete(k);
  }
}

export function getPersonalDjNote(trackId: number | null | undefined): string | null {
  if (!trackId) return null;
  return personalDjNotes.get(trackId) ?? null;
}
