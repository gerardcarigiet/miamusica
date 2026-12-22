'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { Track, User } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import {
  buildLibraryQueue,
  LIBRARY_PLAY_MODE_OPTIONS,
  type LibraryPlayMode,
} from '@/lib/libraryQueue';
import { useAuthStore } from '@/store/useAuthStore';
import { useNavStore } from '@/store/useNavStore';
import { useImportQueueStore } from '@/store/useImportQueueStore';
import { isNativeIosApp } from '@/lib/platform';
import {
  Search,
  X,
  Play,
  Pause,
  Plus,
  Trash2,
  Music,
  Clock,
  Heart,
  Radio,
  Disc,
  User as UserIcon,
  ListMusic,
  PlusCircle,
  Sparkles,
  Link as LinkIcon,
  Download,
  CheckCircle2,
  Loader2,
  ListPlus,
  Eye,
  EyeOff,
  BookOpen,
  Pencil,
  Bookmark,
  RefreshCw,
  Tag,
  Tv,
  Bot,
  SlidersHorizontal,
  ArrowUpDown,
  Flame,
  ChevronDown,
  Wrench,
  MoreVertical,
  ThumbsUp,
  ThumbsDown,
  Shuffle,
} from 'lucide-react';

import {
  saveTrackOffline,
  removeTrackOffline,
  isTrackDownloadedOffline,
  getOfflineMetadataList,
  OfflineTrack,
} from '@/utils/offlineStorage';
import DashboardModals from '@/components/DashboardModals';
import type { FamilyHubTab } from '@/components/FamilyHubModal';
import EmptyLibraryOnboarding from '@/components/EmptyLibraryOnboarding';
import SwipeableTrackRow from '@/components/SwipeableTrackRow';
import { askConfirm, showToast } from '@/lib/appFeedback';
import { installFreemiumInterceptor, openBillingModal } from '@/lib/freemiumEvents';
import FamilyTipsCard from '@/components/views/FamilyTipsCard';
import DiscoverStage, { type DiscoverFeedItem } from '@/components/views/DiscoverStage';
import AlbumsView, { AlbumBulkEditPayload } from '@/components/views/AlbumsView';
import ArtistsView from '@/components/views/ArtistsView';
import QuickStartCard from '@/components/views/QuickStartCard';
import RadioDiscoverSection from '@/components/views/RadioDiscoverSection';
import CustomLiveRadioSection from '@/components/views/CustomLiveRadioSection';
import RecommendationsSection, { RecommendationItem } from '@/components/views/RecommendationsSection';
import PlaylistsView from '@/components/views/PlaylistsView';

interface Playlist {
  id: number;
  name: string;
  user_id: number;
  track_count: number;
  is_shared?: boolean;
  owner_username?: string;
}

interface RadioStation {
  id: number;
  name: string;
  stream_url: string;
  genre: string;
  logo_url?: string;
}

