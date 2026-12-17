'use client';

import React from 'react';
import { Track } from '@/types';
import { usePlayerStore } from '@/store/usePlayerStore';
import TrackIdentifyModal from '@/components/TrackIdentifyModal';
import { ArtistStoriesModal } from '@/components/ArtistStoriesModal';
import { DuplicateCleanerModal } from '@/components/DuplicateCleanerModal';
import { GenreEditModal } from '@/components/GenreEditModal';
import { VideoPlayerModal } from '@/components/VideoPlayerModal';
import DjSettingsModal from '@/components/DjSettingsModal';
import PlayerExtrasModal from '@/components/PlayerExtrasModal';
import RadioBookmarkModal from '@/components/RadioBookmarkModal';
import FamilyHubModal, { FamilyHubTab } from '@/components/FamilyHubModal';
import JukeboxModal from '@/components/JukeboxModal';
import TrackOrganizeModal from '@/components/TrackOrganizeModal';
import AddToPlaylistModal from '@/components/AddToPlaylistModal';
import { AlbumBulkEditPayload } from '@/components/views/AlbumsView';
import AlbumBulkEditModal from '@/components/views/AlbumBulkEditModal';
import OnboardingIntroModal from '@/components/views/OnboardingIntroModal';
import DriveModeModal from '@/components/DriveModeModal';
import TvKioskModal from '@/components/TvKioskModal';

export interface DashboardModalsProps {
  tracks: Track[];
  currentTrack: Track | null;
  radioStations: Array<{ id: number; name: string; stream_url: string; genre: string; logo_url?: string }>;
  favoritesSet: Set<number>;
  onRefreshTracks: () => void;
  onUpdateTrack: (updated: Track) => void;
  onLoadFamilyTips: () => void;
  onGoToImport: () => void;
  onToggleFavorite: (trackId: number) => void | Promise<void>;

  selectedIdentifyTrack: Track | null;
  setSelectedIdentifyTrack: (track: Track | null) => void;
  showIdentifyModal: boolean;
  setShowIdentifyModal: (open: boolean) => void;

  selectedArtistForStories: string | null;
  selectedTitleForStories: string | null;
  selectedAlbumForStories: string | null;
  showStoriesModal: boolean;
  setShowStoriesModal: (open: boolean) => void;

  showDuplicateModal: boolean;
  setShowDuplicateModal: (open: boolean) => void;

  selectedGenreTrack: Track | null;
  showGenreModal: boolean;
  setShowGenreModal: (open: boolean) => void;

  selectedVideoTrack: Track | null;
  showVideoModal: boolean;
  setShowVideoModal: (open: boolean) => void;

  showDjModal: boolean;
  setShowDjModal: (open: boolean) => void;

  showExtrasModal: boolean;
  setShowExtrasModal: (open: boolean) => void;

  showRadioBookmarkModal: boolean;
  setShowRadioBookmarkModal: (open: boolean) => void;

  hubModalTab: FamilyHubTab | null;
  closeHubModal: () => void;

  showJukebox: boolean;
  setShowJukebox: (open: boolean) => void;

  organizeTrack: Track | null;
  setOrganizeTrack: (track: Track | null) => void;

  showAddToPlaylistModal: boolean;
  setShowAddToPlaylistModal: (open: boolean) => void;
  selectedTrackForPlaylist: Track | null;

  editingAlbum: AlbumBulkEditPayload | null;
  setEditingAlbum: (payload: AlbumBulkEditPayload | null) => void;

  showIntroModal: boolean;
  closeIntroModal: () => void;

  showDriveMode: boolean;
  setShowDriveMode: (open: boolean) => void;

  showTvKiosk: boolean;
  setShowTvKiosk: (open: boolean) => void;
}

