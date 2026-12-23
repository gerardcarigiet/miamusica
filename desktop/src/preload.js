const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('miamusicaDesktop', {
  isDesktop: true,
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveServerUrl: (url) => ipcRenderer.invoke('save-server-url', url),
  startLocalMode: () => ipcRenderer.invoke('start-local-mode'),
  selectWatchFolder: () => ipcRenderer.invoke('select-watch-folder'),
  syncWatchFolderNow: () => ipcRenderer.invoke('sync-watch-folder-now'),
  detectCD: () => ipcRenderer.invoke('cd-detect'),
  ripAndUploadCD: (payload) => ipcRenderer.invoke('cd-rip-and-upload', payload),
  ejectCD: (mountPath) => ipcRenderer.invoke('cd-eject', mountPath),
  setMacDefaultCdApp: (mode) => ipcRenderer.invoke('set-mac-cd-handler', mode),
  getCdAutoRipMode: () => ipcRenderer.invoke('cd-auto-rip-get'),
  setCdAutoRipMode: (enabled) => ipcRenderer.invoke('cd-auto-rip-set', enabled),
  searchCdMetadata: (query) => ipcRenderer.invoke('cd-search-metadata', query),
  loadCdRelease: (releaseId) => ipcRenderer.invoke('cd-load-release', releaseId),
  onCdRipProgress: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('cd-rip-progress', listener);
    return () => ipcRenderer.removeListener('cd-rip-progress', listener);
  },
  onCdInserted: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('cd-inserted', listener);
    return () => ipcRenderer.removeListener('cd-inserted', listener);
  },
  onCdRemoved: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('cd-removed', listener);
    return () => ipcRenderer.removeListener('cd-removed', listener);
  },

  // #1 Analog LP / Cassette / MiniDisc Recorder
  listAudioInputs: () => ipcRenderer.invoke('analog-list-inputs'),
  startAnalogRecording: (payload) => ipcRenderer.invoke('analog-start', payload),
  stopAnalogRecording: (payload) => ipcRenderer.invoke('analog-stop', payload),
  getAnalogStatus: () => ipcRenderer.invoke('analog-status'),

  // #3 LAN Speaker Casting (DLNA / UPnP / Sonos)
  discoverLanSpeakers: () => ipcRenderer.invoke('lan-discover'),
  castToSpeaker: (payload) => ipcRenderer.invoke('lan-cast', payload),

  // #4 USB-Stick / SD-Card Exporter
  listUsbDrives: () => ipcRenderer.invoke('usb-list-drives'),
  selectUsbFolder: () => ipcRenderer.invoke('usb-select-folder'),
  exportTracksToUsb: (payload) => ipcRenderer.invoke('usb-export', payload),
  onUsbExportProgress: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('usb-export-progress', listener);
    return () => ipcRenderer.removeListener('usb-export-progress', listener);
  },

  // #5 Local CPU Audio FX (Karaoke / Vinyl De-Click)
  pickAudioFileAndRunFx: (mode) => ipcRenderer.invoke('audio-fx-pick-and-run', mode),

  // #6 Floating Mini-Player Widget
  toggleMiniPlayer: () => ipcRenderer.invoke('mini-player-toggle'),

  // 24/7 Display Sleep Blocker (optional)
  getSleepBlockerStatus: () => ipcRenderer.invoke('sleep-blocker-get'),
  setSleepBlocker: (enabled) => ipcRenderer.invoke('sleep-blocker-set', enabled),

});

contextBridge.exposeInMainWorld('miamusicaMini', {
  cmd: (action) => ipcRenderer.send('mini-player-cmd', action),
  onState: (cb) => {
    const listener = (_e, data) => cb(data);
    ipcRenderer.on('mini-player-state', listener);
    return () => ipcRenderer.removeListener('mini-player-state', listener);
  },
});
