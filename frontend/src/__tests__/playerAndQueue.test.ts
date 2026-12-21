import { describe, expect, it } from 'vitest';
import {
  VIRTUAL_RADIO_ID_START,
  getCustomRadioStationId,
  isVirtualRadioTrack,
  resolveUpcomingIndex,
} from '@/store/usePlayerStore';
import { buildLibraryQueue, smartShuffleTracks } from '@/lib/libraryQueue';
import type { Track } from '@/types';

const track = (id: number, artist: string, overrides: Partial<Track> = {}): Track => ({
  id,
  title: `Track ${id}`,
  artist,
  album: `Album ${artist}`,
  duration: 200,
  file_path: `${id}.mp3`,
  file_format: 'mp3',
  created_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('Player queue & upcoming index resolution', () => {
  const queue = [track(1, 'A'), track(2, 'B'), track(3, 'C')];

  it('advances sequentially when shuffle is off', () => {
    expect(resolveUpcomingIndex(queue, 0, false, 'off', null, queue[0], 0)).toBe(1);
    expect(resolveUpcomingIndex(queue, 2, false, 'off', null, queue[2], 0)).toBe(-1);
  });

  it('wraps around on repeat=all and stays on current on repeat=one', () => {
    expect(resolveUpcomingIndex(queue, 2, false, 'all', null, queue[2], 0)).toBe(0);
    expect(resolveUpcomingIndex(queue, 1, false, 'one', null, queue[1], 0)).toBe(1);
  });

  it('prioritizes manual play-next tracks even when shuffle is enabled', () => {
    expect(resolveUpcomingIndex(queue, 0, true, 'off', 2, queue[0], 1)).toBe(1);
  });

  it('returns -1 for virtual radio tracks and parses custom radio station IDs', () => {
    const customRadio = track(VIRTUAL_RADIO_ID_START + 42, 'Live FM', { album: 'Web Radio' });
    expect(isVirtualRadioTrack(customRadio)).toBe(true);
    expect(getCustomRadioStationId(customRadio)).toBe(42);
    expect(resolveUpcomingIndex(queue, 0, false, 'all', null, customRadio, 0)).toBe(-1);
  });
});

describe('Library queue builder & smart shuffle', () => {
  const library = [
    track(1, 'Queen'),
    track(2, 'Queen'),
    track(3, 'Daft Punk'),
    track(4, 'Daft Punk'),
    track(5, 'Coldplay'),
    track(6, 'Adele'),
  ];

  it('preserves all unique tracks in smartShuffleTracks', () => {
    const shuffled = smartShuffleTracks(library, 'Queen');
    expect(shuffled).toHaveLength(library.length);
    expect(new Set(shuffled.map((t) => t.id))).toEqual(new Set(library.map((t) => t.id)));
  });

  it('builds a list-mode queue containing the visible tracks', () => {
    const result = buildLibraryQueue({
      mode: 'list',
      clickedTrack: library[2],
      visibleTracks: library,
      allLibraryTracks: library,
      favoritesSet: new Set([1, 5]),
      dislikedSet: new Set(),
    });
    expect(result.some((t) => t.id === library[2].id)).toBe(true);
    expect(result).toHaveLength(library.length);
  });

  it('excludes disliked tracks in favorites_random mode unless explicitly clicked', () => {
    const result = buildLibraryQueue({
      mode: 'favorites_random',
      clickedTrack: library[0],
      visibleTracks: library,
      allLibraryTracks: library,
      favoritesSet: new Set([1, 3, 5]),
      dislikedSet: new Set([6]),
    });
    expect(result[0].id).toBe(1);
    expect(result.some((t) => t.id === 6)).toBe(false);
  });
});
