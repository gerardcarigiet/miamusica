import { create } from 'zustand';
import { FamilyHubTab } from '@/components/FamilyHubModal';
import type { SkinId } from '@/components/SkinSwitcher';
import type { VisualizerPreset } from '@/lib/visualizerPresets';

export type ProfileModalTab = 'password' | 'family' | 'invites';

export type NavSection = 'discover' | 'library' | 'radio';
export type LibrarySubTab = 'tracks' | 'favorites' | 'albums' | 'artists' | 'playlists';

interface NavState {
  section: NavSection;
  librarySubTab: LibrarySubTab;
  hubModalTab: FamilyHubTab | null;
  profileModalTab: ProfileModalTab | null;
  showJukebox: boolean;
  showDriveMode: boolean;
  showTvKiosk: boolean;
  zenMode: boolean;
  flightMode: boolean;
  showMiaAssistant: boolean;
  showScreensaverMenu: boolean;
  showVisualizer3D: boolean;
  visualizerPreset: VisualizerPreset;
  screensaverWorldOverride: SkinId | null;
  focusSearchTrigger: number;
  setSection: (section: NavSection) => void;
  setLibrarySubTab: (tab: LibrarySubTab) => void;
  navigateToLibrary: (tab?: LibrarySubTab) => void;
  openHubModal: (tab: FamilyHubTab) => void;
  closeHubModal: () => void;
  openProfileModal: (tab?: ProfileModalTab) => void;
  closeProfileModal: () => void;
  setShowJukebox: (show: boolean) => void;
  setShowDriveMode: (show: boolean) => void;
  setShowTvKiosk: (show: boolean) => void;
  setZenMode: (zen: boolean) => void;
  setFlightMode: (flight: boolean) => void;
  setShowMiaAssistant: (show: boolean) => void;
  setShowScreensaverMenu: (show: boolean) => void;
  setShowVisualizer3D: (show: boolean) => void;
  setVisualizerPreset: (preset: VisualizerPreset) => void;
  setScreensaverWorldOverride: (world: SkinId | null) => void;
  openZenScreensaver: (world?: SkinId | null) => void;
  openVisualizer3D: (preset?: VisualizerPreset) => void;
  closeScreensaver: () => void;
  triggerMobileSearch: () => void;
}

export const useNavStore = create<NavState>((set) => ({
  section: 'discover',
  librarySubTab: 'tracks',
  hubModalTab: null,
  profileModalTab: null,
  showJukebox: false,
  showDriveMode: false,
  showTvKiosk: false,
  zenMode: false,
  flightMode: false,
  showMiaAssistant: false,
  showScreensaverMenu: false,
  showVisualizer3D: false,
  visualizerPreset: 'auto',
  screensaverWorldOverride: null,
  focusSearchTrigger: 0,
  setSection: (section) => set({ section }),
  openProfileModal: (tab = 'password') => set({ profileModalTab: tab }),
  closeProfileModal: () => set({ profileModalTab: null }),
  setLibrarySubTab: (librarySubTab) => set({ librarySubTab }),
  navigateToLibrary: (tab) =>
    set((state) => ({
      section: 'library',
      librarySubTab: tab ?? state.librarySubTab,
    })),
  openHubModal: (tab) => set({ hubModalTab: tab }),
  closeHubModal: () => set({ hubModalTab: null }),
  setShowJukebox: (showJukebox) => set({ showJukebox }),
  setShowDriveMode: (showDriveMode) => set({ showDriveMode }),
  setShowTvKiosk: (showTvKiosk) => set({ showTvKiosk }),
  setZenMode: (zenMode) =>
    set((state) => ({
      zenMode,
      showVisualizer3D: zenMode ? false : state.showVisualizer3D,
      screensaverWorldOverride: zenMode ? state.screensaverWorldOverride : null,
    })),
  setFlightMode: (flightMode) => set({ flightMode }),
  setShowMiaAssistant: (showMiaAssistant) => set({ showMiaAssistant }),
  setShowScreensaverMenu: (showScreensaverMenu) => set({ showScreensaverMenu }),
  setShowVisualizer3D: (showVisualizer3D) =>
    set((state) => ({
      showVisualizer3D,
      zenMode: showVisualizer3D ? false : state.zenMode,
    })),
  setVisualizerPreset: (visualizerPreset) => set({ visualizerPreset }),
  setScreensaverWorldOverride: (screensaverWorldOverride) => set({ screensaverWorldOverride }),
  openZenScreensaver: (world) =>
    set((state) => ({
      showScreensaverMenu: false,
      showVisualizer3D: false,
      zenMode: true,
      screensaverWorldOverride: world === undefined ? state.screensaverWorldOverride : world,
    })),
  openVisualizer3D: (preset) =>
    set((state) => ({
      showScreensaverMenu: false,
      zenMode: false,
      showVisualizer3D: true,
      visualizerPreset: preset ?? state.visualizerPreset,
    })),
  closeScreensaver: () =>
    set({
      zenMode: false,
      showVisualizer3D: false,
      screensaverWorldOverride: null,
    }),
  triggerMobileSearch: () =>
    set((state) => ({
      section: 'library',
      librarySubTab: 'tracks',
      focusSearchTrigger: state.focusSearchTrigger + 1,
    })),
}));