interface RadioBookmark {
  id: number;
  user_id: number;
  title: string;
  artist: string;
  station_name: string;
  created_at: string;
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<'tracks' | 'favorites' | 'albums' | 'artists' | 'playlists' | 'radio' | 'recommendations'>('tracks');
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrack[]>([]);
  const [offlineIds, setOfflineIds] = useState<number[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<number[]>([]);
  const [autoDownloadFavs, setAutoDownloadFavs] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('miamusica_auto_download_favs') === 'true';
    }
    return false;
  });
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tracksError, setTracksError] = useState<string | null>(null);
  const [allLibraryTracks, setAllLibraryTracks] = useState<Track[]>([]);
  const [favorites, setFavorites] = useState<number[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [radioStations, setRadioStations] = useState<RadioStation[]>([]);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [recMode, setRecMode] = useState<'library' | 'external'>('library');
  const [recLoading, setRecLoading] = useState(false);
  const [bookmarks, setBookmarks] = useState<RadioBookmark[]>([]);
  const [isIosNative, setIsIosNative] = useState(false);

  useEffect(() => {
    setIsIosNative(isNativeIosApp());
    installFreemiumInterceptor();

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const checkout = params.get('checkout');
      if (checkout === 'success' || checkout === 'cancel') {
        params.delete('checkout');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);

        if (checkout === 'success') {
          showToast('Vielen Dank! Dein MiaMusica-Upgrade wurde erfolgreich gestartet.', 'success');
          window.dispatchEvent(new CustomEvent('miamusica:plan-updated'));
          openBillingModal({ checkoutStatus: 'success' });
        } else {
          showToast('Checkout abgebrochen — deine Musik bleibt weiterhin kostenlos abspielbar.', 'info');
        }
      }
    }
  }, []);
  const {
    section,
    librarySubTab,
    setSection,
    setLibrarySubTab,
    hubModalTab,
    openHubModal,
    closeHubModal,
    showJukebox,
    setShowJukebox,
    showDriveMode,
    setShowDriveMode,
    showTvKiosk,
    setShowTvKiosk,
    setFlightMode,
    focusSearchTrigger,
  } = useNavStore();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [showToolsDropdown, setShowToolsDropdown] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showMobileExtras, setShowMobileExtras] = useState(false);

  useEffect(() => {
    if (focusSearchTrigger > 0) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  }, [focusSearchTrigger]);
  const [activeTrackMenuId, setActiveTrackMenuId] = useState<number | null>(null);
  const [batchOfflineStatus, setBatchOfflineStatus] = useState<string>('');
  const [newPlaylistShared, setNewPlaylistShared] = useState<boolean>(true);
  const [homeSmartPlaylists, setHomeSmartPlaylists] = useState<{
    id: string;
    name: string;
    description: string;
    emoji: string;
    tracks: Track[];
  }[]>([]);
  const [discoverFeed, setDiscoverFeed] = useState<DiscoverFeedItem[]>([]);

  // Keep activeTab in sync with the new Sidebar / Bottom-Bar navigation store
  useEffect(() => {
    if (section === 'discover') {
      setActiveTab('recommendations');
    } else if (section === 'radio') {
      setActiveTab('radio');
    } else {
      setActiveTab(librarySubTab);
    }
  }, [section, librarySubTab]);

  const [refreshingMixes, setRefreshingMixes] = useState(false);

  const fetchHomeSmartPlaylists = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshingMixes(true);
    try {
      const tzOffset = new Date().getTimezoneOffset();
      const params: Record<string, string | number> = { tz_offset_minutes: tzOffset };
      if (forceRefresh) params.refresh = String(Date.now());
      const res = await axios.get('/api/extras/smart-playlists', {
        params,
        withCredentials: true,
      });
      setHomeSmartPlaylists(res.data?.playlists || []);
      setDiscoverFeed(Array.isArray(res.data?.discover_feed) ? res.data.discover_feed : []);
    } catch {
      // ignore transient errors
    } finally {
      if (forceRefresh) setRefreshingMixes(false);
    }
  }, []);

  // Fetch Smart Mixes for the Discover Home screen
  useEffect(() => {
    fetchHomeSmartPlaylists(false);
  }, [fetchHomeSmartPlaylists]);

  const openFamilyHub = (tab: FamilyHubTab) => {
    openHubModal(tab);
  };

  const handleStartSimilarMix = async (track: Track) => {
    try {
      const res = await axios.get(`/api/extras/similar/${track.id}`, { withCredentials: true });
      const mixTracks: Track[] = res.data?.tracks || [];
      if (mixTracks.length > 0) {
        playTrack(mixTracks[0], mixTracks);
      }
    } catch (err) {
      console.error('Failed to start similar mix:', err);
    }
  };

  const handleAddToPartyQueue = async (track: Track) => {
    try {
      await axios.post('/api/extras/party-queue', { track_id: track.id }, { withCredentials: true });
    } catch (err) {
      console.error('Failed to add to party queue:', err);
    }
  };

  const handleBatchOfflineDownload = async (batchTracks: Track[], label: string) => {
    const missing = batchTracks.filter((t) => !offlineIds.includes(t.id));
    if (missing.length === 0) {
      setBatchOfflineStatus(`✓ „${label}“ ist bereits komplett offline gespeichert!`);
      setTimeout(() => setBatchOfflineStatus(''), 3000);
      return;
    }
    for (let i = 0; i < missing.length; i++) {
      setBatchOfflineStatus(`⬇️ Lade „${label}“ offline (${i + 1}/${missing.length})...`);
      try {
        await saveTrackOffline(missing[i]);
      } catch (e) {
        console.error('Batch offline error:', e);
      }
    }
    await refreshOfflineTracks();
    setBatchOfflineStatus(`✓ „${label}“ (${missing.length} Titel) komplett offline gespeichert!`);
    setTimeout(() => setBatchOfflineStatus(''), 4000);
  };

  const handleTogglePlaylistShare = async (playlistId: number) => {
    try {
      const res = await axios.patch(`/api/playlists/${playlistId}/share`, {}, { withCredentials: true });
      setPlaylists((prev) =>
        prev.map((p) => (p.id === playlistId ? { ...p, is_shared: res.data.is_shared } : p))
      );
    } catch (err) {
      console.error('Failed to toggle playlist share:', err);
    }
  };

  const handleRenamePlaylist = async (playlistId: number, newName: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await axios.patch(
        `/api/playlists/${playlistId}`,
        { name: newName },
        { withCredentials: true }
      );
      const updatedName = res.data?.name || newName.trim();
      setPlaylists((prev) =>
        prev.map((p) => (p.id === playlistId ? { ...p, name: updatedName } : p))
      );
      window.dispatchEvent(new CustomEvent('miamusica:playlists-updated'));
      return { ok: true };
    } catch (err: any) {
      const msg = err?.response?.data?.detail || 'Playlist konnte nicht umbenannt werden.';
      console.error('Failed to rename playlist:', err);
      return { ok: false, error: msg };
    }
  };

  const handlePlayPlaylist = async (playlistId: number) => {
    try {
      const res = await axios.get(`/api/playlists/${playlistId}/tracks`, { withCredentials: true });
      const plTracks: Track[] = res.data || [];
      if (plTracks.length > 0) {
        playTrack(plTracks[0], plTracks);
      }
    } catch (err) {
      console.error('Failed to play playlist:', err);
    }
  };

  const handleOfflinePlaylist = async (pl: Playlist) => {
    try {
      const res = await axios.get(`/api/playlists/${pl.id}/tracks`, { withCredentials: true });
      const plTracks: Track[] = res.data || [];
      await handleBatchOfflineDownload(plTracks, pl.name);
    } catch (err) {
      console.error('Failed to offline playlist:', err);
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [selectedTrackForPlaylist, setSelectedTrackForPlaylist] = useState<Track | null>(null);
  const [showAddToPlaylistModal, setShowAddToPlaylistModal] = useState(false);

  const [selectedIdentifyTrack, setSelectedIdentifyTrack] = useState<Track | null>(null);
  const [showIdentifyModal, setShowIdentifyModal] = useState(false);

  const [selectedArtistForStories, setSelectedArtistForStories] = useState<string | null>(null);
  const [selectedTitleForStories, setSelectedTitleForStories] = useState<string | null>(null);
  const [selectedAlbumForStories, setSelectedAlbumForStories] = useState<string | null>(null);
  const [showStoriesModal, setShowStoriesModal] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);

  const [selectedGenreFilter, setSelectedGenreFilter] = useState<string>('Alle');
  const [offlineOnlyFilter, setOfflineOnlyFilter] = useState<boolean>(false);
  const [selectedHomeMixId, setSelectedHomeMixId] = useState<string | null>(null);
  const [isDesktopApp, setIsDesktopApp] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && Boolean((window as any).miamusicaDesktop)) {
      setIsDesktopApp(true);
    }
    const onPlaylistsUpdated = () => {
      fetchPlaylists();
    };
    window.addEventListener('miamusica:playlists-updated', onPlaylistsUpdated);
    return () => window.removeEventListener('miamusica:playlists-updated', onPlaylistsUpdated);
  }, []);
  const [selectedDecade, setSelectedDecade] = useState<string>('Alle');
  const [selectedMoodFilter, setSelectedMoodFilter] = useState<string>('Alle');
  const [organizeTrack, setOrganizeTrack] = useState<Track | null>(null);
  const [familyTips, setFamilyTips] = useState<any[]>([]);
  // Album Bulk-Edit state
  const [editingAlbum, setEditingAlbum] = useState<AlbumBulkEditPayload | null>(null);
  const [selectedGenreTrack, setSelectedGenreTrack] = useState<Track | null>(null);
  const [showGenreModal, setShowGenreModal] = useState(false);
  const [autoTaggingGenres, setAutoTaggingGenres] = useState(false);

  // Artist portraits state
  const [artistPhotos, setArtistPhotos] = useState<Record<string, string>>({});
  const [fetchingArtistPhotos, setFetchingArtistPhotos] = useState(false);
  const [artistPhotoProgress, setArtistPhotoProgress] = useState('');
  const [fetchingAlbumCovers, setFetchingAlbumCovers] = useState(false);
  const [albumCoverProgress, setAlbumCoverProgress] = useState('');

  const [selectedVideoTrack, setSelectedVideoTrack] = useState<Track | null>(null);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [showDjModal, setShowDjModal] = useState(false);
  const [showExtrasModal, setShowExtrasModal] = useState(false);
  const [showRadioBookmarkModal, setShowRadioBookmarkModal] = useState(false);
  const [showIntroModal, setShowIntroModal] = useState(false);
  const [shareToast, setShareToast] = useState('');
  const [lastShareLink, setLastShareLink] = useState<{ url: string; label: string } | null>(null);
  const shareToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [quickStartDismissed, setQuickStartDismissed] = useState(false);

  // Strictly user-scoped Likes, Dislikes & Personalized Ranking state
  const [likedIds, setLikedIds] = useState<number[]>([]);
  const [myDislikedIds, setMyDislikedIds] = useState<number[]>([]);
  const [showDislikedHidden, setShowDislikedHidden] = useState<boolean>(false);
  const [rankingOrderIds, setRankingOrderIds] = useState<number[]>([]);
  const [rankingReasons, setRankingReasons] = useState<Record<string, string>>({});
  const [userPlayCounts, setUserPlayCounts] = useState<Record<string, number>>({});
  const [userLastPlayedAt, setUserLastPlayedAt] = useState<Record<string, string>>({});

  const handleShareLink = async (kind: 'track' | 'playlist', targetId: number, label: string) => {
    if (shareToastTimerRef.current) {
      clearTimeout(shareToastTimerRef.current);
      shareToastTimerRef.current = null;
    }
    try {
      const res = await axios.post(
        '/api/extras/share-links',
        { kind, target_id: targetId, days: 7 },
        { withCredentials: true }
      );
      const url = `${window.location.origin}/share?token=${res.data.token}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      setLastShareLink({ url, label });
      setShareToast(`🔗 7-Tage-Hörlink für „${label}“ kopiert! (Nur privat mit Familie & Freunden teilen)`);
      shareToastTimerRef.current = setTimeout(() => {
        setShareToast('');
        setLastShareLink(null);
        shareToastTimerRef.current = null;
      }, 7000);
    } catch {
      setLastShareLink(null);
      setShareToast('Hörlink konnte nicht erstellt werden.');
      shareToastTimerRef.current = setTimeout(() => {
        setShareToast('');
        shareToastTimerRef.current = null;
      }, 3000);
    }
  };

  useEffect(() => {
    return () => {
      if (shareToastTimerRef.current) {
        clearTimeout(shareToastTimerRef.current);
      }
    };
  }, []);

  const handleNativeShareLink = async () => {
    if (!lastShareLink) return;
    const text = `Hör mal rein — privater 7-Tage-Hörlink für „${lastShareLink.label}“:`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: lastShareLink.label, text, url: lastShareLink.url });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${text} ${lastShareLink.url}`)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };
  const router = useRouter();

  useEffect(() => {
    const onDrive = () => setShowDriveMode(true);
    const onKiosk = () => setShowTvKiosk(true);
    const onFav = () => {
      const tr = usePlayerStore.getState().currentTrack;
      if (tr) toggleFavoriteTrack(tr.id);
    };
    const onLike = () => {
      const tr = usePlayerStore.getState().currentTrack;
      if (tr) toggleLikeTrack(tr.id);
    };
    const onRatingsSynced = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      if (Array.isArray(detail.likedIds)) setLikedIds(detail.likedIds);
      if (Array.isArray(detail.favoriteIds)) setFavorites(detail.favoriteIds);
      if (detail.liked && detail.trackId) {
        setMyDislikedIds((prev) => prev.filter((id) => id !== detail.trackId));
      }
    };
    const onRankingUpdated = () => {
      fetchUserRanking();
    };
    window.addEventListener('miamusica:open-drive', onDrive);
    window.addEventListener('miamusica:open-tv-kiosk', onKiosk);
    window.addEventListener('miamusica:toggle-favorite', onFav);
    window.addEventListener('miamusica:toggle-like', onLike);
    window.addEventListener('miamusica:ratings-synced', onRatingsSynced);
    window.addEventListener('miamusica:ranking-updated', onRankingUpdated);
    return () => {
      window.removeEventListener('miamusica:open-drive', onDrive);
      window.removeEventListener('miamusica:open-tv-kiosk', onKiosk);
      window.removeEventListener('miamusica:toggle-favorite', onFav);
      window.removeEventListener('miamusica:toggle-like', onLike);
      window.removeEventListener('miamusica:ratings-synced', onRatingsSynced);
      window.removeEventListener('miamusica:ranking-updated', onRankingUpdated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem('miamusica_intro_seen_v1') !== '1') {
        setShowIntroModal(true);
      }
      if (localStorage.getItem('miamusica_quickstart_dismissed_v1') === '1') {
        setQuickStartDismissed(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const closeIntroModal = () => {
    setShowIntroModal(false);
    try {
      localStorage.setItem('miamusica_intro_seen_v1', '1');
    } catch {
      // ignore
    }
  };

  const dismissQuickStart = () => {
    setQuickStartDismissed(true);
    try {
      localStorage.setItem('miamusica_quickstart_dismissed_v1', '1');
    } catch {
      // ignore
    }
  };

  // Sorting & progressive rendering state (default: personalized user-scoped "Für dich")
  const [sortBy, setSortBy] = useState<'for_you' | 'random' | 'favorites_first' | 'last_played' | 'title' | 'artist' | 'album' | 'play_count' | 'created_at'>('for_you');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => (Math.floor(Math.random() * 2147483647) || 1));

  const reshuffleLibrary = useCallback(() => {
    setShuffleSeed((prev) => {
      const next = Math.floor(Math.random() * 2147483647) || 1;
      return next === prev ? prev + 1 : next;
    });
  }, []);

  const handleSortSelection = (value: string) => {
    const parts = value.split('_');
    const ord = parts.pop() as 'asc' | 'desc';
    const field = parts.join('_') as typeof sortBy;
    setSortBy(field);
    setSortOrder(ord);
    if (field === 'random') {
      reshuffleLibrary();
    }
  };
  const [visibleTrackCount, setVisibleTrackCount] = useState<number>(80);

  useEffect(() => {
    setVisibleTrackCount(80);
  }, [selectedGenreFilter, selectedDecade, selectedMoodFilter, sortBy, sortOrder, searchQuery]);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const libraryPlayMode = usePlayerStore((s) => s.libraryPlayMode);
  const setLibraryPlayMode = usePlayerStore((s) => s.setLibraryPlayMode);
  const { user } = useAuthStore();

  // Deep-link support (e.g. from Handy-Push notification: /?hub=kpis)
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const hub = params.get('hub');
    const validTabs: FamilyHubTab[] = ['smart', 'party', 'wrapped', 'trends', 'health', 'kpis'];
    if (hub && validTabs.includes(hub as FamilyHubTab)) {
      openHubModal(hub as FamilyHubTab);
      params.delete('hub');
      const cleanUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [user, openHubModal]);

  const loadArtistPhotos = async () => {
    try {
      const res = await axios.get('/api/artists/photos', { withCredentials: true });
      if (res.data?.photos) {
        setArtistPhotos(res.data.photos);
      }
    } catch {
      // ignore
    }
  };

  const loadFamilyTips = async () => {
    try {
      const res = await axios.get('/api/extras/family-tips', { withCredentials: true });
      setFamilyTips(Array.isArray(res.data) ? res.data : []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (user) {
      loadArtistPhotos();
      loadFamilyTips();
    }
  }, [user]);

  const handleFetchArtistPhotos = async () => {
    if (fetchingArtistPhotos) return;
    setFetchingArtistPhotos(true);
    setArtistPhotoProgress('Starte Foto-Suche...');
    try {
      await axios.post('/api/artists/fetch-photos', {}, { withCredentials: true });
      const poll = async () => {
        try {
          const st = await axios.get('/api/artists/fetch-photos/status', { withCredentials: true });
          const d = st.data || {};
          setArtistPhotoProgress(
            `Lade Fotos: ${d.processed || 0}/${d.total || 0} (${d.updated || 0} neu)${d.current_artist ? ` · ${d.current_artist}` : ''}`
          );
          await loadArtistPhotos();
          if (d.running) {
            setTimeout(poll, 1500);
          } else {
            setFetchingArtistPhotos(false);
            setArtistPhotoProgress(`Fertig: ${d.updated || 0} neue Fotos geladen!`);
            setTimeout(() => setArtistPhotoProgress(''), 5000);
          }
        } catch {
          setFetchingArtistPhotos(false);
        }
      };
      setTimeout(poll, 800);
    } catch {
      setFetchingArtistPhotos(false);
      setArtistPhotoProgress('');
    }
  };

  const handleFetchAlbumCovers = async () => {
    if (fetchingAlbumCovers) return;
    setFetchingAlbumCovers(true);
    setAlbumCoverProgress('Starte Album-Cover-Suche...');
    try {
      await axios.post('/api/extras/fetch-missing-covers', {}, { withCredentials: true });
      const poll = async () => {
        try {
          const st = await axios.get('/api/extras/fetch-missing-covers/status', { withCredentials: true });
          const d = st.data || {};
          setAlbumCoverProgress(d.message || `Lade Cover: ${d.processed || 0}/${d.total || 0}`);
          if (d.running) {
            setTimeout(poll, 2000);
          } else {
            setFetchingAlbumCovers(false);
            fetchTracks(searchQuery);
            setTimeout(() => setAlbumCoverProgress(''), 6000);
          }
        } catch {
          setFetchingAlbumCovers(false);
        }
      };
      setTimeout(poll, 1000);
    } catch {
      setFetchingAlbumCovers(false);
      setAlbumCoverProgress('');
    }
  };

  const [hiddenRadioIds, setHiddenRadioIds] = useState<number[]>([]);
  const [showHiddenRadios, setShowHiddenRadios] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && user) {
      try {
        const stored = localStorage.getItem(`miamusica_hidden_radios_${user.id}`);
        if (stored) {
          setHiddenRadioIds(JSON.parse(stored));
        }
      } catch (e) {
        console.error('Error loading hidden radios:', e);
      }
    }
  }, [user]);

  const toggleHideRadio = (radioId: number) => {
    if (!user) return;
    const isHidden = hiddenRadioIds.includes(radioId);
    const updated = isHidden
      ? hiddenRadioIds.filter((id) => id !== radioId)
      : [...hiddenRadioIds, radioId];
    setHiddenRadioIds(updated);
    try {
      localStorage.setItem(`miamusica_hidden_radios_${user.id}`, JSON.stringify(updated));
    } catch (e) {
      console.error('Error saving hidden radios:', e);
    }
  };

  const fetchTracks = async (query = '', signal?: AbortSignal) => {
    try {
      setLoading(true);
      setTracksError(null);
      const res = await axios.get(`/api/tracks${query ? `?q=${encodeURIComponent(query)}` : ''}`, {
        withCredentials: true,
        signal,
      });
      setTracks(res.data);
      if (!query.trim()) {
        setAllLibraryTracks(res.data);
      }
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        return;
      }
      console.error('Failed to fetch tracks:', err);
      setTracksError('Die Mediathek konnte gerade nicht geladen werden. Bitte prüfe deine Verbindung.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  };

  const [rescanning, setRescanning] = useState(false);

  const handleRescan = async () => {
    try {
      setRescanning(true);
      await axios.post('/api/tracks/rescan', {}, { withCredentials: true });
      await fetchTracks();
    } catch (err) {
      console.error('Failed to rescan tracks:', err);
    } finally {
      setRescanning(false);
    }
  };

  const handleAutoTagGenres = async () => {
    try {
      setAutoTaggingGenres(true);
      const res = await axios.post('/api/tracks/autotag-genres', {}, { withCredentials: true });
      showToast(`Genre-Erkennung abgeschlossen! ${res.data.updated_tracks} Titel wurden ergänzt.`, 'success');
      fetchTracks(searchQuery);
    } catch (err: any) {
      showToast(`Fehler bei der Genre-Erkennung: ${err.message}`, 'error');
    } finally {
      setAutoTaggingGenres(false);
    }
  };

  const fetchUserRanking = async () => {
    try {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await axios.get('/api/tracks/user-ranking', {
        params: { tz_offset_minutes: tzOffset },
        withCredentials: true,
      });
      if (res?.data) {
        setRankingOrderIds(Array.isArray(res.data.ordered_ids) ? res.data.ordered_ids : []);
        setRankingReasons(res.data.reasons && typeof res.data.reasons === 'object' ? res.data.reasons : {});
        setUserPlayCounts(res.data.user_play_counts || {});
        setUserLastPlayedAt(res.data.user_last_played_at || {});
        if (Array.isArray(res.data.liked_ids)) setLikedIds(res.data.liked_ids);
        if (Array.isArray(res.data.favorite_ids)) setFavorites(res.data.favorite_ids);
        if (Array.isArray(res.data.disliked_ids)) setMyDislikedIds(res.data.disliked_ids);
      }
    } catch {
      // ignore transient ranking errors
    }
  };

  const fetchFavorites = async () => {
    if (!user) return;
    try {
      const [favRes, disRes, rankRes] = await Promise.all([
        axios.get('/api/favorites/ids', { withCredentials: true }),
        axios.get('/api/extras/dislikes', { withCredentials: true }).catch(() => null),
        axios.get('/api/tracks/user-ranking', {
          params: { tz_offset_minutes: new Date().getTimezoneOffset() },
          withCredentials: true,
        }).catch(() => null),
      ]);
      setFavorites(favRes.data);
      if (disRes?.data) {
        setMyDislikedIds(disRes.data.my_disliked_ids || []);
      }
      if (rankRes?.data) {
        setRankingOrderIds(Array.isArray(rankRes.data.ordered_ids) ? rankRes.data.ordered_ids : []);
        setRankingReasons(rankRes.data.reasons && typeof rankRes.data.reasons === 'object' ? rankRes.data.reasons : {});
        setUserPlayCounts(rankRes.data.user_play_counts || {});
        setUserLastPlayedAt(rankRes.data.user_last_played_at || {});
        if (Array.isArray(rankRes.data.liked_ids)) setLikedIds(rankRes.data.liked_ids);
      }
    } catch (err) {
      console.error('Failed to fetch favorite IDs:', err);
    }
  };

  const toggleLikeTrack = async (trackId: number) => {
    if (!user) {
      showToast('Bitte melde dich an, um Titel zu liken.', 'warning');
      return;
    }
    try {
      const res = await axios.post(`/api/extras/likes/${trackId}`, {}, { withCredentials: true });
      const { liked, is_favorite } = res.data;
      setLikedIds((prev) =>
        liked ? [...prev.filter((id) => id !== trackId), trackId] : prev.filter((id) => id !== trackId)
      );
      if (!is_favorite) {
        setFavorites((prev) => prev.filter((id) => id !== trackId));
      }
      if (liked) {
        setMyDislikedIds((prev) => prev.filter((id) => id !== trackId));
      }
      fetchUserRanking();
    } catch {
      // ignore
    }
  };

  const toggleDislikeTrack = async (trackId: number) => {
    if (!user) return;
    try {
      const res = await axios.post(`/api/extras/dislikes/${trackId}`, {}, { withCredentials: true });
      const { disliked } = res.data;
      setMyDislikedIds((prev) =>
        disliked ? [...prev.filter((id) => id !== trackId), trackId] : prev.filter((id) => id !== trackId)
      );
      if (disliked) {
        setLikedIds((prev) => prev.filter((id) => id !== trackId));
        setFavorites((prev) => prev.filter((id) => id !== trackId));
      }
      fetchUserRanking();
    } catch {
      // ignore
    }
  };

  const fetchPlaylists = async () => {
    if (!user) return;
    try {
      const res = await axios.get('/api/playlists', { withCredentials: true });
      setPlaylists(res.data);
    } catch (err) {
      console.error('Failed to fetch playlists:', err);
    }
  };

  const fetchRadios = async () => {
    try {
      const res = await axios.get('/api/radios', { withCredentials: true });
      setRadioStations(res.data);
    } catch (err) {
      console.error('Failed to fetch radio stations:', err);
    }
  };

  const fetchRecommendations = async (targetMode: 'library' | 'external' = recMode) => {
    setRecLoading(true);
    try {
      // DB (RecommendationFeedback) is the single source of truth across all devices;
      // clean up legacy localStorage keys if present.
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('miamusica_rec_boost_artists_v1');
          localStorage.removeItem('miamusica_rec_mute_artists_v1');
        } catch {
          // ignore
        }
      }
      const res = await axios.get(`/api/recommendations?mode=${targetMode}`, { withCredentials: true });
      setRecommendations(res.data || []);
    } catch (err) {
      console.error('Failed to fetch recommendations:', err);
    } finally {
      setRecLoading(false);
    }
  };

  const fetchBookmarks = async () => {
    if (!user) return;
    try {
      const res = await axios.get('/api/radios/bookmarks', { withCredentials: true });
      setBookmarks(res.data);
    } catch (err) {
      console.error('Failed to fetch bookmarks:', err);
    }
  };

  const handleDeleteBookmark = async (bookmarkId: number) => {
    try {
      await axios.delete(`/api/radios/bookmarks/${bookmarkId}`, { withCredentials: true });
      setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
    } catch (err: any) {
      showToast(`Fehler beim Löschen: ${err.response?.data?.detail || err.message}`, 'error');
    }
  };

  const refreshOfflineTracks = () => {
    const list = getOfflineMetadataList();
    setOfflineTracks(list);
    setOfflineIds(list.map((t) => t.id));
  };

  const toggleOfflineTrackDownload = async (track: Track) => {
    if (offlineIds.includes(track.id)) {
      await removeTrackOffline(track.id);
      refreshOfflineTracks();
    } else {
      setDownloadingIds((prev) => [...prev, track.id]);
      const success = await saveTrackOffline(track);
      setDownloadingIds((prev) => prev.filter((id) => id !== track.id));
      if (success) {
        refreshOfflineTracks();
        showToast(`„${track.title}“ offline gespeichert!`, 'success');
      } else {
        showToast('Song konnte nicht für die Offline-Wiedergabe gespeichert werden. Bitte überprüfe die Verbindung.', 'error');
      }
    }
  };

  useEffect(() => {
    refreshOfflineTracks();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const delayMs = searchQuery.trim() ? 250 : 0;
    const timer = window.setTimeout(() => {
      fetchTracks(searchQuery, controller.signal);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  useEffect(() => {
    if (user) {
      fetchFavorites();
      fetchPlaylists();
      fetchRecommendations();
      fetchBookmarks();
    }
    fetchRadios();
  }, [user]);

  // Auto sync favorite tracks for offline playback if enabled
  useEffect(() => {
    if (!autoDownloadFavs || favorites.length === 0 || tracks.length === 0) return;
    const missingFavs = tracks.filter(
      (t) => favorites.includes(t.id) && !offlineIds.includes(t.id)
    );
    if (missingFavs.length > 0) {
      (async () => {
        for (const tr of missingFavs) {
          await saveTrackOffline(tr);
        }
        refreshOfflineTracks();
      })();
    }
  }, [autoDownloadFavs, favorites, tracks, offlineIds]);

  const toggleFavoriteTrack = async (trackId: number) => {
    if (!user) {
      showToast('Bitte melde dich an, um Favoriten zu speichern.', 'warning');
      return;
    }
    try {
      const res = await axios.post(`/api/favorites/${trackId}`, {}, { withCredentials: true });
      if (res.data.is_favorite) {
        setFavorites((prev) => [...prev.filter((id) => id !== trackId), trackId]);
        // Favorite always implies Like in the background and clears Dislike
        setLikedIds((prev) => [...prev.filter((id) => id !== trackId), trackId]);
        setMyDislikedIds((prev) => prev.filter((id) => id !== trackId));
      } else {
        setFavorites((prev) => prev.filter((id) => id !== trackId));
        if (res.data.is_liked) {
          setLikedIds((prev) => [...prev.filter((id) => id !== trackId), trackId]);
        }
      }
      fetchUserRanking();
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
    }
  };

  const createPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      await axios.post('/api/playlists', { name: newPlaylistName, is_shared: newPlaylistShared }, { withCredentials: true });
      setNewPlaylistName('');
      setShowPlaylistModal(false);
      fetchPlaylists();
      showToast('Playlist erstellt!', 'success');
    } catch (err) {
      showToast('Playlist konnte nicht erstellt werden.', 'error');
    }
  };

  const handleAddTrackToPlaylist = async (playlistId: number) => {
    if (!selectedTrackForPlaylist) return;
    try {
      await axios.post(`/api/playlists/${playlistId}/tracks/${selectedTrackForPlaylist.id}`, {}, { withCredentials: true });
      showToast(`„${selectedTrackForPlaylist.title}“ wurde zur Playlist hinzugefügt!`, 'success');
      setShowAddToPlaylistModal(false);
      fetchPlaylists();
    } catch (err) {
      showToast('Fehler beim Hinzufügen zur Playlist.', 'error');
    }
  };

  const handleDelete = async (trackId: number, title: string) => {
    const ok = await askConfirm(`Möchtest du den Song „${title}“ wirklich dauerhaft löschen?`, {
      title: 'Song löschen',
      confirmLabel: 'Dauerhaft löschen',
    });
    if (!ok) return;
    try {
      await axios.delete(`/api/tracks/${trackId}`, { withCredentials: true });
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setHomeSmartPlaylists((prev) =>
        prev.map((pl) => ({ ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) }))
      );
      setRecommendations((prev) => prev.filter((r) => r.track_id !== trackId));
      showToast(`„${title}“ gelöscht.`, 'info');
    } catch (err: any) {
      showToast(`Fehler beim Löschen: ${err.response?.data?.detail || err.message}`, 'error');
    }
  };

  const playRadio = (station: RadioStation) => {
    const radioTrack: Track = {
      id: 999000 + station.id,
      title: station.name,
      artist: `Live Stream • ${station.genre}`,
      album: 'Web Radio',
      duration: 0,
      file_path: station.stream_url,
      cover_path: station.logo_url,
      file_format: 'mp3',
      created_at: new Date().toISOString(),
    };
    playTrack(radioTrack, [radioTrack]);
  };

  // O(1) lookup sets for snappy track list rendering
  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);
  const likedSet = useMemo(() => new Set([...likedIds, ...favorites]), [likedIds, favorites]);

  // Keep player store's rating lists in sync for all Mini-Players (Mobile, Zen, Desktop)
  useEffect(() => {
    usePlayerStore.getState().setRatingLists(likedIds, favorites);
  }, [likedIds, favorites]);
  const offlineIdsSet = useMemo(() => new Set(offlineIds), [offlineIds]);
  const downloadingIdsSet = useMemo(() => new Set(downloadingIds), [downloadingIds]);
  const myDislikedSet = useMemo(() => new Set(myDislikedIds), [myDislikedIds]);
  const rankingPosMap = useMemo(() => {
    const map = new Map<number, number>();
    rankingOrderIds.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [rankingOrderIds]);

  // Memoized filtered & sorted track list
  const filteredSortedTracks = useMemo(() => {
    const ranges: Record<string, [number, number]> = {
      '60er': [1960, 1969],
      '70er': [1970, 1979],
      '80er': [1980, 1989],
      '90er': [1990, 1999],
      '2000er': [2000, 2009],
      '2010er': [2010, 2019],
      '2020er': [2020, 2029],
    };
    const filtered = tracks.filter((t) => {
      if (offlineOnlyFilter && !offlineIdsSet.has(t.id)) {
        return false;
      }
      if (!showDislikedHidden && myDislikedSet.has(t.id)) {
        return false;
      }
      if (selectedGenreFilter !== 'Alle') {
        if (selectedGenreFilter === 'Unbekannt') {
          if (t.genre && t.genre !== 'Unbekannt') return false;
        } else if (t.genre?.toLowerCase() !== selectedGenreFilter.toLowerCase()) {
          return false;
        }
      }
      if (selectedDecade !== 'Alle') {
        const y = t.release_year;
        if (!y) return false;
        const r = ranges[selectedDecade];
        if (r && (y < r[0] || y > r[1])) return false;
      }
      if (selectedMoodFilter !== 'Alle') {
        if ((t.mood_label || '') !== selectedMoodFilter) return false;
      }
      return true;
    });

    const shuffleHash = (trackId: number, seed: number) => {
      let x = (Math.imul(trackId | 0, 0x9e3779b1) ^ (seed | 0)) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
      x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
      return (x ^ (x >>> 16)) >>> 0;
    };

    return filtered.sort((a, b) => {
      if (sortBy === 'random') {
        return shuffleHash(a.id, shuffleSeed) - shuffleHash(b.id, shuffleSeed);
      }
      if (sortBy === 'for_you') {
        const posA = rankingPosMap.get(a.id);
        const posB = rankingPosMap.get(b.id);
        if (posA !== undefined && posB !== undefined) {
          return sortOrder === 'asc' ? posB - posA : posA - posB;
        }
        if (posA !== undefined) return -1;
        if (posB !== undefined) return 1;
        return (b.created_at || '').localeCompare(a.created_at || '');
      }
      if (sortBy === 'favorites_first') {
        const favDiff = (favoritesSet.has(b.id) ? 1 : 0) - (favoritesSet.has(a.id) ? 1 : 0);
        if (favDiff !== 0) return favDiff;
        const likeDiff = (likedSet.has(b.id) ? 1 : 0) - (likedSet.has(a.id) ? 1 : 0);
        if (likeDiff !== 0) return likeDiff;
        return (b.created_at || '').localeCompare(a.created_at || '');
      }
      if (sortBy === 'last_played') {
        const tsA = userLastPlayedAt[String(a.id)] || '';
        const tsB = userLastPlayedAt[String(b.id)] || '';
        if (tsA && tsB) {
          const cmp = tsB.localeCompare(tsA);
          if (cmp !== 0) return cmp;
        } else if (tsA) {
          return -1;
        } else if (tsB) {
          return 1;
        }
        return (b.created_at || '').localeCompare(a.created_at || '');
      }
      if (sortBy === 'title') {
        const cmp = (a.title || '').localeCompare(b.title || '', undefined, { numeric: true, sensitivity: 'base' });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      if (sortBy === 'artist') {
        const cmp = (a.artist || '').localeCompare(b.artist || '', undefined, { numeric: true, sensitivity: 'base' });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      if (sortBy === 'album') {
        const cmp = (a.album || '').localeCompare(b.album || '', undefined, { numeric: true, sensitivity: 'base' });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      if (sortBy === 'play_count') {
        const cmp = (userPlayCounts[String(a.id)] || 0) - (userPlayCounts[String(b.id)] || 0);
        if (cmp !== 0) return sortOrder === 'asc' ? cmp : -cmp;
        return (b.created_at || '').localeCompare(a.created_at || '');
      }
      const cmp = (a.created_at || '').localeCompare(b.created_at || '');
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [tracks, selectedGenreFilter, selectedDecade, selectedMoodFilter, offlineOnlyFilter, offlineIdsSet, sortBy, sortOrder, shuffleSeed, showDislikedHidden, myDislikedSet, rankingPosMap, userPlayCounts, userLastPlayedAt, favoritesSet, likedSet]);

  // Memoized Grouping for Albums view (sorted by disc_number + track_number, using album_artist when set)
  const albumList = useMemo(() => {
    const albumsMap: Record<string, { album: string; artist: string; cover?: string | null; tracks: Track[] }> = {};
    for (const t of tracks) {
      const albumName = t.album || 'Unknown Album';
      if (!albumsMap[albumName]) {
        albumsMap[albumName] = { album: albumName, artist: t.album_artist || t.artist, cover: t.cover_path, tracks: [] };
      }
      if (t.album_artist && albumsMap[albumName].artist !== t.album_artist) {
        albumsMap[albumName].artist = t.album_artist;
      }
      albumsMap[albumName].tracks.push(t);
    }
    return Object.values(albumsMap).map((alb) => ({
      ...alb,
      tracks: [...alb.tracks].sort((a, b) => {
        const da = a.disc_number || 1;
        const db = b.disc_number || 1;
        if (da !== db) return da - db;
        const ta = a.track_number || 999;
        const tb = b.track_number || 999;
        if (ta !== tb) return ta - tb;
        return (a.title || '').localeCompare(b.title || '');
      }),
    }));
  }, [tracks]);

  // Memoized Grouping for Artists view
  const artistList = useMemo(() => {
    const artistsMap: Record<string, { artist: string; tracks: Track[] }> = {};
    for (const t of tracks) {
      const artistName = t.artist || 'Unknown Artist';
      if (!artistsMap[artistName]) {
        artistsMap[artistName] = { artist: artistName, tracks: [] };
      }
      artistsMap[artistName].tracks.push(t);
    }
    return Object.values(artistsMap);
  }, [tracks]);

  useEffect(() => {
    const handleGlobalClick = () => setActiveTrackMenuId(null);
    if (typeof window !== 'undefined') {
      window.addEventListener('click', handleGlobalClick);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('click', handleGlobalClick);
      }
    };
  }, []);

  const playFromLibrary = useCallback(
    (track: Track, visibleContext?: Track[]) => {
      const visibleList =
        visibleContext && visibleContext.length > 0
          ? visibleContext
          : filteredSortedTracks.length > 0
            ? filteredSortedTracks
            : tracks;
      const queue = buildLibraryQueue({
        clickedTrack: track,
        mode: libraryPlayMode,
        visibleTracks: visibleList,
        allLibraryTracks: allLibraryTracks.length > 0 ? allLibraryTracks : tracks,
        favoritesSet,
        dislikedSet: myDislikedSet,
        userLastPlayedAt,
        offlineOnly: offlineOnlyFilter,
        offlineIdsSet,
      });
      playTrack(track, queue, {
        materializedShuffle: libraryPlayMode !== 'list',
      });
    },
    [
      filteredSortedTracks,
      tracks,
      libraryPlayMode,
      allLibraryTracks,
      favoritesSet,
      myDislikedSet,
      userLastPlayedAt,
      offlineOnlyFilter,
      offlineIdsSet,
      playTrack,
    ]
  );

  const renderTrackItem = (track: Track, contextQueue?: Track[]) => {
    const isCurrent = currentTrack?.id === track.id;
    const isFav = favoritesSet.has(track.id);
    const isMenuOpen = activeTrackMenuId === track.id;
    const isOffline = offlineIdsSet.has(track.id);
    const isDownloading = downloadingIdsSet.has(track.id);
    const handleRowPlay = () => {
      if (isCurrent) {
        togglePlay();
        return;
      }
      if (contextQueue && contextQueue.length > 1) {
        playTrack(track, contextQueue);
        return;
      }
      playFromLibrary(track, contextQueue);
    };

    return (
      <div
        key={track.id}
        className={`flex items-center justify-between px-3 py-2.5 sm:p-3 hover:bg-pink-500/10 transition group relative font-sans sm:font-mono ${
          isCurrent ? 'bg-pink-500/15 sm:bg-pink-500/20 font-semibold sm:font-bold' : ''
        }`}
      >
        <div
          onClick={handleRowPlay}
          className="flex items-center gap-3 sm:gap-2.5 truncate flex-1 min-w-0 pr-2 cursor-pointer"
        >
          {/* Play/Pause Button (Desktop inline; on Mobile tap anywhere on the row) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleRowPlay();
            }}
            className="hidden sm:inline-flex p-1.5 text-cyan-400 hover:text-pink-400 transition flex-shrink-0"
            title={isCurrent && isPlaying ? "Pause" : "Abspielen"}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-pink-400 fill-current animate-pulse" />
            ) : (
              <Play className="w-4 h-4 text-cyan-400 fill-current" />
            )}
          </button>

          {/* Cover Art */}
          <div className="relative flex-shrink-0">
            {track.cover_path ? (
              <img
                src={track.cover_path.startsWith('/api/covers/') && !track.cover_path.includes('?') ? `${track.cover_path}?thumb=1` : track.cover_path}
                alt={track.title}
                width={56}
                height={56}
                loading="lazy"
                decoding="async"
                className={`w-11 h-11 sm:w-14 sm:h-14 rounded-[6px] object-cover border shadow-md ${
                  isCurrent ? 'border-cyan-400/80' : 'border-white/10 sm:border-purple-500/40'
                }`}
              />
            ) : (
              <div className="w-11 h-11 sm:w-14 sm:h-14 bg-white/5 sm:bg-pink-500/15 rounded-xl flex items-center justify-center text-pink-400 border border-white/10 sm:border-pink-500/30 shadow-md">
                <Music className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            )}
            {isCurrent && (
              <span className="sm:hidden absolute inset-0 rounded-xl bg-black/45 flex items-end justify-center gap-[2.5px] pb-2 px-2">
                <span
                  className={`w-[3px] h-4 rounded-full bg-cyan-300 ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
                  style={{ animationDuration: '0.62s' }}
                />
                <span
                  className={`w-[3px] h-5 rounded-full bg-pink-400 ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
                  style={{ animationDuration: '0.78s', animationDelay: '0.18s' }}
                />
                <span
                  className={`w-[3px] h-3.5 rounded-full bg-purple-300 ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
                  style={{ animationDuration: '0.54s', animationDelay: '0.32s' }}
                />
              </span>
            )}
          </div>

          {/* Title & Info */}
          <div className="truncate min-w-0 flex-1">
            <p className={`font-semibold sm:font-bold text-[13px] sm:text-xs truncate ${isCurrent ? 'text-cyan-300' : 'text-slate-100'}`}>
              {track.title}
            </p>
            <div className="flex items-center gap-1.5 truncate mt-0.5">
              {isOffline && (
                <CheckCircle2
                  className="w-3 h-3 text-emerald-400 flex-shrink-0"
                  aria-label="Offline gespeichert"
                />
              )}
              <p className="text-[11px] sm:text-[10px] text-slate-400 sm:text-pink-400 truncate">{track.artist}</p>
              
              {/* Genre Chip (Desktop / Tablet — only shown when a real genre is set) */}
              {track.genre && track.genre.trim().toLowerCase() !== 'unbekannt' && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedGenreTrack(track);
                    setShowGenreModal(true);
                  }}
                  className="hidden sm:inline-flex px-1.5 py-0.2 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 hover:text-cyan-300 hover:border-cyan-400/50 transition text-[9px] font-bold tracking-wider uppercase truncate max-w-[85px] flex-shrink-0"
                  title="Genre anpassen"
                >
                  {track.genre}
                </button>
              )}

              {/* Release Year Badge (Desktop / Tablet) */}
              {track.release_year && (
                <span className="hidden sm:inline-flex px-1.5 py-0.2 rounded bg-cyan-950/70 border border-cyan-500/30 text-cyan-300 text-[9px] font-bold flex-shrink-0">
                  {track.release_year}
                </span>
              )}

              {/* Shuffle-Excluded Badge */}
              {track.exclude_from_shuffle && (
                <span
                  className="text-[10px] flex-shrink-0"
                  title="Im Shuffle & Auto-DJ übersprungen"
                >
                  🎄
                </span>
              )}

              {/* Personal Play Count Badge (Desktop / Tablet, strictly per-user) */}
              {(userPlayCounts[String(track.id)] || 0) > 0 && (
                <span
                  className="hidden sm:inline-flex px-1.5 py-0.2 rounded-full bg-pink-950/80 border border-pink-500/40 text-pink-300 text-[9px] font-bold items-center gap-0.5 flex-shrink-0"
                  title={`${userPlayCounts[String(track.id)]} mal von dir abgespielt`}
                >
                  <Flame className="w-2.5 h-2.5 text-pink-400" />
                  <span>{userPlayCounts[String(track.id)]}x</span>
                </span>
              )}

              {/* "Warum hier?" Ranking Reason Badge (visible in "Für dich" sort) */}
              {sortBy === 'for_you' && rankingReasons[String(track.id)] && rankingReasons[String(track.id)] !== 'Neu in der Mediathek' && (() => {
                const reason = rankingReasons[String(track.id)];
                const isSession = reason.includes('Session');
                const isTime = reason.includes('Tageszeit');
                const isRediscovery = reason.includes('Lange nicht');
                const isNewOrTip = reason.startsWith('Neu') || reason.includes('Tipp');
                const isDislike = reason.includes('Dislike');
                const isFavOrHit = reason.includes('Favorit') || reason.includes('Dauerbrenner');

                const colorClass = isDislike
                  ? 'bg-rose-950/75 border-rose-500/35 text-rose-300'
                  : isSession
                  ? 'bg-cyan-950/75 border-cyan-400/40 text-cyan-200'
                  : isTime
                  ? 'bg-indigo-950/75 border-indigo-400/40 text-indigo-200'
                  : isRediscovery
                  ? 'bg-amber-950/75 border-amber-400/40 text-amber-200'
                  : isNewOrTip
                  ? 'bg-emerald-950/75 border-emerald-400/40 text-emerald-200'
                  : isFavOrHit
                  ? 'bg-pink-950/75 border-pink-400/40 text-pink-200'
                  : 'bg-purple-950/75 border-purple-400/35 text-purple-200';

                return (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full border text-[9px] font-semibold tracking-tight truncate max-w-[140px] sm:max-w-[180px] flex-shrink-0 ${colorClass}`}
                    title={`Warum hier? ${reason}`}
                  >
                    {isTime ? (
                      <Clock className="w-2.5 h-2.5 flex-shrink-0 opacity-85" />
                    ) : isRediscovery ? (
                      <RefreshCw className="w-2.5 h-2.5 flex-shrink-0 opacity-85" />
                    ) : isFavOrHit ? (
                      <Heart className="w-2.5 h-2.5 flex-shrink-0 opacity-85" />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5 flex-shrink-0 opacity-85" />
                    )}
                    <span className="truncate">{reason}</span>
                  </span>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Right Quick Actions: Spotify/Apple Music Best Practice -> Heart + Add-to-Playlist + ••• (Desktop also Like/Dislike) */}
        <div className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0 relative">
          {/* Personal Like Button (Desktop inline, Mobile in ••• menu; auto-active when Favorited) */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleLikeTrack(track.id);
            }}
            className={`hidden sm:flex items-center p-1.5 rounded-lg transition ${
              likedSet.has(track.id)
                ? 'text-emerald-400 bg-emerald-500/15'
                : 'text-slate-500 hover:text-emerald-400 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100'
            }`}
            title={
              likedSet.has(track.id)
                ? isFav
                  ? 'Geliked (über Favorit) – klicken zum Entfernen'
                  : 'Like entfernen'
                : 'Gefällt mir (nur für mein Profil)'
            }
            aria-label="Gefällt mir"
          >
            <ThumbsUp className={`w-3.5 h-3.5 ${likedSet.has(track.id) ? 'fill-current' : ''}`} />
          </button>

          {/* Favorite Button (automatically sets Like in background) */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFavoriteTrack(track.id);
            }}
            className={`p-1.5 transition ${isFav ? 'text-pink-500' : 'text-slate-500 hover:text-pink-400'}`}
            title={isFav ? 'Favorit entfernen (Like bleibt erhalten)' : 'Als Favorit markieren (gilt automatisch auch als geliked)'}
            aria-label={isFav ? 'Favorit entfernen' : 'Favorit hinzufügen'}
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
          </button>

          {/* 1-Tap Add to Playlist Button (Inline on Mobile & Desktop) */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setSelectedTrackForPlaylist(track);
              setShowAddToPlaylistModal(true);
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-300 active:scale-95 transition md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
            title="In Playlist speichern"
            aria-label="In Playlist speichern"
          >
            <ListPlus className="w-4 h-4" />
          </button>

          {/* Personal Dislike Button (Desktop inline, Mobile in ••• menu — strictly per-user) */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleDislikeTrack(track.id);
            }}
            className={`hidden sm:flex items-center gap-0.5 p-1.5 rounded-lg transition text-[10px] font-bold ${
              myDislikedSet.has(track.id)
                ? 'text-rose-400 bg-rose-500/15'
                : 'text-slate-500 hover:text-rose-400 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100'
            }`}
            title={
              myDislikedSet.has(track.id)
                ? 'Mein Dislike zurücknehmen'
                : 'Nicht mein Geschmack (nur für mein Profil ausblenden)'
            }
            aria-label="Dislike"
          >
            <ThumbsDown className={`w-3.5 h-3.5 ${myDislikedSet.has(track.id) ? 'fill-current' : ''}`} />
          </button>

          {/* More Tools Button (•••) */}
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setActiveTrackMenuId(isMenuOpen ? null : track.id);
              }}
              className={`p-1.5 rounded-lg transition ${
                isMenuOpen
                  ? 'bg-pink-500/30 text-pink-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-purple-500/20'
              }`}
              title="Weitere Optionen & Werkzeuge"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {/* Floating Context Popover Menu */}
            {isMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1 w-52 max-h-[60vh] overflow-y-auto bg-[#0e071b]/95 backdrop-blur-xl border border-pink-500/50 rounded-2xl p-1.5 shadow-[0_0_25px_rgba(255,0,127,0.3)] z-[90] space-y-0.5 animate-fadeIn font-mono text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Year, Tags & Shuffle Exclude */}
                <button
                  onClick={() => {
                    setOrganizeTrack(track);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-cyan-500/20 rounded-xl text-[11px] text-cyan-300 font-bold transition"
                >
                  <span>🏷️ Jahr &amp; Tags</span>
                </button>
                <button
                  onClick={() => {
                    toggleLikeTrack(track.id);
                    setActiveTrackMenuId(null);
                  }}
                  className="sm:hidden w-full text-left px-2.5 py-1.5 hover:bg-emerald-500/20 rounded-xl text-[11px] text-emerald-300 font-bold transition"
                >
                  <span>{likedSet.has(track.id) ? '👍 Like entfernen' : '👍 Gefällt mir'}</span>
                </button>
                <button
                  onClick={() => {
                    toggleDislikeTrack(track.id);
                    setActiveTrackMenuId(null);
                  }}
                  className="sm:hidden w-full text-left px-2.5 py-1.5 hover:bg-rose-500/20 rounded-xl text-[11px] text-rose-300 font-bold transition"
                >
                  <span>{myDislikedSet.has(track.id) ? '👎 Dislike zurücknehmen' : '👎 Dislike geben'}</span>
                </button>
                {/* Offline Caching */}
                <button
                  onClick={() => {
                    toggleOfflineTrackDownload(track);
                    setActiveTrackMenuId(null);
                  }}
                  disabled={isDownloading}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-cyan-500/20 rounded-xl text-[11px] text-cyan-200 font-bold transition"
                >
                  <span>{isDownloading ? 'Lade offline...' : isOffline ? '✓ Offline gespeichert' : 'Offline speichern'}</span>
                </button>

                {/* Direct File Download */}
                <a
                  href={`/api/stream/${track.id}`}
                  download={`${track.artist} - ${track.title}.${track.file_format || 'm4a'}`}
                  onClick={() => setActiveTrackMenuId(null)}
                  className="block w-full text-left px-2.5 py-1.5 hover:bg-emerald-500/20 rounded-xl text-[11px] text-emerald-300 font-bold transition"
                >
                  <span>⬇️ Datei herunterladen</span>
                </a>

                {/* 7-Day Public Share Link */}
                <button
                  onClick={() => {
                    handleShareLink('track', track.id, track.title);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-amber-500/20 rounded-xl text-[11px] text-amber-300 font-bold transition"
                >
                  <span>🔗 Hörlink teilen (7 Tage)</span>
                </button>

                {/* Add to Playlist */}
                <button
                  onClick={() => {
                    setSelectedTrackForPlaylist(track);
                    setShowAddToPlaylistModal(true);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-purple-500/20 rounded-xl text-[11px] text-purple-200 font-bold transition"
                >
                  <span>Zu Playlist hinzufügen</span>
                </button>

                {/* Queue */}
                <button
                  onClick={() => {
                    addToQueue(track);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-purple-500/20 rounded-xl text-[11px] text-slate-200 font-bold transition"
                >
                  <span>In Warteschlange</span>
                </button>

                {/* Similar Mix Radio */}
                <button
                  onClick={() => {
                    handleStartSimilarMix(track);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-cyan-500/20 rounded-xl text-[11px] text-cyan-300 font-bold transition"
                >
                  <span>📻 Ähnliche Musik starten</span>
                </button>

                {/* Family Party Queue */}
                <button
                  onClick={() => {
                    handleAddToPartyQueue(track);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-pink-500/20 rounded-xl text-[11px] text-pink-300 font-bold transition"
                >
                  <span>🎉 In Party-Queue</span>
                </button>

                {/* Artist & Song Story */}
                <button
                  onClick={() => {
                    setSelectedArtistForStories(track.artist);
                    setSelectedTitleForStories(track.title);
                    setSelectedAlbumForStories(track.album);
                    setShowStoriesModal(true);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-cyan-500/20 rounded-xl text-[11px] text-cyan-300 font-bold transition"
                >
                  <span>Story & Hintergründe</span>
                </button>

                {/* Metadata Recognition */}
                <button
                  onClick={() => {
                    setSelectedIdentifyTrack(track);
                    setShowIdentifyModal(true);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-pink-500/20 rounded-xl text-[11px] text-pink-300 font-bold transition"
                >
                  <span>Metadaten auto-erkennen</span>
                </button>

                {/* Edit Track Metadata */}
                <button
                  onClick={() => {
                    setSelectedIdentifyTrack(track);
                    setShowIdentifyModal(true);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-purple-500/20 rounded-xl text-[11px] text-cyan-200 font-bold transition"
                >
                  <span>Metadaten bearbeiten</span>
                </button>

                {/* Watch Video (only shown when a direct YouTube URL or local video exists) */}
                {(Boolean(track.youtube_url) || ['mp4', 'webm'].includes((track.file_format || '').toLowerCase())) && (
                  <button
                    onClick={() => {
                      setSelectedVideoTrack(track);
                      setShowVideoModal(true);
                      setActiveTrackMenuId(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 hover:bg-pink-500/20 rounded-xl text-[11px] text-pink-300 font-bold transition"
                  >
                    <span>Video ansehen</span>
                  </button>
                )}

                {/* Delete Track */}
                <button
                  onClick={() => {
                    handleDelete(track.id, track.title);
                    setActiveTrackMenuId(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-red-500/20 rounded-xl text-[11px] text-rose-300 font-bold transition border-t border-purple-500/30 pt-1.5"
                >
                  <span>🗑️ Titel löschen</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-20">
      {/* SECTION: DISCOVER HOME */}
      {section === 'discover' && (
        <div className="space-y-4 sm:space-y-5 font-sans sm:font-mono">
          {!loading && tracksError && tracks.length === 0 ? (
            <div className="scratchy-glass-card rounded-2xl p-6 text-center space-y-3 border border-rose-500/40">
              <p className="text-sm font-bold text-rose-200">{tracksError}</p>
              <button
                type="button"
                onClick={() => fetchTracks(searchQuery)}
                className="px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-bold transition"
              >
                Erneut versuchen
              </button>
            </div>
          ) : !loading && tracks.length === 0 && (
            <EmptyLibraryOnboarding
              username={user?.username}
              onOpenRadio={() => setSection('radio')}
              onInviteFamily={() => useNavStore.getState().openProfileModal('invites')}
            />
          )}

          {/* Family Tips ("Empfohlen von...") */}
          <FamilyTipsCard
            familyTips={familyTips}
            onPlayTrack={playTrack}
            onRefresh={loadFamilyTips}
          />

          {/* Family Quick-Start Checklist (auto-hides once library has > 10 tracks) */}
          {!quickStartDismissed && tracks.length > 0 && tracks.length <= 10 && (
            <QuickStartCard
              trackCount={tracks.length}
              playlistCount={playlists.length}
              onDismiss={dismissQuickStart}
              onOpenIntro={() => setShowIntroModal(true)}
              onGoToImport={() => router.push('/import')}
              onCreatePlaylist={() => {
                setSection('library');
                setLibrarySubTab('playlists');
                setShowPlaylistModal(true);
              }}
              onOpenJukebox={() => setShowJukebox(true)}
            />
          )}

          {/* Welcome & Quick Mixes */}
          {(loading || tracks.length > 0) && (
          <div className="sm:scratchy-glass-card sm:rounded-3xl sm:p-5 sm:border sm:border-pink-500/30 sm:bg-gradient-to-br sm:from-[#160a2c]/90 sm:via-[#0e071b]/95 sm:to-[#091524]/90 space-y-3.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2 sm:gap-3">
              <div className="min-w-0">
                <div className="hidden sm:flex items-center gap-2 flex-wrap">
                  <p className="text-[10px] uppercase tracking-widest text-cyan-400 font-bold">
                    MiaMusica · Family Hi-Fi Studio
                  </p>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold sm:font-black tracking-tight sm:tracking-wide text-white sm:text-transparent sm:bg-clip-text sm:bg-gradient-to-r sm:from-pink-400 sm:via-purple-300 sm:to-cyan-300 truncate">
                  Willkommen{user?.username ? `, ${user.username}` : ''}
                </h1>
              </div>

              {/* Mobile: Single clean "Extras" toggle */}
              <button
                type="button"
                onClick={() => setShowMobileExtras((v) => !v)}
                className="sm:hidden inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/10 text-slate-200 text-xs font-medium flex-shrink-0 active:scale-95 transition"
              >
                <span>Extras</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMobileExtras ? 'rotate-180' : ''}`} />
              </button>

              {/* Desktop: Shortcut Pills */}
              <div className="hidden sm:flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => {
                    axios.post('/api/extras/feature-event', { feature_key: 'jukebox' }, { withCredentials: true }).catch(() => {});
                    setShowJukebox(true);
                  }}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/25 to-pink-600/25 border border-amber-400/60 text-amber-200 hover:border-cyan-400 text-xs font-bold transition shadow-[0_0_12px_rgba(245,158,11,0.25)]"
                >
                  🎰 Jukebox
                </button>
                <button
                  onClick={() => openFamilyHub('party')}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-pink-500/15 border border-pink-400/40 text-pink-200 hover:bg-pink-500/25 text-xs font-bold transition"
                >
                  🎉 Party-Queue
                </button>
                <button
                  onClick={() => openFamilyHub('wrapped')}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 text-xs font-bold transition"
                >
                  🏆 Wrapped
                </button>
                <button
                  onClick={() => openFamilyHub('health')}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25 text-xs font-bold transition"
                >
                  📊 Gesundheit
                </button>
                <button
                  onClick={() => setShowDriveMode(true)}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-400/40 text-blue-200 hover:bg-blue-500/25 text-xs font-bold transition"
                  title="Riesige Tasten fürs Auto oder unterwegs"
                >
                  🚗 Drive Mode
                </button>
                <button
                  onClick={() => setShowTvKiosk(true)}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-purple-500/15 border border-purple-400/40 text-purple-200 hover:bg-purple-500/25 text-xs font-bold transition"
                  title="Vollbild-Anzeige für Tablet & Smart-TV"
                >
                  📺 TV-Kiosk
                </button>
                <button
                  onClick={() => setShowIntroModal(true)}
                  className="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25 text-xs font-bold transition"
                  title="3-Schritt-Kurzanleitung öffnen"
                >
                  ℹ️ Intro
                </button>
              </div>
            </div>

            {/* Mobile Collapsible Extras Drawer */}
            {showMobileExtras && (
              <div className="sm:hidden grid grid-cols-2 gap-2 pt-1 animate-fadeIn">
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    axios.post('/api/extras/feature-event', { feature_key: 'jukebox' }, { withCredentials: true }).catch(() => {});
                    setShowJukebox(true);
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-amber-200 text-xs font-semibold text-left"
                >
                  🎰 Jukebox
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    openFamilyHub('party');
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-pink-200 text-xs font-semibold text-left"
                >
                  🎉 Party-Queue
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    openFamilyHub('wrapped');
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-amber-200 text-xs font-semibold text-left"
                >
                  🏆 Wrapped
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    openFamilyHub('health');
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-emerald-200 text-xs font-semibold text-left"
                >
                  📊 Gesundheit
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    setFlightMode(true);
                  }}
                  className="col-span-2 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-white text-xs font-semibold text-left"
                >
                  ✈️ Flug-Modus (Reduce to the Max · 14h Offline)
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    setShowDriveMode(true);
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sky-200 text-xs font-semibold text-left"
                >
                  🚗 Auto-Modus
                </button>
                <button
                  onClick={() => {
                    setShowMobileExtras(false);
                    setShowIntroModal(true);
                  }}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-cyan-200 text-xs font-semibold text-left"
                >
                  ℹ️ Kurzanleitung
                </button>
              </div>
            )}

            {/* Smart Mixes (Discovery-First 2x2 Cover-Mosaic Tiles) */}
            {homeSmartPlaylists.length > 0 && (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5 pt-0.5">
                {homeSmartPlaylists.slice(0, 6).map((pl, idx) => {
                  const isSelected = selectedHomeMixId === pl.id;
                  const mosaicCovers = Array.from(
                    new Set(
                      pl.tracks
                        .map((t) => t.cover_path)
                        .filter((c): c is string => Boolean(c))
                    )
                  ).slice(0, 4);
                  return (
                    <button
                      key={pl.id}
                      onClick={() => {
                        if (pl.tracks.length === 0) return;
                        setSelectedHomeMixId(isSelected ? null : pl.id);
                      }}
                      disabled={pl.tracks.length === 0}
                      className={`${idx >= 4 ? 'hidden sm:flex' : 'flex'} group p-2.5 sm:p-3 rounded-xl sm:rounded-2xl transition text-left items-center justify-between gap-2 disabled:opacity-40 active:scale-[0.98] ${
                        isSelected
                          ? 'bg-gradient-to-br from-pink-600/30 via-purple-600/25 to-cyan-500/20 border border-cyan-400/80 shadow-[0_0_18px_rgba(6,182,212,0.25)]'
                          : 'bg-gradient-to-br from-white/[0.10] via-white/[0.05] to-white/[0.02] sm:bg-none sm:bg-[#0a0514]/85 border border-white/[0.12] sm:border-purple-500/30 hover:border-cyan-400/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] sm:shadow-none'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {mosaicCovers.length >= 2 ? (
                          <div className="w-10 h-10 rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2 gap-[1px] bg-black/50 border border-white/15 flex-shrink-0 shadow-sm">
                            {[0, 1, 2, 3].map((slot) => {
                              const raw = mosaicCovers[slot % mosaicCovers.length];
                              const src =
                                raw.startsWith('/api/covers/') || raw.startsWith('http')
                                  ? `${raw}${raw.includes('?') ? '&' : '?'}thumb=1`
                                  : `/api/covers/${raw}?thumb=1`;
                              return (
                                <img
                                  key={slot}
                                  src={src}
                                  alt=""
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <span className="w-10 h-10 rounded-lg bg-white/[0.07] border border-white/10 flex items-center justify-center text-base flex-shrink-0">
                            {pl.emoji}
                          </span>
                        )}
                        <div className="min-w-0">
                          <span className={`block text-xs font-semibold sm:font-bold truncate ${isSelected ? 'text-cyan-200' : 'text-slate-100 group-hover:text-cyan-300'}`}>
                            {pl.emoji} {pl.name}
                          </span>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {pl.tracks.length} Titel
                          </p>
                        </div>
                      </div>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (pl.tracks.length > 0) {
                            setSelectedHomeMixId(pl.id);
                            playTrack(pl.tracks[0], pl.tracks);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && pl.tracks.length > 0) {
                            e.stopPropagation();
                            setSelectedHomeMixId(pl.id);
                            playTrack(pl.tracks[0], pl.tracks);
                          }
                        }}
                        className="hidden sm:flex w-8 h-8 rounded-full bg-gradient-to-tr from-pink-600/80 to-cyan-500/80 items-center justify-center text-white flex-shrink-0 group-hover:scale-110 transition-transform shadow-sm"
                        title={`${pl.name} abspielen`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          )}

          {/* Spectacular Discovery-First Stage (Spotlight / 3D Cover-Flow / Bento) */}
          {(() => {
            const activeMix = selectedHomeMixId
              ? homeSmartPlaylists.find((p) => p.id === selectedHomeMixId) || null
              : null;
            const stageItems: DiscoverFeedItem[] = activeMix
              ? activeMix.tracks.slice(0, 12).map((tr) => ({
                  track: tr,
                  badge: `${activeMix.emoji} ${activeMix.name}`,
                }))
              : discoverFeed.length > 0
                ? discoverFeed
                : tracks.slice(0, 10).map((tr) => ({
                    track: tr,
                    badge: '✨ Für dich entdeckt',
                  }));
            if (stageItems.length === 0) return null;
            return (
              <DiscoverStage
                items={stageItems}
                heading={activeMix ? `${activeMix.emoji} ${activeMix.name}` : '✨ Für dich entdeckt'}
                subtitle={
                  activeMix
                    ? activeMix.description
                    : 'Überraschende Schätze, Zeitreisen & Vibes aus deiner Sammlung (ohne Favoriten-Schleife)'
                }
                currentTrackId={currentTrack?.id}
                isPlaying={isPlaying}
                favoritesSet={favoritesSet}
                dislikedSet={myDislikedSet}
                refreshing={refreshingMixes}
                isMixSelected={Boolean(activeMix)}
                onPlayTrack={(track, queue) => {
                  if (activeMix && activeMix.tracks.length > queue.length) {
                    const idx = activeMix.tracks.findIndex((t) => t.id === track.id);
                    const fullQueue =
                      idx > 0
                        ? [track, ...activeMix.tracks.slice(idx + 1), ...activeMix.tracks.slice(0, idx)]
                        : activeMix.tracks;
                    playTrack(track, fullQueue, { materializedShuffle: true });
                    return;
                  }
                  playTrack(track, queue, { materializedShuffle: true });
                }}
                onTogglePlay={togglePlay}
                onToggleFavorite={toggleFavoriteTrack}
                onToggleDislike={toggleDislikeTrack}
                onRefresh={() => fetchHomeSmartPlaylists(true)}
                onClearMix={() => setSelectedHomeMixId(null)}
                onOpenLibrary={() => {
                  setLibrarySubTab('tracks');
                  setSection('library');
                }}
                totalTrackCount={tracks.length}
              />
            );
          })()}
        </div>
      )}

      {/* MOBILE SEGMENTED SWITCH: Mediathek <-> Radio inside Sammlung */}
      {(section === 'library' || section === 'radio') && (
        <div className="md:hidden p-1 rounded-2xl bg-white/[0.06] border border-white/10 grid grid-cols-2 gap-1 font-sans">
          <button
            type="button"
            onClick={() => setSection('library')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              section === 'library'
                ? 'bg-white text-[#0c0618] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Music className={`w-3.5 h-3.5 ${section === 'library' ? 'text-pink-600' : 'text-pink-400'}`} />
            <span>Mediathek</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('radio')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              section === 'radio'
                ? 'bg-white text-[#0c0618] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${section === 'radio' ? 'text-purple-600' : 'text-purple-400'}`} />
            <span>Radio</span>
          </button>
        </div>
      )}

      {/* SECTION: WEBRADIO HEADER (Desktop/Tablet only; Mobile uses segmented switch above) */}
      {section === 'radio' && (
        <div className="hidden sm:flex scratchy-glass-card rounded-2xl p-4 border border-purple-500/30 flex-wrap items-center justify-between gap-3 font-mono">
          <div>
            <h1 className="text-lg font-black uppercase tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-purple-300 to-pink-400">
              📻 Webradio
            </h1>
            <p className="text-[11px] text-slate-400">
              Live-Sender hören &amp; weltweit neue Radiostationen entdecken (Merkzettel &amp; Historie direkt im Player unten)
            </p>
          </div>
        </div>
      )}

      {/* SECTION: LIBRARY UNIFIED TOOLBAR (Clean 2-row layout + collapsible Filter drawer) */}
      {section === 'library' && (() => {
        const activeFilterCount =
          (selectedGenreFilter !== 'Alle' ? 1 : 0) +
          (selectedDecade !== 'Alle' ? 1 : 0) +
          (selectedMoodFilter !== 'Alle' ? 1 : 0) +
          (offlineOnlyFilter ? 1 : 0) +
          (showDislikedHidden ? 1 : 0);

        const resetLibraryFilters = () => {
          setSelectedGenreFilter('Alle');
          setSelectedDecade('Alle');
          setSelectedMoodFilter('Alle');
          setOfflineOnlyFilter(false);
          setShowDislikedHidden(false);
        };

        return (
        <div className="sm:scratchy-glass-card sm:rounded-2xl sm:p-3 space-y-2.5 relative font-sans sm:font-mono sm:border sm:border-purple-500/30">
          {/* Row 1: Sub-Tabs + Compact Tools Icon Menu */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none text-xs font-medium sm:font-bold w-full sm:w-auto">
              {[
                { id: 'tracks' as const, label: 'Titel', count: tracks.length, icon: Music },
                { id: 'playlists' as const, label: 'Playlists', count: playlists.length, icon: ListMusic },
                { id: 'favorites' as const, label: 'Favoriten', count: favorites.length, icon: Heart },
                { id: 'albums' as const, label: 'Alben', count: albumList.length, icon: Disc },
                { id: 'artists' as const, label: 'Künstler', count: artistList.length, icon: UserIcon },
              ].map((t) => {
                const Icon = t.icon;
                const active = librarySubTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setLibrarySubTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full sm:rounded-xl transition whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0c0618] sm:bg-gradient-to-r sm:from-pink-600 sm:to-purple-600 sm:text-white sm:border sm:border-pink-400/80 font-semibold shadow-sm'
                        : 'bg-white/[0.06] sm:bg-[#130b24]/90 border border-white/[0.08] sm:border-purple-500/30 text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                    <span className={`hidden sm:inline text-[10px] tabular-nums ${active ? 'opacity-80' : 'opacity-50'}`}>
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Compact Maintenance Icon Button (Desktop/Tablet) */}
            <div className="hidden sm:block relative flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowToolsDropdown(!showToolsDropdown)}
                className={`p-2 rounded-xl border text-xs transition flex items-center justify-center ${
                  showToolsDropdown
                    ? 'bg-purple-500/30 text-purple-100 border-purple-400/70'
                    : 'bg-purple-500/15 text-purple-300 border-purple-500/35 hover:bg-purple-500/25 hover:text-white'
                }`}
                title="Mediathek-Werkzeuge"
                aria-label="Mediathek-Werkzeuge"
              >
                <Wrench className="w-3.5 h-3.5" />
              </button>

              {showToolsDropdown && (
                <div
                  className="absolute right-0 top-full mt-2 w-56 bg-[#0e071b]/95 backdrop-blur-xl border border-purple-500/50 rounded-2xl p-2 shadow-2xl z-40 space-y-1 animate-fadeIn"
                  onClick={() => setShowToolsDropdown(false)}
                >
                  <button
                    onClick={() => openFamilyHub('health')}
                    className="w-full text-left px-3 py-2 hover:bg-emerald-500/20 rounded-xl text-xs text-emerald-300 font-bold transition"
                  >
                    <span>📊 Mediathek-Gesundheit & Cover</span>
                  </button>
                  <button
                    onClick={() => setShowDuplicateModal(true)}
                    className="w-full text-left px-3 py-2 hover:bg-pink-500/20 rounded-xl text-xs text-rose-200 font-bold transition"
                  >
                    <span>🧹 Dubletten bereinigen</span>
                  </button>
                  <button
                    onClick={handleRescan}
                    disabled={rescanning}
                    className="w-full text-left px-3 py-2 hover:bg-purple-500/20 rounded-xl text-xs text-cyan-200 font-bold transition disabled:opacity-50"
                  >
                    <span>{rescanning ? 'Scanne Mediathek...' : '🔄 Mediathek Rescan'}</span>
                  </button>
                  <button
                    onClick={handleAutoTagGenres}
                    disabled={autoTaggingGenres}
                    className="w-full text-left px-3 py-2 hover:bg-cyan-500/20 rounded-xl text-xs text-cyan-300 font-bold transition disabled:opacity-50"
                  >
                    <span>{autoTaggingGenres ? 'Ergänze Genres...' : '🏷️ Genres auto-erkennen'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Search + (on Tracks tab: Filter toggle button + Sort dropdown) */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400 sm:text-pink-400" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Titel, Künstler oder Album suchen..."
                aria-label="Mediathek durchsuchen"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-white/[0.06] sm:bg-[#0a0512]/90 border border-white/10 sm:border-pink-500/35 rounded-xl pl-9 pr-8 py-2 text-xs font-sans sm:font-mono text-slate-100 placeholder-slate-400 sm:placeholder-slate-500 focus:outline-none focus:border-cyan-400 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Suche leeren"
                  title="Suche leeren"
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-pink-400 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {librarySubTab === 'tracks' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowFiltersPanel((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition flex-shrink-0 ${
                    showFiltersPanel || activeFilterCount > 0
                      ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 shadow-sm'
                      : 'bg-white/5 sm:bg-[#0a0512]/90 border-white/10 sm:border-purple-500/35 text-slate-300 hover:text-white'
                  }`}
                  title="Filter ein-/ausblenden"
                  aria-label="Filter ein-/ausblenden"
                  aria-expanded={showFiltersPanel}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="hidden sm:inline">Filter</span>
                  {activeFilterCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-400/25 text-cyan-100 text-[10px] leading-none font-bold tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                <div
                  className="hidden lg:flex items-center gap-1.5 bg-[#0a0512]/90 border border-cyan-500/35 rounded-xl px-2.5 py-2 text-xs text-cyan-300 flex-shrink-0"
                  title="Weiterhören nach Song-Start in der Mediathek"
                >
                  <Shuffle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <select
                    value={libraryPlayMode}
                    onChange={(e) => setLibraryPlayMode(e.target.value as LibraryPlayMode)}
                    aria-label="Weiterhören-Modus nach Song-Start"
                    className="bg-transparent font-mono text-xs text-slate-100 focus:outline-none cursor-pointer"
                  >
                    {LIBRARY_PLAY_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-slate-900 text-slate-100">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="hidden sm:flex items-center gap-1.5 bg-[#0a0512]/90 border border-pink-500/35 rounded-xl px-2.5 py-2 text-xs text-cyan-300 flex-shrink-0">
                  <ArrowUpDown className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <select
                    value={`${sortBy}_${sortOrder}`}
                    onChange={(e) => handleSortSelection(e.target.value)}
                    className="bg-transparent font-mono text-xs text-slate-100 focus:outline-none cursor-pointer"
                  >
                    <option value="for_you_desc" className="bg-slate-900 text-slate-100">✨ Für dich</option>
                    <option value="random_desc" className="bg-slate-900 text-slate-100">🎲 Zufällig</option>
                    <option value="created_at_desc" className="bg-slate-900 text-slate-100">🕒 Zuletzt hinzugefügt</option>
                    <option value="last_played_desc" className="bg-slate-900 text-slate-100">🕰️ Zuletzt gespielt</option>
                    <option value="favorites_first_desc" className="bg-slate-900 text-slate-100">❤️ Favoriten zuerst</option>
                    <option value="play_count_asc" className="bg-slate-900 text-slate-100">🧭 Unentdeckt / Wenig gehört</option>
                    <option value="play_count_desc" className="bg-slate-900 text-slate-100">🔥 Meistgespielt (ich)</option>
                    <option value="created_at_asc" className="bg-slate-900 text-slate-100">📅 Älteste zuerst</option>
                    <option value="title_asc" className="bg-slate-900 text-slate-100">🔤 Titel (A–Z)</option>
                    <option value="title_desc" className="bg-slate-900 text-slate-100">🔤 Titel (Z–A)</option>
                    <option value="artist_asc" className="bg-slate-900 text-slate-100">👤 Künstler (A–Z)</option>
                    <option value="artist_desc" className="bg-slate-900 text-slate-100">👤 Künstler (Z–A)</option>
                    <option value="album_asc" className="bg-slate-900 text-slate-100">💿 Album (A–Z)</option>
                  </select>
                  {sortBy === 'random' && (
                    <button
                      type="button"
                      onClick={reshuffleLibrary}
                      className="p-1 -mr-1 rounded-lg text-pink-300 hover:text-white hover:bg-pink-500/25 transition"
                      title="Neu mischen"
                      aria-label="Neu mischen"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Active Filter Pills (compact summary when panel is collapsed and filters are active) */}
          {librarySubTab === 'tracks' && activeFilterCount > 0 && !showFiltersPanel && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {selectedGenreFilter !== 'Alle' && (
                <button
                  type="button"
                  onClick={() => setSelectedGenreFilter('Alle')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-purple-500/20 border border-purple-400/50 text-purple-200 hover:bg-purple-500/30 transition"
                >
                  <span>Genre: {selectedGenreFilter}</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              )}
              {selectedDecade !== 'Alle' && (
                <button
                  type="button"
                  onClick={() => setSelectedDecade('Alle')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 transition"
                >
                  <span>{selectedDecade}</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              )}
              {selectedMoodFilter !== 'Alle' && (
                <button
                  type="button"
                  onClick={() => setSelectedMoodFilter('Alle')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-pink-500/20 border border-pink-400/50 text-pink-200 hover:bg-pink-500/30 transition"
                >
                  <span>{selectedMoodFilter}</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              )}
              {offlineOnlyFilter && (
                <button
                  type="button"
                  onClick={() => setOfflineOnlyFilter(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30 transition"
                >
                  <span>Nur Offline</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              )}
              {showDislikedHidden && (
                <button
                  type="button"
                  onClick={() => setShowDislikedHidden(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/20 border border-rose-400/50 text-rose-200 hover:bg-rose-500/30 transition"
                >
                  <span>Inkl. Ausgeblendete ({myDislikedIds.length})</span>
                  <X className="w-3 h-3 opacity-75" />
                </button>
              )}
              <button
                type="button"
                onClick={resetLibraryFilters}
                className="px-2 py-1 text-[11px] text-slate-400 hover:text-white underline underline-offset-2 transition"
              >
                Zurücksetzen
              </button>
            </div>
          )}

          {/* Collapsible Filter Drawer (Desktop & Mobile unified) */}
          {librarySubTab === 'tracks' && showFiltersPanel && (
            <div className="pt-2.5 border-t border-white/10 sm:border-purple-500/25 space-y-3 animate-fadeIn">
              {/* Row A: Genre + (Mobile-only) Sort */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-white/5 sm:bg-[#0a0512]/90 border border-white/10 sm:border-purple-500/35 rounded-xl px-2.5 py-1.5 text-xs text-cyan-300 flex-1 sm:flex-initial min-w-[150px]">
                  <Tag className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Genre</span>
                  <select
                    value={selectedGenreFilter}
                    onChange={(e) => setSelectedGenreFilter(e.target.value)}
                    className="bg-transparent font-sans sm:font-mono text-xs font-semibold sm:font-bold text-cyan-300 focus:outline-none cursor-pointer flex-1"
                  >
                    {['Alle', 'Pop', 'Rock', 'Bluegrass', 'Country', 'Jazz', 'Klassik', 'Schlager', 'Kinderlieder', 'Hip-Hop', 'Metal', 'Electronic', 'Acoustic', 'Folk', 'Unbekannt'].map((gnr) => (
                      <option key={gnr} value={gnr} className="bg-slate-900 text-slate-100">
                        {gnr}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex sm:hidden items-center gap-1.5 bg-white/5 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-cyan-300 flex-1 min-w-[150px]">
                  <ArrowUpDown className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <select
                    value={`${sortBy}_${sortOrder}`}
                    onChange={(e) => handleSortSelection(e.target.value)}
                    className="bg-transparent font-sans text-xs text-slate-100 focus:outline-none cursor-pointer flex-1"
                  >
                    <option value="for_you_desc" className="bg-slate-900 text-slate-100">✨ Für dich</option>
                    <option value="random_desc" className="bg-slate-900 text-slate-100">🎲 Zufällig</option>
                    <option value="created_at_desc" className="bg-slate-900 text-slate-100">🕒 Zuletzt hinzugefügt</option>
                    <option value="last_played_desc" className="bg-slate-900 text-slate-100">🕰️ Zuletzt gespielt</option>
                    <option value="favorites_first_desc" className="bg-slate-900 text-slate-100">❤️ Favoriten zuerst</option>
                    <option value="play_count_asc" className="bg-slate-900 text-slate-100">🧭 Unentdeckt / Wenig gehört</option>
                    <option value="play_count_desc" className="bg-slate-900 text-slate-100">🔥 Meistgespielt (ich)</option>
                    <option value="created_at_asc" className="bg-slate-900 text-slate-100">📅 Älteste zuerst</option>
                    <option value="title_asc" className="bg-slate-900 text-slate-100">🔤 Titel (A–Z)</option>
                    <option value="title_desc" className="bg-slate-900 text-slate-100">🔤 Titel (Z–A)</option>
                    <option value="artist_asc" className="bg-slate-900 text-slate-100">👤 Künstler (A–Z)</option>
                    <option value="artist_desc" className="bg-slate-900 text-slate-100">👤 Künstler (Z–A)</option>
                    <option value="album_asc" className="bg-slate-900 text-slate-100">💿 Album (A–Z)</option>
                  </select>
                  {sortBy === 'random' && (
                    <button
                      type="button"
                      onClick={reshuffleLibrary}
                      className="p-1 -mr-1 rounded-lg text-pink-300 hover:text-white hover:bg-pink-500/25 transition shrink-0"
                      title="Neu mischen"
                      aria-label="Neu mischen"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex lg:hidden items-center gap-1.5 bg-white/5 sm:bg-[#0a0512]/90 border border-white/10 sm:border-cyan-500/35 rounded-xl px-2.5 py-1.5 text-xs text-cyan-300 flex-1 sm:flex-initial min-w-[170px]">
                  <Shuffle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Danach</span>
                  <select
                    value={libraryPlayMode}
                    onChange={(e) => setLibraryPlayMode(e.target.value as LibraryPlayMode)}
                    aria-label="Weiterhören-Modus nach Song-Start"
                    className="bg-transparent font-sans sm:font-mono text-xs text-slate-100 focus:outline-none cursor-pointer flex-1"
                  >
                    {LIBRARY_PLAY_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-slate-900 text-slate-100">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Secondary visibility toggles */}
                {offlineIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOfflineOnlyFilter((v) => !v)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                      offlineOnlyFilter
                        ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                        : 'bg-white/5 sm:bg-slate-950/70 border-white/10 sm:border-slate-800 text-slate-300 hover:text-white'
                    }`}
                    title="Nur lokal gespeicherte Offline-Musik anzeigen"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Offline ({offlineIds.length})</span>
                  </button>
                )}

                {myDislikedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowDislikedHidden((v) => !v)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                      showDislikedHidden
                        ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                        : 'bg-white/5 sm:bg-slate-950/70 border-white/10 sm:border-slate-800 text-slate-400 hover:text-rose-200'
                    }`}
                    title="Von dir ausgeblendete Titel ein-/ausblenden (betrifft nur dein Profil)"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                    <span>Ausgeblendete ({myDislikedIds.length})</span>
                  </button>
                )}
              </div>

              {/* Row B: Jahrzehnt */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mr-1">Jahrzehnt</span>
                {['Alle', '60er', '70er', '80er', '90er', '2000er', '2010er', '2020er'].map((dec) => (
                  <button
                    key={dec}
                    type="button"
                    onClick={() => setSelectedDecade(dec)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border transition whitespace-nowrap ${
                      selectedDecade === dec
                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-[0_0_8px_rgba(0,240,255,0.25)]'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {dec}
                  </button>
                ))}
              </div>

              {/* Row C: Stimmung */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mr-1">Stimmung</span>
                {['Alle', 'Entspannt', 'Melancholisch', 'Groovig', 'Gute Laune', 'Energiegeladen', 'Party & Power'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMoodFilter(m)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border transition whitespace-nowrap ${
                      selectedMoodFilter === m
                        ? 'bg-pink-500/25 border-pink-400 text-pink-200 shadow-[0_0_8px_rgba(255,0,127,0.25)]'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {/* Footer: Reset + Close */}
              <div className="flex items-center justify-between pt-1">
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={resetLibraryFilters}
                    className="text-[11px] text-slate-400 hover:text-pink-300 underline underline-offset-2 transition"
                  >
                    Alle Filter zurücksetzen
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-500">Keine aktiven Filter</span>
                )}
                <button
                  type="button"
                  onClick={() => setShowFiltersPanel(false)}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-[11px] font-semibold transition"
                >
                  Fertig
                </button>
              </div>
            </div>
          )}

        </div>
        );
      })()}

      {/* Tab 1: All Tracks View */}
      {activeTab === 'tracks' && (
        <>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-pink-500"></div>
            </div>
          ) : tracksError && tracks.length === 0 ? (
            <div className="text-center py-12 scratchy-glass-card rounded-2xl space-y-3 border border-rose-500/40">
              <p className="text-rose-200 font-mono font-bold text-xs">{tracksError}</p>
              <button
                type="button"
                onClick={() => fetchTracks(searchQuery)}
                className="px-4 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-bold transition"
              >
                Erneut versuchen
              </button>
            </div>
          ) : tracks.length === 0 && !searchQuery ? (
            <EmptyLibraryOnboarding
              username={user?.username}
              onOpenRadio={() => setSection('radio')}
              onInviteFamily={() => useNavStore.getState().openProfileModal('invites')}
            />
          ) : tracks.length === 0 ? (
            <div className="text-center py-12 scratchy-glass-card rounded-2xl">
              <Music className="w-10 h-10 text-slate-500 mx-auto mb-2" />
              <p className="text-slate-300 font-mono font-bold text-xs">Keine Titel gefunden</p>
              <button
                onClick={handleRescan}
                disabled={rescanning}
                className="mt-3 bg-pink-500/20 border border-pink-500/40 text-pink-300 font-mono text-xs px-3 py-1.5 rounded-lg hover:bg-pink-500/30 transition flex items-center gap-1.5 mx-auto disabled:opacity-50"
              >
                {rescanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{rescanning ? 'Scanne Speicher...' : 'Speicher synchronisieren'}</span>
              </button>
            </div>
          ) : (
            <div className="scratchy-glass-card rounded-2xl overflow-hidden border border-white/10 sm:border-purple-500/30">
              <div className="divide-y divide-white/5 sm:divide-purple-500/20 font-sans sm:font-mono">
                {filteredSortedTracks
                  .slice(0, visibleTrackCount)
                  .map((track) => renderTrackItem(track))}
              </div>
              {filteredSortedTracks.length > visibleTrackCount && (
                <div className="p-3 bg-slate-950/70 border-t border-purple-500/20 flex items-center justify-center gap-2 font-mono">
                  <button
                    type="button"
                    onClick={() => setVisibleTrackCount((c) => c + 80)}
                    className="px-4 py-2 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/40 text-cyan-200 text-xs font-bold transition"
                  >
                    Weitere 80 Titel laden ({filteredSortedTracks.length - visibleTrackCount} übrig)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleTrackCount(filteredSortedTracks.length)}
                    className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold transition"
                  >
                    Alle anzeigen
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Tab: Favorites View */}
      {activeTab === 'favorites' && (
        <>
          {tracks.filter((t) => favorites.includes(t.id)).length === 0 ? (
            <div className="text-center py-12 scratchy-glass-card rounded-2xl">
              <Heart className="w-10 h-10 text-slate-500 mx-auto mb-2" />
              <p className="text-slate-300 font-mono font-bold text-xs">Noch keine Favoriten geherzt (❤️)</p>
            </div>
          ) : (
            <div className="scratchy-glass-card rounded-2xl overflow-hidden border border-white/10 sm:border-purple-500/30">
              <div className="divide-y divide-white/5 sm:divide-purple-500/20 font-sans sm:font-mono">
                {tracks
                  .filter((t) => favorites.includes(t.id))
                  .map((track, _, favList) => (
                    <SwipeableTrackRow
                      key={track.id}
                      onRemove={() => toggleFavoriteTrack(track.id)}
                      removeLabel="Entfernen"
                    >
                      {renderTrackItem(track, libraryPlayMode === 'list' ? favList : undefined)}
                    </SwipeableTrackRow>
                  ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Tab: Smart Recommendations View (Library + External Discovery) */}
      {activeTab === 'recommendations' && (
        <RecommendationsSection
          recommendations={recommendations}
          mode={recMode}
          loading={recLoading}
          isIosNative={isIosNative}
          canImport={false}
          onModeChange={(nextMode) => {
            setRecMode(nextMode);
            fetchRecommendations(nextMode);
          }}
          onRefresh={() => fetchRecommendations(recMode)}
          onPlayLibraryTrack={(trackId) => {
            const found = tracks.find((t) => t.id === trackId);
            if (!found) return;
            const recQueue = recommendations
              .map((r) => (r.track_id ? tracks.find((t) => t.id === r.track_id) : undefined))
              .filter((t): t is Track => Boolean(t));
            playTrack(found, recQueue.length > 0 ? recQueue : [found]);
          }}
          onPlayInApp={(rec) => {
            const q = encodeURIComponent(`${rec.artist || ''} - ${rec.title || ''}`.trim());
            window.open(`https://www.youtube.com/results?search_query=${q}`, '_blank', 'noopener,noreferrer');
          }}
          onDownload={() => {}}
          favoritesSet={favoritesSet}
          onToggleFavoriteTrack={toggleFavoriteTrack}
          onLikeRec={async (rec) => {
            // Taste-Like (👍) only sets TrackLike + RecommendationFeedback — never auto-adds to Favorites (❤️)
            if (rec.source === 'library' && rec.track_id && !likedSet.has(rec.track_id)) {
              toggleLikeTrack(rec.track_id);
            }
            try {
              const res = await axios.post(
                '/api/recommendations/feedback',
                {
                  source: rec.source || 'library',
                  track_id: rec.track_id ?? null,
                  artist: rec.artist || '',
                  title: rec.title || '',
                  action: 'like',
                },
                { withCredentials: true }
              );
              return typeof res.data?.id === 'number' ? res.data.id : null;
            } catch (err) {
              console.error('Failed to save recommendation like:', err);
              return null;
            }
          }}
          onDislikeRec={async (rec) => {
            if (rec.source === 'library' && rec.track_id && !myDislikedSet.has(rec.track_id)) {
              toggleDislikeTrack(rec.track_id);
            }
            try {
              const res = await axios.post(
                '/api/recommendations/feedback',
                {
                  source: rec.source || 'library',
                  track_id: rec.track_id ?? null,
                  artist: rec.artist || '',
                  title: rec.title || '',
                  action: 'dislike',
                },
                { withCredentials: true }
              );
              return typeof res.data?.id === 'number' ? res.data.id : null;
            } catch (err) {
              console.error('Failed to save recommendation dislike:', err);
              return null;
            }
          }}
          onDismissRec={async (rec) => {
            try {
              const res = await axios.post(
                '/api/recommendations/feedback',
                {
                  source: rec.source || 'library',
                  track_id: rec.track_id ?? null,
                  artist: rec.artist || '',
                  title: rec.title || '',
                  action: 'dismiss',
                },
                { withCredentials: true }
              );
              return typeof res.data?.id === 'number' ? res.data.id : null;
            } catch (err) {
              console.error('Failed to save recommendation dismiss:', err);
              return null;
            }
          }}
          onUndoRecFeedback={async (feedbackId, rec, action) => {
            try {
              const qs =
                action === 'dislike'
                  ? '?undo_track_dislike=true'
                  : action === 'like'
                    ? '?undo_track_like=true'
                    : '';
              await axios.delete(`/api/recommendations/feedback/${feedbackId}${qs}`, {
                withCredentials: true,
              });
              if (rec.source === 'library' && rec.track_id) {
                if (action === 'dislike') {
                  setMyDislikedIds((prev) => prev.filter((id) => id !== rec.track_id));
                } else if (action === 'like') {
                  setLikedIds((prev) => prev.filter((id) => id !== rec.track_id));
                }
              }
            } catch (err) {
              console.error('Failed to undo recommendation feedback:', err);
            }
          }}
          onResetDismissed={() => {
            if (typeof window !== 'undefined') {
              try {
                localStorage.removeItem('miamusica_rec_boost_artists_v1');
                localStorage.removeItem('miamusica_rec_mute_artists_v1');
              } catch {
                // ignore
              }
            }
            axios
              .delete('/api/recommendations/feedback', { withCredentials: true })
              .then(() => fetchRecommendations(recMode))
              .catch((err) => console.error('Failed to reset recommendation feedback:', err));
          }}
        />
      )}

      {/* Tab 2: Albums Grid View */}
      {activeTab === 'albums' && (
        <AlbumsView
          albumList={albumList}
          albumCoverProgress={albumCoverProgress}
          fetchingAlbumCovers={fetchingAlbumCovers}
          onFetchAlbumCovers={handleFetchAlbumCovers}
          batchOfflineStatus={batchOfflineStatus}
          offlineIds={offlineIds}
          isPlaying={isPlaying}
          currentTrack={currentTrack}
          onTogglePlay={togglePlay}
          onPlayTrack={playTrack}
          onEditAlbum={setEditingAlbum}
          onBatchOfflineDownload={handleBatchOfflineDownload}
        />
      )}

      {/* Tab 3: Artists View */}
      {activeTab === 'artists' && (
        <ArtistsView
          artistList={artistList}
          artistPhotos={artistPhotos}
          artistPhotoProgress={artistPhotoProgress}
          fetchingArtistPhotos={fetchingArtistPhotos}
          onFetchArtistPhotos={handleFetchArtistPhotos}
          isPlaying={isPlaying}
          currentTrack={currentTrack}
          onTogglePlay={togglePlay}
          onPlayTrack={playTrack}
        />
      )}

      {/* Tab 4: Playlists View */}
      {activeTab === 'playlists' && (
        <PlaylistsView
          playlists={playlists}
          batchOfflineStatus={batchOfflineStatus}
          showPlaylistModal={showPlaylistModal}
          setShowPlaylistModal={setShowPlaylistModal}
          newPlaylistName={newPlaylistName}
          setNewPlaylistName={setNewPlaylistName}
          newPlaylistShared={newPlaylistShared}
          setNewPlaylistShared={setNewPlaylistShared}
          onCreatePlaylist={createPlaylist}
          onPlayPlaylist={handlePlayPlaylist}
          onOfflinePlaylist={handleOfflinePlaylist}
          onTogglePlaylistShare={handleTogglePlaylistShare}
          onRenamePlaylist={handleRenamePlaylist}
          showAddToPlaylistModal={false}
          setShowAddToPlaylistModal={setShowAddToPlaylistModal}
          selectedTrackForPlaylist={selectedTrackForPlaylist}
          onAddTrackToPlaylist={handleAddTrackToPlaylist}
          renderTrackItem={renderTrackItem}
          onPlayTrack={playTrack}
        />
      )}

      {/* Tab 5: Web Radio View */}
      {activeTab === 'radio' && (
        <div className="space-y-4">
          {/* Own 24/7 Synchronized Live Radio Stations (Seed-based Nonstop MP3 Stream) */}
          <CustomLiveRadioSection
            tracks={tracks}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            onPlayTrack={playTrack}
            onTogglePlay={togglePlay}
          />

          {/* Merkzettel / Gemerkte Radio-Songs (Hidden on Mobile when empty for clean Radio UI) */}
          <div className={`${bookmarks.length === 0 ? 'hidden sm:block' : ''} scratchy-glass-card rounded-2xl sm:rounded-xl p-3.5 sm:p-4 space-y-3 font-sans sm:font-mono border border-white/10 sm:border-purple-500/30 sm:shadow-[0_0_15px_rgba(255,0,127,0.15)]`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bookmark className="w-5 h-5 text-pink-400" />
                <h2 className="text-sm font-bold text-slate-100 tracking-wide uppercase">
                  📌 Gemerkte Radio-Songs (Merkzettel)
                </h2>
                <span className="text-xs px-2 py-0.5 bg-pink-500/20 text-pink-300 rounded-full border border-pink-500/40 font-bold">
                  {bookmarks.length}
                </span>
              </div>
              <button
                onClick={fetchBookmarks}
                className="text-xs text-cyan-400 hover:text-cyan-300 transition underline"
              >
                Aktualisieren
              </button>
            </div>

            {bookmarks.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-1">
                Noch keine Songs gemerkt. Klicke im Player unten auf <span className="text-pink-400 font-bold">"📌 Song merken"</span>, während ein Web Radio-Stream läuft.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {bookmarks.map((bm) => {
                  return (
                    <div
                      key={bm.id}
                      className="flex items-center justify-between p-3 bg-slate-900/80 rounded-xl border border-purple-500/30 hover:border-pink-500/60 transition gap-2"
                    >
                      <div className="truncate flex-1">
                        <h4 className="font-bold text-xs text-cyan-300 truncate">{bm.title}</h4>
                        <p className="text-[11px] text-pink-400 truncate">{bm.artist}</p>
                        <p className="text-[9px] text-slate-500 truncate mt-0.5">
                          📻 {bm.station_name} • {new Date(bm.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <a
                          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${bm.artist} - ${bm.title}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded-lg transition text-[10px] font-bold flex items-center gap-1"
                          title="Zuerst online anhören"
                        >
                          <Play className="w-3.5 h-3.5 fill-current text-cyan-300" />
                          <span>Hören</span>
                        </a>
                        <button
                          onClick={() => handleDeleteBookmark(bm.id)}
                          className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-slate-800 rounded-lg transition"
                          title="Vom Merkzettel löschen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {hiddenRadioIds.length > 0 && (
            <div className="flex items-center justify-between scratchy-glass-card rounded-xl p-2.5 px-3.5 text-xs font-mono">
              <span className="text-slate-400 font-bold">
                {hiddenRadioIds.length} Sender ausgeblendet
              </span>
              <button
                onClick={() => setShowHiddenRadios(!showHiddenRadios)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 transition border border-purple-500/40"
              >
                {showHiddenRadios ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{showHiddenRadios ? 'Ausgeblendete verbergen' : 'Ausgeblendete anzeigen'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 font-mono">
            {radioStations
              .filter((st) => showHiddenRadios || !hiddenRadioIds.includes(st.id))
              .map((st) => {
                const isHidden = hiddenRadioIds.includes(st.id);
                return (
                  <div
                    key={st.id}
                    className={`scratchy-glass-card rounded-xl p-3 flex items-center justify-between transition ${
                      isHidden ? 'opacity-40 border-slate-700/50' : 'hover:border-cyan-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 truncate pr-2">
                      <div className="w-10 h-10 bg-cyan-500/20 border border-cyan-400/40 rounded-lg flex items-center justify-center text-cyan-300 flex-shrink-0">
                        <Radio className="w-5 h-5" />
                      </div>
                      <div className="truncate">
                        <h3 className="font-bold text-xs text-slate-100 flex items-center gap-1.5 truncate">
                          <span className="truncate">{st.name}</span>
                          {isHidden && (
                            <span className="text-[9px] bg-pink-950 text-pink-300 border border-pink-500/30 px-1 py-0.2 rounded uppercase font-mono flex-shrink-0">
                              versteckt
                            </span>
                          )}
                        </h3>
                        <p className="text-[10px] text-pink-400 truncate">{st.genre}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        onClick={() => toggleHideRadio(st.id)}
                        className={`p-1.5 rounded-lg transition ${
                          isHidden
                            ? 'text-pink-400 hover:text-cyan-300 hover:bg-pink-500/20'
                            : 'text-slate-500 hover:text-pink-400 hover:bg-slate-800/60'
                        }`}
                        title={isHidden ? 'Sender wieder einblenden' : 'Sender ausblenden'}
                      >
                        {isHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>

                      {(() => {
                        const isRadioPlaying = isPlaying && currentTrack?.id === 999000 + st.id;
                        return (
                          <button
                            onClick={() => (isRadioPlaying ? togglePlay() : playRadio(st))}
                            className="p-2.5 bg-pink-600 hover:bg-pink-500 rounded-full text-white shadow transition"
                            title={isRadioPlaying ? 'Stream stoppen' : 'Stream abspielen'}
                          >
                            {isRadioPlaying ? (
                              <Pause className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Worldwide Radio Discover (40,000+ stations with Country & Genre Filters) */}
          <RadioDiscoverSection
            savedStreamUrls={radioStations.map((r) => r.stream_url)}
            onPlayPreview={(previewTrack) => playTrack(previewTrack, [previewTrack])}
            onStationSaved={fetchRadios}
          />
        </div>
      )}

      <DashboardModals
        tracks={tracks}
        currentTrack={currentTrack}
        radioStations={radioStations}
        favoritesSet={favoritesSet}
        onRefreshTracks={() => fetchTracks(searchQuery)}
        onUpdateTrack={(updated) => setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))}
        onLoadFamilyTips={loadFamilyTips}
        onGoToImport={() => router.push('/import')}
        onToggleFavorite={toggleFavoriteTrack}
        selectedIdentifyTrack={selectedIdentifyTrack}
        setSelectedIdentifyTrack={setSelectedIdentifyTrack}
        showIdentifyModal={showIdentifyModal}
        setShowIdentifyModal={setShowIdentifyModal}
        selectedArtistForStories={selectedArtistForStories}
        selectedTitleForStories={selectedTitleForStories}
        selectedAlbumForStories={selectedAlbumForStories}
        showStoriesModal={showStoriesModal}
        setShowStoriesModal={setShowStoriesModal}
        showDuplicateModal={showDuplicateModal}
        setShowDuplicateModal={setShowDuplicateModal}
        selectedGenreTrack={selectedGenreTrack}
        showGenreModal={showGenreModal}
        setShowGenreModal={setShowGenreModal}
        selectedVideoTrack={selectedVideoTrack}
        showVideoModal={showVideoModal}
        setShowVideoModal={setShowVideoModal}
        showDjModal={showDjModal}
        setShowDjModal={setShowDjModal}
        showExtrasModal={showExtrasModal}
        setShowExtrasModal={setShowExtrasModal}
        showRadioBookmarkModal={showRadioBookmarkModal}
        setShowRadioBookmarkModal={setShowRadioBookmarkModal}
        hubModalTab={hubModalTab}
        closeHubModal={closeHubModal}
        showJukebox={showJukebox}
        setShowJukebox={setShowJukebox}
        organizeTrack={organizeTrack}
        setOrganizeTrack={setOrganizeTrack}
        showAddToPlaylistModal={showAddToPlaylistModal}
        setShowAddToPlaylistModal={setShowAddToPlaylistModal}
        selectedTrackForPlaylist={selectedTrackForPlaylist}
        editingAlbum={editingAlbum}
        setEditingAlbum={setEditingAlbum}
        showIntroModal={showIntroModal}
        closeIntroModal={closeIntroModal}
        showDriveMode={showDriveMode}
        setShowDriveMode={setShowDriveMode}
        showTvKiosk={showTvKiosk}
        setShowTvKiosk={setShowTvKiosk}
      />

      {shareToast && (
        <div className="fixed bottom-24 right-4 z-[220] px-4 py-2.5 rounded-2xl bg-[#0e071b]/95 border border-amber-400/60 text-amber-200 text-xs font-mono font-bold shadow-2xl flex flex-wrap items-center gap-2.5 max-w-md">
          <span>{shareToast}</span>
          {lastShareLink && (
            <button
              type="button"
              onClick={handleNativeShareLink}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold flex-shrink-0 transition"
            >
              💬 1-Tap teilen
            </button>
          )}
        </div>
      )}
    </div>
  );
}