export default function DashboardModals(props: DashboardModalsProps) {
  const { currentTrack, radioStations } = props;
  const isRadioTrack = Boolean(
    currentTrack && (currentTrack.album === 'Web Radio' || currentTrack.id >= 999000)
  );

  return (
    <>
      <TrackIdentifyModal
        track={props.selectedIdentifyTrack}
        isOpen={props.showIdentifyModal}
        onClose={() => props.setShowIdentifyModal(false)}
        onAccepted={props.onRefreshTracks}
      />

      <ArtistStoriesModal
        artistName={props.selectedArtistForStories}
        trackTitle={props.selectedTitleForStories}
        albumName={props.selectedAlbumForStories}
        isOpen={props.showStoriesModal}
        onClose={() => props.setShowStoriesModal(false)}
      />

      <DuplicateCleanerModal
        isOpen={props.showDuplicateModal}
        onClose={() => props.setShowDuplicateModal(false)}
        onCleaned={props.onRefreshTracks}
      />

      <GenreEditModal
        track={props.selectedGenreTrack}
        isOpen={props.showGenreModal}
        onClose={() => props.setShowGenreModal(false)}
        onUpdated={props.onUpdateTrack}
      />

      <VideoPlayerModal
        track={props.selectedVideoTrack}
        isOpen={props.showVideoModal}
        onClose={() => props.setShowVideoModal(false)}
      />

      <DjSettingsModal
        isOpen={props.showDjModal}
        onClose={() => props.setShowDjModal(false)}
      />

      <PlayerExtrasModal
        isOpen={props.showExtrasModal}
        onClose={() => props.setShowExtrasModal(false)}
        onOpenBookmark={() => props.setShowRadioBookmarkModal(true)}
        onOpenDj={() => props.setShowDjModal(true)}
        onOpen3D={() => usePlayerStore.getState().setShowVisualizer3D(true)}
        onOpenIdentify={() => {
          if (currentTrack) {
            props.setSelectedIdentifyTrack(currentTrack);
            props.setShowIdentifyModal(true);
          }
        }}
      />

      <RadioBookmarkModal
        isOpen={props.showRadioBookmarkModal}
        onClose={() => props.setShowRadioBookmarkModal(false)}
        stations={radioStations}
        stationName={
          isRadioTrack && currentTrack
            ? currentTrack.title
            : radioStations[0]?.name || 'Radio SRF 3'
        }
        initialTitle={isRadioTrack ? '' : currentTrack?.title || ''}
        initialArtist={isRadioTrack ? '' : currentTrack?.artist || ''}
      />

      <FamilyHubModal
        isOpen={props.hubModalTab !== null}
        initialTab={props.hubModalTab || 'smart'}
        onClose={props.closeHubModal}
      />

      <JukeboxModal
        isOpen={props.showJukebox}
        onClose={() => props.setShowJukebox(false)}
        tracks={props.tracks}
      />

      <TrackOrganizeModal
        isOpen={props.organizeTrack !== null}
        track={props.organizeTrack}
        onClose={() => {
          props.setOrganizeTrack(null);
          props.onLoadFamilyTips();
        }}
        onUpdated={props.onUpdateTrack}
      />

      <AddToPlaylistModal
        isOpen={props.showAddToPlaylistModal && props.selectedTrackForPlaylist !== null}
        track={props.selectedTrackForPlaylist}
        onClose={() => props.setShowAddToPlaylistModal(false)}
      />

      <AlbumBulkEditModal
        editingAlbum={props.editingAlbum}
        onChange={props.setEditingAlbum}
        onSaved={props.onRefreshTracks}
      />

      <OnboardingIntroModal
        open={props.showIntroModal}
        onClose={props.closeIntroModal}
        onGoToImport={props.onGoToImport}
        onOpenJukebox={() => props.setShowJukebox(true)}
      />

      <DriveModeModal
        isOpen={props.showDriveMode}
        onClose={() => props.setShowDriveMode(false)}
        isFavorite={Boolean(currentTrack && props.favoritesSet.has(currentTrack.id))}
        onToggleFavorite={props.onToggleFavorite}
      />

      <TvKioskModal
        isOpen={props.showTvKiosk}
        onClose={() => props.setShowTvKiosk(false)}
      />
    </>
  );
}
