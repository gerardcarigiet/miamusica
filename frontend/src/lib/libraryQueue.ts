import { Track } from '@/types';

export type LibraryPlayMode = 'favorites_random' | 'all_random' | 'similar' | 'list';

export const LIBRARY_PLAY_MODE_OPTIONS: ReadonlyArray<{
  value: LibraryPlayMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: 'favorites_random',
    label: '❤️ Favoriten · Zufällig',
    shortLabel: 'Favoriten · Zufällig',
    description:
      'Startet deinen Song und mixt danach ca. 70 % Favoriten mit 30 % passenden Entdeckungen (zufällig, ohne jüngste Wiederholungen).',
  },
  {
    value: 'all_random',
    label: '🎲 Mediathek · Zufällig',
    shortLabel: 'Mediathek · Zufällig',
    description: 'Startet deinen Song und mischt anschliessend die Mediathek zufällig (mit Cooldown für kürzlich Gehörtes).',
  },
  {
    value: 'similar',
    label: '✨ Ähnliche Titel',
    shortLabel: 'Ähnliche Titel',
    description: 'Startet deinen Song und reiht stilistisch ähnliche Titel (Genre, Stimmung, BPM) an.',
  },
  {
    value: 'list',
    label: '📋 Aktuelle Liste',
    shortLabel: 'Aktuelle Liste',
    description: 'Spielt die aktuell sichtbare Reihenfolge der Liste ab.',
  },
];

const MAX_AUTO_QUEUE_SIZE = 120;
const DEFAULT_RECENCY_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours

function normalizeKey(value: string | null | undefined): string {
  return (value || '').trim().toLowerCase();
}

function parseTimestampMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Splits tracks into "fresh" (not played within cooldown window) and "recentlyPlayed"
 * (played within cooldown window, ordered oldest-first so the most recently played track is last).
 */
function partitionByRecency(
  tracks: Track[],
  userLastPlayedAt?: Record<string, string>,
  cooldownMs: number = DEFAULT_RECENCY_COOLDOWN_MS,
  nowMs: number = Date.now()
): { fresh: Track[]; recentlyPlayed: Track[] } {
  if (!userLastPlayedAt || Object.keys(userLastPlayedAt).length === 0) {
    return { fresh: tracks, recentlyPlayed: [] };
  }
  const fresh: Track[] = [];
  const recent: Array<{ track: Track; ts: number }> = [];

  for (const t of tracks) {
    const ts = parseTimestampMs(userLastPlayedAt[String(t.id)]);
    if (ts !== null && nowMs - ts >= 0 && nowMs - ts < cooldownMs) {
      recent.push({ track: t, ts });
    } else {
      fresh.push(t);
    }
  }

  recent.sort((a, b) => a.ts - b.ts);
  return { fresh, recentlyPlayed: recent.map((r) => r.track) };
}

/**
 * Fisher-Yates shuffle followed by a lightweight artist-spacing pass
 * so the same artist rarely plays twice in a row (Spotify-style smart shuffle).
 */
export function smartShuffleTracks(tracks: Track[], seedArtist?: string | null): Track[] {
  const pool = [...tracks];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  if (pool.length <= 2) return pool;

  const result: Track[] = [];
  const remaining = [...pool];
  let prevArtist = normalizeKey(seedArtist);

  while (remaining.length > 0) {
    let pickIdx = 0;
    if (prevArtist) {
      const diffIdx = remaining.findIndex((t) => normalizeKey(t.artist) !== prevArtist);
      if (diffIdx !== -1) {
        pickIdx = diffIdx;
      }
    }
    const [picked] = remaining.splice(pickIdx, 1);
    result.push(picked);
    prevArtist = normalizeKey(picked.artist);
  }

  return result;
}

/**
 * Smart-shuffles fresh tracks first, then appends recently played tracks (oldest-first)
 * so tracks heard in the last few hours don't keep repeating at the top of every session.
 */
function shuffleWithRecencyCooldown(
  tracks: Track[],
  seedArtist: string | null | undefined,
  userLastPlayedAt?: Record<string, string>,
  cooldownMs: number = DEFAULT_RECENCY_COOLDOWN_MS,
  nowMs: number = Date.now()
): Track[] {
  const { fresh, recentlyPlayed } = partitionByRecency(tracks, userLastPlayedAt, cooldownMs, nowMs);
  const shuffledFresh = smartShuffleTracks(fresh, seedArtist);
  return [...shuffledFresh, ...recentlyPlayed];
}

