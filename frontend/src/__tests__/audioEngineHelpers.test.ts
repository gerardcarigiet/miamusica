import { describe, expect, it } from 'vitest';
import {
  isConsecutiveAlbumPair,
  resolveMediaSessionArtworkUrl,
  computeAdaptiveCrossfadeSec,
  computeLufsGainFactor,
} from '@/lib/audioEngineHelpers';
import type { Track } from '@/types';

const makeTrack = (overrides: Partial<Track>): Track => ({
  id: 1,
  title: 'Song',
  artist: 'Artist',
  album: 'Dark Side of the Moon',
  duration: 210,
  file_path: 'song.flac',
  file_format: 'flac',
  created_at: '2026-01-01T00:00:00Z',
  track_number: 1,
  disc_number: 1,
  ...overrides,
});

describe('isConsecutiveAlbumPair (album-aware gapless)', () => {
  it('detects consecutive tracks on the same album and disc', () => {
    const a = makeTrack({ id: 10, track_number: 1, disc_number: 1 });
    const b = makeTrack({ id: 11, track_number: 2, disc_number: 1 });
    expect(isConsecutiveAlbumPair(a, b)).toBe(true);
  });

  it('rejects non-consecutive tracks or different discs', () => {
    const a = makeTrack({ id: 10, track_number: 1, disc_number: 1 });
    const skipped = makeTrack({ id: 12, track_number: 3, disc_number: 1 });
    const nextDisc = makeTrack({ id: 13, track_number: 2, disc_number: 2 });
    expect(isConsecutiveAlbumPair(a, skipped)).toBe(false);
    expect(isConsecutiveAlbumPair(a, nextDisc)).toBe(false);
  });

  it('rejects generic albums like Unknown Album, Singles, or Web Radio', () => {
    const a = makeTrack({ id: 1, album: 'Singles', track_number: 1 });
    const b = makeTrack({ id: 2, album: 'Singles', track_number: 2 });
    const r1 = makeTrack({ id: 3, album: 'Web Radio', track_number: 1 });
    const r2 = makeTrack({ id: 4, album: 'Web Radio', track_number: 2 });
    expect(isConsecutiveAlbumPair(a, b)).toBe(false);
    expect(isConsecutiveAlbumPair(r1, r2)).toBe(false);
  });

  it('rejects identical track IDs or nullish inputs', () => {
    const a = makeTrack({ id: 1, track_number: 1 });
    expect(isConsecutiveAlbumPair(a, a)).toBe(false);
    expect(isConsecutiveAlbumPair(null, a)).toBe(false);
    expect(isConsecutiveAlbumPair(a, undefined)).toBe(false);
  });
});

describe('resolveMediaSessionArtworkUrl', () => {
  it('returns fallback icon when coverPath is empty', () => {
    expect(resolveMediaSessionArtworkUrl(null)).toBe('/icon-512.png');
    expect(resolveMediaSessionArtworkUrl('')).toBe('/icon-512.png');
  });

  it('prefixes bare filenames with /api/covers/ and resolves origin', () => {
    expect(resolveMediaSessionArtworkUrl('abc.jpg', 'https://app.miamusica.ch')).toBe(
      'https://app.miamusica.ch/api/covers/abc.jpg'
    );
  });

  it('preserves absolute https URLs unchanged', () => {
    expect(resolveMediaSessionArtworkUrl('https://cdn.example.com/cover.png', 'https://app.miamusica.ch')).toBe(
      'https://cdn.example.com/cover.png'
    );
  });
});

describe('computeAdaptiveCrossfadeSec', () => {
  it('extends crossfade smoothly when BPM and energy match closely', () => {
    const a = makeTrack({ id: 1, bpm: 120, energy: 0.72 });
    const b = makeTrack({ id: 2, bpm: 124, energy: 0.75 });
    expect(computeAdaptiveCrossfadeSec(4, a, b)).toBeGreaterThan(4);
  });

  it('tightens crossfade on strong BPM and energy contrasts', () => {
    const a = makeTrack({ id: 1, bpm: 72, energy: 0.25 });
    const b = makeTrack({ id: 2, bpm: 138, energy: 0.85 });
    expect(computeAdaptiveCrossfadeSec(4, a, b)).toBeLessThan(3);
  });
});

describe('computeLufsGainFactor', () => {
  it('attenuates brickwall-loud tracks relative to -14 LUFS target', () => {
    const loud = makeTrack({ id: 1, loudness_lufs: -8 });
    const gain = computeLufsGainFactor(loud, true, -14);
    expect(gain).toBeGreaterThanOrEqual(0.55);
    expect(gain).toBeLessThan(0.7);
  });

  it('returns 1.0 when disabled or track is already at/below target LUFS', () => {
    const soft = makeTrack({ id: 2, loudness_lufs: -16 });
    expect(computeLufsGainFactor(soft, true, -14)).toBe(1.0);
    expect(computeLufsGainFactor(makeTrack({ id: 3, loudness_lufs: -7 }), false, -14)).toBe(1.0);
  });
});
