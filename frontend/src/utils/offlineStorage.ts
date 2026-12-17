export interface OfflineTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover_path?: string;
  file_path: string;
  created_at: string;
  downloadedAt: number;
}

const CACHE_NAME = 'miamusica-offline-v2';
const METADATA_KEY = 'miamusica_offline_tracks_meta';

export function getOfflineMetadataList(): OfflineTrack[] {
  if (typeof window === 'undefined') return [];
  try {
    const data = localStorage.getItem(METADATA_KEY);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    console.error('Error reading offline metadata', e);
    return [];
  }
}

function saveOfflineMetadataList(tracks: OfflineTrack[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(METADATA_KEY, JSON.stringify(tracks));
  } catch (e) {
    console.error('Error saving offline metadata', e);
  }
}

export async function saveTrackOffline(
  track: any,
  options?: { quality?: 'original' | 'mobile' }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;

  try {
    const cache = await caches.open(CACHE_NAME);
    const cacheKeyUrl = `/api/stream/${track.id}`;
    const fetchUrl =
      options?.quality === 'mobile' ? `${cacheKeyUrl}?quality=mobile` : cacheKeyUrl;

    // Fetch audio stream with credentials (cookies)
    const audioRes = await fetch(fetchUrl, {
      credentials: 'include'
    });

    if (!audioRes.ok) {
      console.error(`Failed to fetch audio stream for track ${track.id}: ${audioRes.status}`);
      return false;
    }

    // Convert audio stream to blob to construct a clean 200 OK Response object for Cache Storage
    const audioBlob = await audioRes.blob();
    const mimeType = audioRes.headers.get('Content-Type') || 'audio/mpeg';

    const cleanAudioResponse = new Response(audioBlob, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(audioBlob.size),
      },
    });

    await cache.put(cacheKeyUrl, cleanAudioResponse);

    // Fetch cover image if exists
    if (track.cover_path) {
      const coverUrl = track.cover_path.startsWith('/api') || track.cover_path.startsWith('/covers')
        ? track.cover_path
        : `/covers/${track.cover_path}`;
      try {
        const coverRes = await fetch(coverUrl);
        if (coverRes.ok) {
          const coverBlob = await coverRes.blob();
          const cleanCoverResponse = new Response(coverBlob, {
            status: 200,
            statusText: 'OK',
            headers: {
              'Content-Type': coverRes.headers.get('Content-Type') || 'image/jpeg',
              'Content-Length': String(coverBlob.size),
            },
          });
          await cache.put(coverUrl, cleanCoverResponse);
        }
      } catch (e) {
        console.warn('Could not cache cover image', e);
      }
    }

    // Save metadata
    const current = getOfflineMetadataList();
    const existingIdx = current.findIndex((t) => t.id === track.id);
    const offlineItem: OfflineTrack = {
      id: track.id,
      title: track.title,
      artist: track.artist || 'Unbekannt',
      album: track.album || 'Unbekannt',
      duration: track.duration || 0,
      cover_path: track.cover_path,
      file_path: track.file_path,
      created_at: track.created_at || new Date().toISOString(),
      downloadedAt: Date.now()
    };

    if (existingIdx >= 0) {
      current[existingIdx] = offlineItem;
    } else {
      current.push(offlineItem);
    }
    saveOfflineMetadataList(current);

    return true;
  } catch (e) {
    console.error('Failed to save track offline:', e);
    return false;
  }
}

export async function removeTrackOffline(trackId: number): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;

  try {
    const cache = await caches.open(CACHE_NAME);
    const audioUrl = `/api/stream/${trackId}`;
    await cache.delete(audioUrl);

    const current = getOfflineMetadataList();
    const filtered = current.filter((t) => t.id !== trackId);
    saveOfflineMetadataList(filtered);
    return true;
  } catch (e) {
    console.error('Error deleting track from cache', e);
    return false;
  }
}

export function isTrackDownloadedOffline(trackId: number): boolean {
  const current = getOfflineMetadataList();
  return current.some((t) => t.id === trackId);
}

export async function getOfflineAudioSource(trackId: number): Promise<string | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;

  try {
    const cache = await caches.open(CACHE_NAME);
    const audioUrl = `/api/stream/${trackId}`;
    const response = await cache.match(audioUrl);

    if (response) {
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    }
  } catch (e) {
    console.error('Error getting offline audio blob', e);
  }
  return null;
}

export async function getOfflineStorageStats(): Promise<{ count: number; totalMB: number }> {
  const meta = getOfflineMetadataList();
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { count: meta.length, totalMB: 0 };
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    let totalBytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (res) {
        const len = Number(res.headers.get('Content-Length') || 0);
        if (len > 0) {
          totalBytes += len;
        } else {
          const blob = await res.blob();
          totalBytes += blob.size;
        }
      }
    }
    return { count: meta.length, totalMB: Math.round((totalBytes / (1024 * 1024)) * 10) / 10 };
  } catch {
    return { count: meta.length, totalMB: 0 };
  }
}

export async function clearAllOfflineTracks(): Promise<boolean> {
  if (typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    await caches.delete(CACHE_NAME);
    saveOfflineMetadataList([]);
    return true;
  } catch {
    return false;
  }
}