/**
 * Interleaves favorites and discovery tracks at roughly a 70/30 ratio (pattern: 2, 3, 2 -> 7 favs / 3 discovery per 10),
 * choosing candidates that avoid repeating the previous artist whenever possible.
 */
function interleaveFavoritesAndDiscovery(
  favoritesPool: Track[],
  discoveryPool: Track[],
  seedArtist?: string | null
): Track[] {
  if (favoritesPool.length === 0) return discoveryPool;
  if (discoveryPool.length === 0) return favoritesPool;

  const favs = [...favoritesPool];
  const disc = [...discoveryPool];
  const mixed: Track[] = [];
  // Pattern of favorite run lengths before 1 discovery track: 2, 3, 2 (= 7 favs + 3 discovery = 70% / 30%)
  const favRunPattern = [2, 3, 2];
  let patternStep = 0;
  let prevArtist = normalizeKey(seedArtist);

  const takeNextAvoidingArtist = (source: Track[]): Track | null => {
    if (source.length === 0) return null;
    if (prevArtist) {
      const idx = source.findIndex((t) => normalizeKey(t.artist) !== prevArtist);
      if (idx !== -1) {
        const [picked] = source.splice(idx, 1);
        return picked;
      }
    }
    return source.shift() || null;
  };

  while (favs.length > 0 || disc.length > 0) {
    const favTarget = favRunPattern[patternStep % favRunPattern.length];
    patternStep += 1;

    for (let i = 0; i < favTarget && favs.length > 0; i += 1) {
      const picked = takeNextAvoidingArtist(favs);
      if (picked) {
        mixed.push(picked);
        prevArtist = normalizeKey(picked.artist);
      }
    }

    if (disc.length > 0) {
      const picked = takeNextAvoidingArtist(disc);
      if (picked) {
        mixed.push(picked);
        prevArtist = normalizeKey(picked.artist);
      }
    }
  }

  return mixed;
}

function scoreSimilarity(
  seed: Track,
  cand: Track,
  favoritesSet: Set<number>,
  userLastPlayedAt?: Record<string, string>,
  cooldownMs: number = DEFAULT_RECENCY_COOLDOWN_MS,
  nowMs: number = Date.now()
): number {
  let score = Math.random() * 1.4;
  const seedGenre = normalizeKey(seed.genre);
  const candGenre = normalizeKey(cand.genre);
  if (seedGenre && seedGenre !== 'unbekannt' && seedGenre !== 'unknown') {
    if (candGenre === seedGenre) score += 4.5;
    else if (candGenre && (seedGenre.includes(candGenre) || candGenre.includes(seedGenre))) score += 2.5;
  }

  const seedMood = normalizeKey(seed.mood_label);
  const candMood = normalizeKey(cand.mood_label);
  if (seedMood && candMood && seedMood === candMood) {
    score += 3.0;
  }

  const seedArtist = normalizeKey(seed.artist);
  const candArtist = normalizeKey(cand.artist);
  if (seedArtist && candArtist && seedArtist === candArtist) {
    score += 1.5;
  }

  if (seed.bpm && cand.bpm && seed.bpm > 0 && cand.bpm > 0) {
    const diff = Math.abs(seed.bpm - cand.bpm);
    if (diff <= 10) score += 2.0;
    else if (diff <= 22) score += 1.0;
  }

  if (seed.release_year && cand.release_year) {
    const yearDiff = Math.abs(seed.release_year - cand.release_year);
    if (yearDiff <= 5) score += 1.2;
    else if (yearDiff <= 12) score += 0.6;
  }

  if (favoritesSet.has(cand.id)) {
    score += 1.2;
  }

  // Recency cooldown penalty so tracks heard recently sink lower
  const ts = parseTimestampMs(userLastPlayedAt?.[String(cand.id)]);
  if (ts !== null && nowMs - ts >= 0 && nowMs - ts < cooldownMs) {
    score -= 4.0;
  }

  return score;
}

export interface BuildLibraryQueueOptions {
  clickedTrack: Track;
  mode: LibraryPlayMode;
  visibleTracks: Track[];
  allLibraryTracks: Track[];
  favoritesSet: Set<number>;
  dislikedSet: Set<number>;
  userLastPlayedAt?: Record<string, string>;
  offlineOnly?: boolean;
  offlineIdsSet?: Set<number>;
  maxSize?: number;
}

