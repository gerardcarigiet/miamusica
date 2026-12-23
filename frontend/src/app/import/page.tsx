'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useAuthStore } from '@/store/useAuthStore';
import { useUploadStore } from '@/store/useUploadStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import {
  useImportQueueStore,
  ImportQueueJob,
} from '@/store/useImportQueueStore';
import { isNativeIosApp } from '@/lib/platform';
import DesktopStudioPanel from '@/components/DesktopStudioPanel';
import {
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Folder,
  FileMusic,
  X,
  Disc3,
  RefreshCw,
  CheckSquare,
  Square,
  Sparkles,
  LogOut as EjectIcon,
  Search,
  Play,
  Pause,
  ListMusic,
  Headphones,
  Clock,
  Trash2,
} from 'lucide-react';

const ALLOWED_EXTENSIONS = ['mp3', 'flac', 'm4a', 'wav', 'ogg', 'aiff', 'aif'];

interface QualityProfile {
  format: string;
  is_lossless: boolean;
  bitrate_kbps: number;
  sample_rate: number;
  bits_per_sample?: number;
  score: number;
  label: string;
}

interface LibraryMatch {
  track_id: number;
  title: string;
  artist: string;
  quality: QualityProfile;
}

interface CDTrack {
  track_number: number;
  filename: string;
  source_path: string;
  title: string;
  artist: string;
  duration: number;
  library_match?: LibraryMatch | null;
  selected?: boolean;
}

function isQualityBetterClient(target?: QualityProfile, existing?: QualityProfile): boolean {
  if (!target || !existing) return true;
  if (target.is_lossless && !existing.is_lossless) return true;
  if (!target.is_lossless && existing.is_lossless) return false;
  return target.score - existing.score > 15;
}

function getCdTrackAction(track: CDTrack, target?: QualityProfile): 'new' | 'upgrade' | 'skip' {
  if (!track.library_match) return 'new';
  return isQualityBetterClient(target, track.library_match.quality) ? 'upgrade' : 'skip';
}

interface DetectedDisc {
  volume_name: string;
  mount_path: string;
  discid?: string | null;
  disc_type?: 'audio' | 'data';
  metadata_matched: boolean;
  album: string;
  artist: string;
  year: string;
  genre: string;
  cover_url?: string | null;
  track_count: number;
  tracks: CDTrack[];
}

interface EncoderFormat {
  id: string;
  label: string;
  description: string;
}

