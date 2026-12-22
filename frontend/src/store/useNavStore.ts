import { create } from 'zustand';
import { FamilyHubTab } from '@/components/FamilyHubModal';
import type { SkinId } from '@/components/SkinSwitcher';
import type { VisualizerPreset } from '@/lib/visualizerPresets';

export type ProfileModalTab = 'password' | 'family' | 'invites';

export type NavSection = 'discover' | 'library' | 'radio';
export type LibrarySubTab = 'tracks' | 'favorites' | 'albums' | 'artists' | 'playlists';

export type ActiveStageVisual =
  | { kind: 'world'; worldId: SkinId | null }
  | { kind: 'visualizer'; preset: VisualizerPreset }
  | null;

const STAGE_VISUAL_STORAGE_KEY = 'miamusica_stage_visual_v1';

function saveStageVisual(visual: ActiveStageVisual) {
  if (typeof window === 'undefined') return;
  try {
    if (!visual) {
      localStorage.removeItem(STAGE_VISUAL_STORAGE_KEY);
    } else {
      localStorage.setItem(STAGE_VISUAL_STORAGE_KEY, JSON.stringify(visual));
    }
  } catch {
    // ignore storage errors
  }
}

function loadStageVisual(): ActiveStageVisual {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STAGE_VISUAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.kind === 'world') {
      return { kind: 'world', worldId: parsed.worldId ?? null };
    }
    if (parsed && parsed.kind === 'visualizer' && typeof parsed.preset === 'string') {
      return { kind: 'visualizer', preset: parsed.preset as VisualizerPreset };
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

interface NavState {
  section: NavSection;
  librarySubTab: LibrarySubTab;
  hubModalTab: FamilyHubTab | null;
  profileModalTab: ProfileModalTab | null;
  showJukebox: boolean;
  showDriveMode: boolean;
  showTvKiosk: boolean;
  showIntroModal: boolean;
  zenMode: boolean;
  flightMode: boolean;
  showMiaAssistant: boolean;
  showScreensaverMenu: boolean;
  showVisualizer3D: boolean;
  visualizerPreset: VisualizerPreset;
  screensaverWorldOverride: SkinId | null;
  activeStageVisual: ActiveStageVisual;
  deckPlayerVisible: boolean;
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
  setShowIntroModal: (show: boolean) => void;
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
  initStageVisual: () => void;
  setActiveStageVisual: (visual: ActiveStageVisual) => void;
  resetStageVisual: () => void;
  activateStageVisualIfArmed: () => void;
  setDeckPlayerVisible: (visible: boolean) => void;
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
  showIntroModal: false,
  zenMode: false,
  flightMode: false,
  showMiaAssistant: false,
  showScreensaverMenu: false,
  showVisualizer3D: false,
  visualizerPreset: 'auto',
  screensaverWorldOverride: null,
  activeStageVisual: null,
  deckPlayerVisible: false,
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
  setShowIntroModal: (showIntroModal) => set({ showIntroModal }),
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
    set((state) => {
      const resolvedWorld = world === undefined ? state.screensaverWorldOverride : world;
      const nextVisual: ActiveStageVisual = { kind: 'world', worldId: resolvedWorld ?? null };
      saveStageVisual(nextVisual);
      return {
        showScreensaverMenu: false,
        showVisualizer3D: false,
        zenMode: true,
        screensaverWorldOverride: resolvedWorld,
        activeStageVisual: nextVisual,
      };
    }),
  openVisualizer3D: (preset) =>
    set((state) => {
      const resolvedPreset = preset ?? state.visualizerPreset;
      const nextVisual: ActiveStageVisual = { kind: 'visualizer', preset: resolvedPreset };
      saveStageVisual(nextVisual);
      return {
        showScreensaverMenu: false,
        zenMode: false,
        showVisualizer3D: true,
        visualizerPreset: resolvedPreset,
        activeStageVisual: nextVisual,
      };
    }),
  closeScreensaver: () =>
    set({
      zenMode: false,
      showVisualizer3D: false,
      screensaverWorldOverride: null,
    }),
  initStageVisual: () => {
    const saved = loadStageVisual();
    set({ activeStageVisual: saved });
  },
  setActiveStageVisual: (visual) => {
    saveStageVisual(visual);
    set({ activeStageVisual: visual });
  },
  resetStageVisual: () => {
    saveStageVisual(null);
    set({
      activeStageVisual: null,
      zenMode: false,
      showVisualizer3D: false,
      screensaverWorldOverride: null,
    });
  },
  activateStageVisualIfArmed: () =>
    set((state) => {
      const visual = state.activeStageVisual;
      if (!visual) return state;
      if (state.flightMode || state.showDriveMode || state.showJukebox || state.showTvKiosk) {
        return state;
      }
      if (visual.kind === 'world') {
        return {
          showScreensaverMenu: false,
          showVisualizer3D: false,
          zenMode: true,
          screensaverWorldOverride: visual.worldId,
        };
      }
      return {
        showScreensaverMenu: false,
        zenMode: false,
        showVisualizer3D: true,
        visualizerPreset: visual.preset,
      };
    }),
  setDeckPlayerVisible: (deckPlayerVisible) => set({ deckPlayerVisible }),
  triggerMobileSearch: () =>
    set((state) => ({
      section: 'library',
      librarySubTab: 'tracks',
      focusSearchTrigger: state.focusSearchTrigger + 1,
    })),
}));