/**
 * Builds a continuation queue starting from `clickedTrack` so starting a song
 * in the Mediathek never dead-ends after a single track (even after search or filtering).
 */
export function buildLibraryQueue({
  clickedTrack,
  mode,
  visibleTracks,
  allLibraryTracks,
  favoritesSet,
  dislikedSet,
  userLastPlayedAt,
  offlineOnly = false,
  offlineIdsSet,
  maxSize = MAX_AUTO_QUEUE_SIZE,
}: BuildLibraryQueueOptions): Track[] {
  const fullPool = allLibraryTracks.length > 0 ? allLibraryTracks : visibleTracks;
  const nowMs = Date.now();

  const isEligibleCandidate = (t: Track) => {
    if (t.id === clickedTrack.id) return false;
    if (t.exclude_from_shuffle) return false;
    if (dislikedSet.has(t.id)) return false;
    if (offlineOnly && offlineIdsSet && !offlineIdsSet.has(t.id)) return false;
    return true;
  };

  // Mode: 'list' -> play visible list in current order; if only 1 track (e.g. from search),
  // append 70/30 favorites/discovery mix so playback still continues smoothly.
  if (mode === 'list') {
    if (visibleTracks.length > 1) {
      return visibleTracks;
    }
    const candidates = fullPool.filter(isEligibleCandidate);
    const favs = shuffleWithRecencyCooldown(
      candidates.filter((t) => favoritesSet.has(t.id)),
      clickedTrack.artist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );
    const rest = shuffleWithRecencyCooldown(
      candidates.filter((t) => !favoritesSet.has(t.id)),
      clickedTrack.artist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );
    const tail = interleaveFavoritesAndDiscovery(favs, rest, clickedTrack.artist).slice(0, maxSize - 1);
    return [clickedTrack, ...tail];
  }

  // Mode: 'favorites_random' (Default / Vorauswahl)
  // Starts with clicked track, then blends ~70% Favorites with ~30% Discovery tracks
  // (using recency cooldown & artist-spacing).
  if (mode === 'favorites_random') {
    const candidates = fullPool.filter(isEligibleCandidate);
    const favoriteCandidates = candidates.filter((t) => favoritesSet.has(t.id));
    const otherCandidates = candidates.filter((t) => !favoritesSet.has(t.id));

    const shuffledFavorites = shuffleWithRecencyCooldown(
      favoriteCandidates,
      clickedTrack.artist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );
    const shuffledDiscovery = shuffleWithRecencyCooldown(
      otherCandidates,
      clickedTrack.artist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );

    const mixed = interleaveFavoritesAndDiscovery(
      shuffledFavorites,
      shuffledDiscovery,
      clickedTrack.artist
    );

    return [clickedTrack, ...mixed].slice(0, maxSize);
  }

  // Mode: 'all_random'
  // If user actively filtered down to a multi-track subset (e.g. Genre=Rock), shuffle that subset first,
  // then seamlessly continue with the rest of the library (both with recency cooldown).
  if (mode === 'all_random') {
    const visibleCandidates = visibleTracks.length > 1 ? visibleTracks.filter(isEligibleCandidate) : [];
    const visibleIds = new Set(visibleCandidates.map((t) => t.id));
    const remainingCandidates = fullPool.filter((t) => isEligibleCandidate(t) && !visibleIds.has(t.id));

    const firstWave = shuffleWithRecencyCooldown(
      visibleCandidates,
      clickedTrack.artist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );
    const lastArtist = firstWave.length > 0 ? firstWave[firstWave.length - 1].artist : clickedTrack.artist;
    const secondWave = shuffleWithRecencyCooldown(
      remainingCandidates,
      lastArtist,
      userLastPlayedAt,
      DEFAULT_RECENCY_COOLDOWN_MS,
      nowMs
    );

    return [clickedTrack, ...firstWave, ...secondWave].slice(0, maxSize);
  }

  // Mode: 'similar'
  const candidates = fullPool.filter(isEligibleCandidate);
  const scored = candidates
    .map((t) => ({
      track: t,
      score: scoreSimilarity(clickedTrack, t, favoritesSet, userLastPlayedAt, DEFAULT_RECENCY_COOLDOWN_MS, nowMs),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSize - 1)
    .map((entry) => entry.track);

  return [clickedTrack, ...scored];
}