interface ActiveImportJob {
  id: string;
  status: string;
  progress: number;
  title?: string;
  artist?: string;
  error?: string;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '--:--';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function isAudioFile(fileName: string): boolean {
  const ext = fileName.split('.').pop()?.toLowerCase();
  return ext ? ALLOWED_EXTENSIONS.includes(ext) : false;
}

export default function ImportPage() {
  const { user, isLoading } = useAuthStore();
  const { playTrack } = usePlayerStore();
  const {
    jobs: allQueueJobs,
    loading: queueLoading,
    fetchJobs: fetchImportQueue,
    deleteJob: deleteImportJob,
    clearFinishedJobs: clearFinishedImportJobs,
  } = useImportQueueStore();
  const [activeTab, setActiveTab] = useState<'file' | 'cd'>('file');
  const [isIosNative, setIsIosNative] = useState(false);

  useEffect(() => {
    setIsIosNative(isNativeIosApp());
  }, []);

  const handlePlayQueueJob = async (job: ImportQueueJob) => {
    if (!job.track_id) return;
    try {
      const res = await axios.get(`/api/tracks/${job.track_id}`, { withCredentials: true });
      if (res.data) {
        playTrack(res.data, [res.data]);
      }
    } catch (err) {
      console.error('Failed to fetch track for immediate playback:', err);
    }
  };

  // Global background File & Folder upload state (persists across navigation!)
  const {
    selectedFiles,
    uploading: fileUploading,
    progress: uploadProgress,
    statusText: uploadStatusText,
    successMessage: fileSuccess,
    errorMessage: fileError,
    addFiles: appendValidFiles,
    removeFile,
    clearSelectedFiles,
    startUpload,
  } = useUploadStore();
  const [localFileNotice, setLocalFileNotice] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Audio-CD import state
  const [cdScanning, setCdScanning] = useState(false);
  const cdHasScannedRef = useRef(false);
  const [cdError, setCdError] = useState('');
  const [cdMessage, setCdMessage] = useState('');
  const [cdIsDocker, setCdIsDocker] = useState(false);
  const [cdFormats, setCdFormats] = useState<EncoderFormat[]>([
    { id: 'm4a', label: 'M4A (AAC 256 kbps)', description: 'Beste Kompatibilität & kleine Dateigrösse' },
    { id: 'flac', label: 'FLAC (Verlustfrei)', description: 'Original-CD-Qualität ohne Qualitätsverlust' },
  ]);
  const [cdFormat, setCdFormat] = useState('m4a');
  const [cdFormatQualities, setCdFormatQualities] = useState<Record<string, QualityProfile>>({});
  const [detectedDisc, setDetectedDisc] = useState<DetectedDisc | null>(null);
  const [cdAlbum, setCdAlbum] = useState('');
  const [cdArtist, setCdArtist] = useState('');
  const [cdGenre, setCdGenre] = useState('Unbekannt');
  const [cdTracks, setCdTracks] = useState<CDTrack[]>([]);
  const [cdRipping, setCdRipping] = useState(false);
  const [cdEjecting, setCdEjecting] = useState(false);
  const [cdJobIds, setCdJobIds] = useState<string[]>([]);
  const [cdJobs, setCdJobs] = useState<ActiveImportJob[]>([]);
  const [cdPlayingPath, setCdPlayingPath] = useState<string | null>(null);
  const cdAudioRef = useRef<HTMLAudioElement | null>(null);
  const [cdAutoEject, setCdAutoEject] = useState(true);
  const [isDesktopApp, setIsDesktopApp] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      if (tab === 'cd' || tab === 'file') {
        setActiveTab(tab);
      }
    }
    const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
    if (bridge?.isDesktop) {
      setIsDesktopApp(true);
      const unsub = bridge.onCdRipProgress?.((data: any) => {
        if (!data) return;
        if (data.stage === 'ripping') {
          setCdMessage(`💿 Rippe lokal (${data.current}/${data.total}): ${data.title} (${data.percent}%)...`);
        } else if (data.stage === 'uploading') {
          setCdMessage(`☁️ Lade hoch (${data.current}/${data.total}): ${data.title} (${data.percent}%)...`);
        }
      });
      return () => {
        if (typeof unsub === 'function') unsub();
      };
    }
  }, []);

  useEffect(() => {
    return () => {
      if (cdAudioRef.current) {
        cdAudioRef.current.pause();
        cdAudioRef.current.src = '';
        cdAudioRef.current = null;
      }
    };
  }, []);

  const handleTogglePlayCdTrack = (sourcePath: string) => {
    if (cdPlayingPath === sourcePath) {
      cdAudioRef.current?.pause();
      setCdPlayingPath(null);
      return;
    }
    const playerState = usePlayerStore.getState();
    if (playerState.isPlaying) {
      playerState.togglePlay();
    }
    if (!cdAudioRef.current) {
      cdAudioRef.current = new Audio();
      cdAudioRef.current.onended = () => setCdPlayingPath(null);
    }
    cdAudioRef.current.src = `/api/import/cd/stream?path=${encodeURIComponent(sourcePath)}`;
    cdAudioRef.current.play().catch((e) => console.error('CD play error:', e));
    setCdPlayingPath(sourcePath);
  };

  const scanForCD = useCallback(async () => {
    cdHasScannedRef.current = true;
    setCdScanning(true);
    setCdError('');
    setCdMessage('');
    try {
      const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
      const data = bridge?.isDesktop
        ? await bridge.detectCD()
        : (await axios.get('/api/import/cd/detect', { withCredentials: true, timeout: 12000 })).data;
      const discs: DetectedDisc[] = data?.discs || [];
      setCdIsDocker(Boolean(data?.is_docker));
      const fmtQualities: Record<string, QualityProfile> = data?.format_qualities || {};
      setCdFormatQualities(fmtQualities);

      let chosenFormat = cdFormat;
      if (data?.encoders?.formats?.length) {
        setCdFormats(data.encoders.formats);
        chosenFormat = data.encoders.formats.some((f: EncoderFormat) => f.id === cdFormat)
          ? cdFormat
          : data.encoders.formats[0].id;
        setCdFormat(chosenFormat);
      }

      if (discs.length > 0) {
        const disc = discs[0];
        const targetQ = fmtQualities[chosenFormat];
        setDetectedDisc(disc);
        setCdAlbum(disc.album || disc.volume_name);
        setCdArtist(disc.artist || 'Unknown Artist');
        setCdGenre(disc.genre || 'Unbekannt');
        setCdTracks(
          disc.tracks.map((t) => ({
            ...t,
            selected: getCdTrackAction(t, targetQ) !== 'skip',
          }))
        );
      } else {
        setDetectedDisc(null);
        setCdTracks([]);
      }
    } catch (err: any) {
      setCdError(err.response?.data?.detail || 'Fehler beim Scannen des CD-Laufwerks.');
    } finally {
      setCdScanning(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'cd' && user && !cdHasScannedRef.current) {
      scanForCD();
    }
  }, [activeTab, user, scanForCD]);

  // Poll active import jobs while CD ripping is in progress
  useEffect(() => {
    if (cdJobIds.length === 0) return;
    let stopped = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      if (stopped) return;
      try {
        const res = await axios.get('/api/import/active', { withCredentials: true });
        const allJobs: ActiveImportJob[] = Array.isArray(res.data) ? res.data : [];
        const tracked = allJobs.filter((j) => cdJobIds.includes(j.id));
        setCdJobs(tracked);

        const stillRunning = tracked.some(
          (j) => j.status === 'pending' || j.status === 'downloading' || j.status === 'processing'
        );
        if (!stillRunning && tracked.length > 0) {
          stopped = true;
          if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
          }
          setCdRipping(false);
          const okCount = tracked.filter((j) => j.status === 'completed').length;
          const skippedCount = tracked.filter((j) => j.status === 'skipped').length;
          const errCount = tracked.filter((j) => j.status === 'error').length;
          if (errCount === 0) {
            const parts = [];
            if (okCount > 0) parts.push(`${okCount} Titel importiert/aktualisiert`);
            if (skippedCount > 0) parts.push(`${skippedCount} übersprungen (bereits in gleicher/besserer Qualität)`);
            setCdMessage(parts.join(' · ') || 'CD-Import abgeschlossen.');
          } else {
            setCdError(`${okCount} importiert, ${skippedCount} übersprungen, ${errCount} fehlgeschlagen.`);
          }
        }
      } catch {
        // ignore transient polling error
      }
    };

    poll();
    intervalId = setInterval(poll, 1500);
    return () => {
      stopped = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [cdJobIds]);

  const handleStartCdRip = async (e: React.FormEvent) => {
    e.preventDefault();
    const selected = cdTracks.filter((t) => t.selected);
    if (selected.length === 0) {
      setCdError('Bitte mindestens einen Titel auswählen.');
      return;
    }

    setCdRipping(true);
    setCdError('');
    setCdMessage('');
    setCdJobs([]);

    try {
      const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
      if (bridge?.isDesktop) {
        setCdMessage(`Desktop-Rip für ${selected.length} Titel gestartet...`);
        const res = await bridge.ripAndUploadCD({
          album: cdAlbum,
          artist: cdArtist,
          genre: cdGenre,
          year: detectedDisc?.year || '',
          cover_url: detectedDisc?.cover_url || null,
          format: cdFormat,
          mount_path: detectedDisc?.mount_path || null,
          auto_eject: cdAutoEject,
          tracks: selected.map((t) => ({
            track_number: t.track_number,
            source_path: t.source_path,
            title: t.title,
            artist: t.artist || cdArtist,
            duration: t.duration,
          })),
        });
        setCdRipping(false);
        if (res?.ok) {
          const parts = [];
          if (res.uploaded > 0) parts.push(`${res.uploaded} Titel direkt gerippt & hochgeladen`);
          if (res.skipped > 0) parts.push(`${res.skipped} übersprungen (bereits vorhanden)`);
          if (res.failed > 0) parts.push(`${res.failed} fehlgeschlagen`);
          setCdMessage(parts.join(' · ') || 'CD-Import abgeschlossen!');
          if (cdAutoEject) {
            setDetectedDisc(null);
            setCdTracks([]);
          }
        } else {
          setCdError(res?.error || 'Desktop CD-Import fehlgeschlagen.');
        }
        return;
      }

      const res = await axios.post(
        '/api/import/cd/rip',
        {
          album: cdAlbum,
          artist: cdArtist,
          genre: cdGenre,
          format: cdFormat,
          cover_url: detectedDisc?.cover_url || null,
          tracks: selected.map((t) => ({
            track_number: t.track_number,
            source_path: t.source_path,
            title: t.title,
            artist: t.artist || cdArtist,
            duration: t.duration,
          })),
        },
        { withCredentials: true }
      );
      const ids: string[] = Array.isArray(res.data?.job_ids) ? res.data.job_ids : [];
      if (ids.length === 0) {
        setCdRipping(false);
        setCdError('CD-Import lieferte keine aktiven Aufträge zurück.');
        return;
      }
      setCdJobIds(ids);
      setCdMessage(`CD-Import für ${selected.length} Titel gestartet...`);
    } catch (err: any) {
      setCdRipping(false);
      setCdError(err.response?.data?.detail || 'CD-Import konnte nicht gestartet werden.');
    }
  };

  const handleEjectCd = async () => {
    setCdEjecting(true);
    setCdError('');
    try {
      const bridge = typeof window !== 'undefined' ? (window as any).miamusicaDesktop : null;
      if (bridge?.isDesktop) {
        const res = await bridge.ejectCD(detectedDisc?.mount_path || null);
        if (res?.ok) {
          setCdMessage(res.message || 'CD wurde ausgeworfen.');
          setDetectedDisc(null);
          setCdTracks([]);
        } else {
          setCdError(res?.error || 'CD konnte nicht ausgeworfen werden.');
        }
        return;
      }
      const res = await axios.post(
        '/api/import/cd/eject',
        { mount_path: detectedDisc?.mount_path || null },
        { withCredentials: true }
      );
      setCdMessage(res.data?.message || 'CD wurde ausgeworfen.');
      setDetectedDisc(null);
      setCdTracks([]);
    } catch (err: any) {
      setCdError(err.response?.data?.detail || 'CD konnte nicht ausgeworfen werden.');
    } finally {
      setCdEjecting(false);
    }
  };

  const toggleAllCdTracks = (checked: boolean) => {
    setCdTracks((prev) => prev.map((t) => ({ ...t, selected: checked })));
  };

  const updateCdTrackField = (index: number, field: 'title' | 'artist' | 'selected', value: string | boolean) => {
    setCdTracks((prev) =>
      prev.map((t, i) => (i === index ? { ...t, [field]: value } : t))
    );
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="text-center py-16 bg-slate-900 border border-slate-800 rounded-xl">
        <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-white mb-1">Anmeldung erforderlich</h2>
        <p className="text-slate-400 text-sm">Bitte melde dich an, um Musik zu importieren.</p>
      </div>
    );
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const count = appendValidFiles(Array.from(e.target.files));
      setLocalFileNotice(count === 0 ? 'Keine unterstützten Audio-Dateien ausgewählt.' : '');
    }
    e.target.value = '';
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const allFiles = Array.from(e.target.files);
      const count = appendValidFiles(allFiles);
      if (count === 0) {
        setLocalFileNotice('Keine unterstützten Audio-Dateien (MP3, FLAC, M4A, WAV, OGG, AIFF) im Ordner oder dessen Unterordnern gefunden.');
      } else {
        setLocalFileNotice('');
      }
    }
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const readAllDirectoryEntries = async (
    dirReader: FileSystemDirectoryReader
  ): Promise<FileSystemEntry[]> => {
    const allEntries: FileSystemEntry[] = [];
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => {
        dirReader.readEntries(
          (entries) => resolve(entries),
          () => resolve([])
        );
      });
      if (batch.length === 0) break;
      allEntries.push(...batch);
    }
    return allEntries;
  };

  const traverseFileTree = async (item: FileSystemEntry): Promise<File[]> => {
    if (item.isFile) {
      return new Promise((resolve) => {
        (item as FileSystemFileEntry).file(
          (file) => {
            if (isAudioFile(file.name)) {
              if (!(file as any).webkitRelativePath && item.fullPath) {
                try {
                  Object.defineProperty(file, 'webkitRelativePath', {
                    value: item.fullPath.replace(/^\//, ''),
                  });
                } catch {
                  // ignore read-only property
                }
              }
              resolve([file]);
            } else {
              resolve([]);
            }
          },
          () => resolve([])
        );
      });
    }
    if (item.isDirectory) {
      const dirReader = (item as FileSystemDirectoryEntry).createReader();
      const entries = await readAllDirectoryEntries(dirReader);
      const collected: File[] = [];
      for (const entry of entries) {
        const subFiles = await traverseFileTree(entry);
        collected.push(...subFiles);
      }
      return collected;
    }
    return [];
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    setLocalFileNotice('');

    const items = e.dataTransfer.items;
    if (!items) return;

    const entryPromises: Promise<File[]>[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry();
      if (entry) {
        entryPromises.push(traverseFileTree(entry));
      }
    }

    const fileArrays = await Promise.all(entryPromises);
    const collectedFiles = fileArrays.flat();

    if (collectedFiles.length === 0) {
      setLocalFileNotice('Keine unterstützten Audio-Dateien (MP3, FLAC, M4A, WAV, OGG, AIFF) in den abgelegten Ordnern/Dateien gefunden.');
    } else {
      appendValidFiles(collectedFiles);
    }
  };

  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalFileNotice('');
    // Runs in global Zustand store — continues smoothly even if you navigate away!
    startUpload();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 font-mono">
      <div className="scratchy-glass-card rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 border border-pink-500/30 bg-gradient-to-r from-[#160a2c]/90 via-[#0e071b]/95 to-[#091524]/90">
        <h1 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300">
          💿 CD & Musik-Import
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Audio-CDs, eigene Dateien & Ordner hochladen – mit automatischem Qualitäts-Upgrade
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-800 gap-x-5 gap-y-2 text-sm font-medium">
        <button
          onClick={() => setActiveTab('file')}
          className={`flex items-center gap-2 pb-2.5 border-b-2 transition ${
            activeTab === 'file'
              ? 'border-sky-500 text-sky-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Upload className="w-4 h-4" />
          <span>Files & Folder Upload</span>
        </button>
        <button
          onClick={() => setActiveTab('cd')}
          className={`flex items-center gap-2 pb-2.5 border-b-2 transition ${
            activeTab === 'cd'
              ? 'border-sky-500 text-sky-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Disc3 className="w-4 h-4" />
          <span>Audio-CD Import</span>
        </button>
      </div>

      {/* Tab 1: File & Folder Upload */}
      {activeTab === 'file' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Dateien oder ganze Ordner (inkl. Unterordner) hochladen</h2>
          <p className="text-xs text-slate-400">
            Wähle einzelne Titel oder ganze Musik-Ordner mit beliebig vielen Unterordnern aus (oder ziehe sie direkt hier rein). Metadaten, Cover & Qualitätsprüfung laufen automatisch.
          </p>

          <form onSubmit={handleFileUpload} className="space-y-4">
            {/* Hidden File Inputs */}
            <input
              type="file"
              ref={fileInputRef}
              multiple
              accept=".mp3,.flac,.m4a,.wav,.ogg,.aiff,.aif"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              type="file"
              ref={folderInputRef}
              // @ts-ignore
              webkitdirectory=""
              directory=""
              multiple
              onChange={handleFolderChange}
              className="hidden"
            />

            {/* Drag & Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-8 text-center bg-slate-950/50 transition ${
                isDragging ? 'border-sky-400 bg-sky-950/20' : 'border-slate-700 hover:border-sky-500'
              }`}
            >
              <Upload className="w-10 h-10 text-sky-400 mx-auto mb-3" />
              <p className="text-sm text-slate-200 font-medium mb-1">
                Dateien oder ganze Ordner & Unterordner hierher ziehen
              </p>
              <p className="text-xs text-slate-400 mb-4">Unterstützte Formate: MP3, FLAC, M4A, WAV, OGG, AIFF (Audio-CD)</p>

              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-lg text-xs font-semibold transition"
                >
                  <FileMusic className="w-4 h-4 text-sky-400" />
                  Dateien wählen
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="flex items-center gap-2 bg-amber-600/90 hover:bg-amber-500 text-white px-4 py-2 rounded-lg text-xs font-semibold transition"
                >
                  <Folder className="w-4 h-4 text-white" />
                  Ordner (inkl. Unterordner) wählen
                </button>
              </div>
            </div>

            {/* Selected File List Preview */}
            {selectedFiles.length > 0 && (
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span>Selected Tracks ({selectedFiles.length})</span>
                  <button
                    type="button"
                    onClick={() => clearSelectedFiles()}
                    className="text-slate-500 hover:text-red-400 text-xs transition"
                  >
                    Clear All
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/60 text-xs text-slate-400">
                  {selectedFiles.map((file, i) => (
                    <div key={i} className="py-1.5 flex items-center justify-between group">
                      <span className="truncate max-w-md text-slate-200">
                        {(file as any).webkitRelativePath || file.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-500 font-mono">
                          {(file.size / (1024 * 1024)).toFixed(2)} MB
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFile(i)}
                          className="text-slate-600 hover:text-red-400 p-0.5 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Upload Progress Bar */}
            {fileUploading && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span className="truncate max-w-[80%]">{uploadStatusText || 'Uploading & extracting tags...'}</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-sky-500 h-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  ></div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={selectedFiles.length === 0 || fileUploading}
              className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg flex items-center justify-center gap-2 transition"
            >
              {fileUploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processing {selectedFiles.length} File(s)...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Upload {selectedFiles.length} Selected File(s)</span>
                </>
              )}
            </button>
          </form>

          {fileSuccess && (
            <div className="flex items-center gap-2 p-3 bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm rounded-lg">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
              <span>{fileSuccess}</span>
            </div>
          )}

          {(fileError || localFileNotice) && (
            <div className="flex items-center gap-2 p-3 bg-rose-950/50 border border-rose-800 text-rose-300 text-sm rounded-lg">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span className="whitespace-pre-line text-xs font-mono">{fileError || localFileNotice}</span>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Direct Audio-CD Import */}
      {activeTab === 'cd' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                <Disc3 className={`w-5 h-5 text-sky-400 ${cdRipping ? 'animate-spin' : ''}`} />
                <span>Direkt-Import ab Audio- &amp; MP3-CD</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Erkennt eingelegte Audio-CDs (mit MusicBrainz-Abgleich) sowie MP3-/Daten-CDs automatisch und importiert sie direkt in deine Mediathek.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={scanForCD}
                disabled={cdScanning || cdRipping}
                className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white px-3 py-2 rounded-lg text-xs font-semibold transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${cdScanning ? 'animate-spin' : ''}`} />
                <span>{cdScanning ? 'Scanne...' : 'Nach CD suchen'}</span>
              </button>
              {detectedDisc && (
                <button
                  type="button"
                  onClick={handleEjectCd}
                  disabled={cdEjecting || cdRipping}
                  className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 px-3 py-2 rounded-lg text-xs font-semibold transition"
                  title="CD auswerfen"
                >
                  <EjectIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span>Auswerfen</span>
                </button>
              )}
            </div>
          </div>

          {isDesktopApp && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs">
              <span className="text-emerald-300 font-bold">
                🖥️ Desktop-Modus aktiv · Direktzugriff auf dein lokales CD-Laufwerk → Cloud-Upload
              </span>
              <label className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cdAutoEject}
                  onChange={(e) => setCdAutoEject(e.target.checked)}
                  className="accent-emerald-400"
                />
                <span>CD nach Rip automatisch auswerfen (Stapelmodus)</span>
              </label>
            </div>
          )}

          {cdScanning && !detectedDisc && (
            <div className="flex items-center justify-center gap-3 py-12 text-slate-400 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
              <span>Suche nach eingelegter Audio-CD und lese Titelverzeichnis...</span>
            </div>
          )}

          {!cdScanning && !detectedDisc && (
            <div className="border border-dashed border-slate-700 rounded-xl p-8 text-center bg-slate-950/50 space-y-3">
              <Disc3 className="w-12 h-12 text-slate-500 mx-auto" />
              <div>
                <p className="text-sm font-medium text-slate-200">Keine Audio- oder MP3-CD im Laufwerk gefunden</p>
                <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                  {cdIsDocker
                    ? 'MiaMusica läuft im Server-/Docker-Modus ohne direkten Zugriff auf dein lokales CD-Laufwerk. Du kannst die Dateien deiner CD aber direkt über den Datei-Upload importieren.'
                    : 'Lege eine Audio- oder MP3-/Daten-CD in dein angeschlossenes CD-Laufwerk ein, warte kurz bis sie im Finder erscheint und klicke auf „Nach CD suchen“.'}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={scanForCD}
                  className="flex items-center gap-1.5 bg-sky-600 hover:bg-sky-500 text-white px-4 py-2 rounded-lg text-xs font-semibold transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Erneut scannen</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('file')}
                  className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2 rounded-lg text-xs font-semibold transition"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>CD-Dateien (.aiff) direkt hochladen</span>
                </button>
              </div>
            </div>
          )}

          {detectedDisc && (
            <form onSubmit={handleStartCdRip} className="space-y-5">
              {/* Album Header & Metadata */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row gap-4">
                <div className="w-28 h-28 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden flex-shrink-0">
                  {detectedDisc.cover_url ? (
                    <img
                      src={detectedDisc.cover_url}
                      alt={cdAlbum}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Disc3 className="w-12 h-12 text-sky-400/70" />
                  )}
                </div>

                <div className="flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono text-slate-400">
                      Laufwerk: <strong className="text-slate-200">{detectedDisc.volume_name}</strong> ({detectedDisc.track_count} Titel)
                    </span>
                    {detectedDisc.disc_type === 'data' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-950/70 border border-sky-700/60 text-sky-300 text-[11px]">
                        MP3-/Daten-CD · Direkt-Upload (ID3-Tags bleiben erhalten)
                      </span>
                    ) : detectedDisc.metadata_matched ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-[11px]">
                        <Sparkles className="w-3 h-3" />
                        MusicBrainz erkannt
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px]">
                        Metadaten manuell anpassbar
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Album</label>
                      <input
                        type="text"
                        value={cdAlbum}
                        onChange={(e) => setCdAlbum(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Album-Künstler</label>
                      <input
                        type="text"
                        value={cdArtist}
                        onChange={(e) => setCdArtist(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Genre</label>
                      <input
                        type="text"
                        value={cdGenre}
                        onChange={(e) => setCdGenre(e.target.value)}
                        placeholder="z. B. Pop, Rock, Jazz..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Audio-Format</label>
                      <select
                        value={cdFormat}
                        onChange={(e) => {
                          const nextFmt = e.target.value;
                          setCdFormat(nextFmt);
                          const nextQ = cdFormatQualities[nextFmt];
                          setCdTracks((prev) =>
                            prev.map((t) => ({
                              ...t,
                              selected: getCdTrackAction(t, nextQ) !== 'skip',
                            }))
                          );
                        }}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-sky-500"
                      >
                        {cdFormats.map((fmt) => (
                          <option key={fmt.id} value={fmt.id}>
                            {fmt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Track Selection & Title Editor */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-900/60 text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleAllCdTracks(cdTracks.some((t) => !t.selected))}
                      className="flex items-center gap-1.5 text-slate-300 hover:text-white font-medium"
                    >
                      {cdTracks.every((t) => t.selected) ? (
                        <CheckSquare className="w-4 h-4 text-sky-400" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500" />
                      )}
                      <span>Alle auswählen</span>
                    </button>
                    <span className="text-slate-400">
                      ({cdTracks.filter((t) => t.selected).length} von {cdTracks.length} ausgewählt)
                    </span>
                  </div>
                  <span className="text-slate-500 hidden sm:inline">Titel & Künstler vor dem Import bearbeitbar</span>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/70">
                  {cdTracks.map((track, idx) => {
                    const action = getCdTrackAction(track, cdFormatQualities[cdFormat]);
                    return (
                      <div
                        key={track.source_path}
                        className={`px-4 py-2 flex items-center gap-3 text-xs transition ${
                          track.selected ? 'bg-slate-950' : 'bg-slate-950/40 opacity-60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => updateCdTrackField(idx, 'selected', !track.selected)}
                          className="text-sky-400 flex-shrink-0"
                        >
                          {track.selected ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-600" />
                          )}
                        </button>
                        <span className="w-6 text-right font-mono text-slate-500 flex-shrink-0">
                          {track.track_number.toString().padStart(2, '0')}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleTogglePlayCdTrack(track.source_path)}
                          className={`p-1.5 rounded-lg border transition flex-shrink-0 ${
                            cdPlayingPath === track.source_path
                              ? 'bg-pink-600 border-pink-400 text-white'
                              : 'bg-slate-900 border-slate-700 hover:border-cyan-400 text-cyan-300'
                          }`}
                          title={cdPlayingPath === track.source_path ? 'Pause' : 'Direkt ab CD anhören'}
                        >
                          {cdPlayingPath === track.source_path ? (
                            <Pause className="w-3 h-3 fill-current" />
                          ) : (
                            <Play className="w-3 h-3 fill-current" />
                          )}
                        </button>
                        <input
                          type="text"
                          value={track.title}
                          onChange={(e) => updateCdTrackField(idx, 'title', e.target.value)}
                          className="flex-1 min-w-0 bg-slate-900/80 border border-slate-800 focus:border-sky-500 rounded px-2.5 py-1 text-slate-100 focus:outline-none"
                          placeholder={`Track ${track.track_number}`}
                        />
                        <input
                          type="text"
                          value={track.artist}
                          onChange={(e) => updateCdTrackField(idx, 'artist', e.target.value)}
                          className="w-32 sm:w-40 bg-slate-900/80 border border-slate-800 focus:border-sky-500 rounded px-2.5 py-1 text-slate-300 focus:outline-none hidden md:block"
                          placeholder={cdArtist || 'Künstler'}
                        />
                        {action === 'upgrade' && track.library_match && (
                          <span
                            title={`Vorhanden als ${track.library_match.quality.label} – wird durch bessere Qualität ersetzt`}
                            className="px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-600/50 text-amber-300 text-[10px] font-semibold flex-shrink-0 whitespace-nowrap"
                          >
                            ⬆️ Upgrade ({track.library_match.quality.format.toUpperCase()} {track.library_match.quality.bitrate_kbps > 0 ? `${track.library_match.quality.bitrate_kbps}k` : ''})
                          </span>
                        )}
                        {action === 'skip' && track.library_match && (
                          <span
                            title={`Bereits in Mediathek als ${track.library_match.quality.label}`}
                            className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-[10px] font-semibold flex-shrink-0 whitespace-nowrap"
                          >
                            ⏭️ Vorhanden ({track.library_match.quality.label})
                          </span>
                        )}
                        <span className="w-12 text-right font-mono text-slate-400 flex-shrink-0">
                          {formatDuration(track.duration)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Ripping Progress */}
              {cdJobs.length > 0 && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                    <span>CD-Import Fortschritt</span>
                    <span>
                      {cdJobs.filter((j) => j.status === 'completed' || j.status === 'skipped').length} / {cdJobs.length} fertig
                    </span>
                  </div>
                  <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-sky-500 h-full transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (cdJobs.reduce((acc, j) => acc + (j.progress || 0), 0) / (cdJobs.length * 100)) * 100
                        )}%`,
                      }}
                    ></div>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1 text-xs">
                    {cdJobs.map((job) => (
                      <div key={job.id} className="flex items-center justify-between gap-2 text-slate-300">
                        <span className="truncate">{job.title || 'Track'}</span>
                        <span
                          className={`font-mono text-[11px] flex-shrink-0 ${
                            job.status === 'completed'
                              ? 'text-emerald-400'
                              : job.status === 'skipped'
                              ? 'text-amber-300'
                              : job.status === 'error'
                              ? 'text-rose-400'
                              : 'text-sky-400'
                          }`}
                        >
                          {job.status === 'completed'
                            ? '✓ Fertig'
                            : job.status === 'skipped'
                            ? `⏭️ ${job.error || 'Übersprungen'}`
                            : job.status === 'error'
                            ? `✕ ${job.error || 'Fehler'}`
                            : `${job.progress}%`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={cdRipping || cdTracks.filter((t) => t.selected).length === 0}
                className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg flex items-center justify-center gap-2 transition"
              >
                {cdRipping ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>CD wird importiert...</span>
                  </>
                ) : (
                  <>
                    <Disc3 className="w-4 h-4" />
                    <span>
                      {cdTracks.filter((t) => t.selected).length} Titel von CD importieren ({cdFormat.toUpperCase()})
                    </span>
                  </>
                )}
              </button>
            </form>
          )}

          {cdMessage && (
            <div className="flex items-center gap-2 p-3 bg-emerald-950/50 border border-emerald-800 text-emerald-300 text-sm rounded-lg">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
              <span>{cdMessage}</span>
            </div>
          )}

          {cdError && (
            <div className="flex items-center gap-2 p-3 bg-rose-950/50 border border-rose-800 text-rose-300 text-sm rounded-lg">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{cdError}</span>
            </div>
          )}
        </div>
      )}

      {/* Desktop-Exclusive Studio Superpowers (LP Digitizer, USB Export, Karaoke/LP FX, LAN Cast, Mini-Player) */}
      <div id="desktop-studio">
        <DesktopStudioPanel />
      </div>
    </div>
  );
}
