'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Disc3,
  HardDrive,
  Loader2,
  Mic,
  Radio,
  Sparkles,
  Square,
  Tv,
  Wand2,
  ListMusic,
  ExternalLink,
  CheckCircle2,
  Plus,
  X,
  Download,
} from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useImportQueueStore } from '@/store/useImportQueueStore';

interface DesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  listAudioInputs?: () => Promise<{ id: string; name: string }[]>;
  startAnalogRecording?: (p: any) => Promise<{ ok: boolean; error?: string }>;
  stopAnalogRecording?: (p: any) => Promise<{ ok: boolean; tracksCreated?: number; uploaded?: number; error?: string }>;
  getAnalogStatus?: () => Promise<{ recording: boolean; elapsedSec?: number; albumName?: string }>;
  listUsbDrives?: () => Promise<{ name: string; path: string }[]>;
  selectUsbFolder?: () => Promise<{ ok: boolean; path?: string }>;
  exportTracksToUsb?: (p: any) => Promise<{ ok: boolean; exported?: number; failed?: number; destDir?: string; error?: string }>;
  onUsbExportProgress?: (cb: (d: { current: number; total: number; title: string }) => void) => () => void;
  pickAudioFileAndRunFx?: (mode: 'karaoke' | 'vinyl_restore') => Promise<{ ok: boolean; outPath?: string; uploaded?: boolean; canceled?: boolean; error?: string }>;
  discoverLanSpeakers?: () => Promise<{ id: string; name: string; model: string; host: string; controlUrl: string }[]>;
  castToSpeaker?: (p: any) => Promise<{ ok: boolean; error?: string }>;
  // #6 Floating Mini-Player Widget
  toggleMiniPlayer?: () => Promise<{ open: boolean }>;
}

export default function DesktopStudioPanel() {
  const [bridge, setBridge] = useState<DesktopBridge | null>(null);
  const { currentTrack } = usePlayerStore();

  // #1 Analog LP / Cassette / MiniDisc
  const [inputs, setInputs] = useState<{ id: string; name: string }[]>([]);
  const [selectedInput, setSelectedInput] = useState('');
  const [analogAlbum, setAnalogAlbum] = useState('Meine LP-Aufnahme');
  const [analogArtist, setAnalogArtist] = useState('');
  const [denoiseLp, setDenoiseLp] = useState(true);
  const [autoSplit, setAutoSplit] = useState(true);
  const [recording, setRecording] = useState(false);
  const [analogMsg, setAnalogMsg] = useState('');

  // #4 USB Export
  const [drives, setDrives] = useState<{ name: string; path: string }[]>([]);
  const [usbTarget, setUsbTarget] = useState('');
  const [playlists, setPlaylists] = useState<{ id: number; name: string; track_count: number }[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [usbExporting, setUsbExporting] = useState(false);
  const [usbMsg, setUsbMsg] = useState('');

  // #5 Local CPU FX
  const [fxRunning, setFxRunning] = useState<string | null>(null);
  const [fxMsg, setFxMsg] = useState('');

  // #3 LAN Cast
  const [speakers, setSpeakers] = useState<{ id: string; name: string; model: string; host: string; controlUrl: string }[]>([]);
  const [scanningLan, setScanningLan] = useState(false);
  const [lanMsg, setLanMsg] = useState('');

  useEffect(() => {
    const b = (window as any)?.miamusicaDesktop as DesktopBridge | undefined;
    if (!b?.isDesktop) return;
    setBridge(b);

    b.listAudioInputs?.().then((list) => {
      setInputs(list || []);
      if (list && list[0]) setSelectedInput(list[0].id);
    });
    b.getAnalogStatus?.().then((st) => {
      if (st?.recording) setRecording(true);
    });
    b.listUsbDrives?.().then((d) => {
      setDrives(d || []);
      if (d && d[0]) setUsbTarget(d[0].path);
    });

    axios
      .get('/api/playlists', { withCredentials: true })
      .then((res) => {
        const list = res.data || [];
        setPlaylists(list);
        if (list[0]) setSelectedPlaylistId(String(list[0].id));
      })
      .catch(() => {});

    const unsub = b.onUsbExportProgress?.((p) => {
      setUsbMsg(`Exportiere ${p.current}/${p.total}: ${p.title}...`);
    });
    return () => {
      if (unsub) unsub();
    };
  }, []);

  if (!bridge) return null;

  const handleStartAnalog = async () => {
    setAnalogMsg('Starte verlustfreie FLAC-Aufnahme...');
    const res = await bridge.startAnalogRecording?.({
      deviceId: selectedInput,
      albumName: analogAlbum,
      artistName: analogArtist || 'Analog Aufnahme',
      denoiseLp,
    });
    if (res?.ok) {
      setRecording(true);
      setAnalogMsg('🔴 Aufnahme läuft... Spiele jetzt LP / Kassette / MiniDisc ab.');
    } else {
      setAnalogMsg(res?.error || 'Aufnahme konnte nicht gestartet werden.');
    }
  };

  const handleStopAnalog = async () => {
    setAnalogMsg('Stoppe Aufnahme, erkenne Pausen & lade Tracks hoch...');
    setRecording(false);
    const res = await bridge.stopAnalogRecording?.({ autoSplit });
    if (res?.ok) {
      setAnalogMsg(
        `✅ Fertig! ${res.tracksCreated} Track(s) erstellt & ${res.uploaded} direkt in MiaMusica hochgeladen.`
      );
    } else {
      setAnalogMsg(res?.error || 'Fehler beim Stoppen.');
    }
  };

  const handleUsbExport = async () => {
    if (!usbTarget) {
      setUsbMsg('Bitte zuerst einen USB-Stick oder Zielordner wählen.');
      return;
    }
    setUsbExporting(true);
    setUsbMsg('Lade Trackliste...');
    try {
      let tracksToExport: any[] = [];
      let folderName = 'MiaMusica';
      if (selectedPlaylistId) {
        const pl = playlists.find((p) => String(p.id) === selectedPlaylistId);
        folderName = pl?.name || 'MiaMusica Playlist';
        const res = await axios.get(`/api/playlists/${selectedPlaylistId}/tracks`, { withCredentials: true });
        tracksToExport = res.data || [];
      } else {
        const res = await axios.get('/api/tracks', { params: { limit: 30 }, withCredentials: true });
        tracksToExport = res.data || [];
      }
      if (tracksToExport.length === 0) {
        setUsbMsg('Keine Titel in der Auswahl gefunden.');
        return;
      }
      const out = await bridge.exportTracksToUsb?.({
        targetDir: usbTarget,
        folderName,
        tracks: tracksToExport,
        convertToMp3: true,
      });
      if (out?.ok) {
        setUsbMsg(`✅ ${out.exported} Titel als 320k Auto-MP3 exportiert nach ${out.destDir}`);
      } else {
        setUsbMsg(out?.error || 'USB-Export fehlgeschlagen.');
      }
    } catch {
      setUsbMsg('Fehler beim Laden der Playlist.');
    } finally {
      setUsbExporting(false);
    }
  };

  const handleRunFx = async (mode: 'karaoke' | 'vinyl_restore') => {
    setFxRunning(mode);
    setFxMsg(
      mode === 'vinyl_restore'
        ? 'Entknistere LP lokal auf deiner CPU & lade hoch...'
        : 'Erstelle Karaoke-Version lokal auf deiner CPU & lade hoch...'
    );
    const res = await bridge.pickAudioFileAndRunFx?.(mode);
    setFxRunning(null);
    if (res?.canceled) {
      setFxMsg('');
    } else if (res?.ok) {
      setFxMsg(
        `✅ Gespeichert (${res.outPath?.split('/').pop()})${res.uploaded ? ' & in MiaMusica hochgeladen!' : ''}`
      );
    } else {
      setFxMsg(res?.error || 'Verarbeitung fehlgeschlagen.');
    }
  };

  const handleScanLan = async () => {
    setScanningLan(true);
    setLanMsg('Scanne Heimnetzwerk nach Sonos / DLNA / AVR-Lautsprechern...');
    const found = (await bridge.discoverLanSpeakers?.()) || [];
    setSpeakers(found);
    setScanningLan(false);
    setLanMsg(
      found.length > 0
        ? `${found.length} Lautsprecher im Heimnetz gefunden!`
        : 'Keine DLNA/UPnP-Lautsprecher gefunden (prüfe, ob Sonos/AVR im selben WLAN ist).'
    );
  };

  const handleCast = async (sp: { name: string; controlUrl: string }) => {
    if (!currentTrack) {
      setLanMsg('Starte zuerst einen Song in MiaMusica, der gesendet werden soll.');
      return;
    }
    const streamUrl = currentTrack.file_path.startsWith('http')
      ? currentTrack.file_path
      : `${window.location.origin}/api/stream/${currentTrack.id}`;
    setLanMsg(`Sende „${currentTrack.title}“ an ${sp.name}...`);
    const res = await bridge.castToSpeaker?.({
      controlUrl: sp.controlUrl,
      streamUrl,
      title: currentTrack.title,
      artist: currentTrack.artist,
    });
    setLanMsg(res?.ok ? `✅ Läuft auf ${sp.name}!` : res?.error || 'Casting fehlgeschlagen.');
  };

  return (
    <div className="scratchy-glass-card rounded-3xl p-5 border border-cyan-500/40 space-y-5 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-cyan-400 font-bold">
            Exklusiv in der MiaMusica Desktop-App
          </p>
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Desktop Studio-Werkzeuge
          </h2>
        </div>
        <button
          type="button"
          onClick={() => bridge.toggleMiniPlayer?.()}
          className="px-3 py-1.5 rounded-xl bg-pink-600/25 hover:bg-pink-600/40 border border-pink-400/50 text-pink-200 text-xs font-bold transition"
          title="Schwebender Retro-LP Mini-Player (⌘+⇧+M)"
        >
          🎛️ Mini-Player (⌘⇧M)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. LP / Cassette / MiniDisc Digitizer */}
        <div className="p-4 rounded-2xl bg-slate-950/75 border border-pink-500/30 space-y-3">
          <div className="flex items-center gap-2 text-pink-300 font-bold text-xs uppercase">
            <Mic className="w-4 h-4" />
            <span>1. LP-, Kassetten- &amp; MiniDisc-Digitalisierer</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={analogAlbum}
              onChange={(e) => setAnalogAlbum(e.target.value)}
              placeholder="Album-Name"
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="text"
              value={analogArtist}
              onChange={(e) => setAnalogArtist(e.target.value)}
              placeholder="Interpret"
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <select
            value={selectedInput}
            onChange={(e) => setSelectedInput(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
          >
            {inputs.map((inp) => (
              <option key={inp.id} value={inp.id}>
                {inp.name}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={autoSplit} onChange={(e) => setAutoSplit(e.target.checked)} />
              Pausen automatisch in Tracks schneiden
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={denoiseLp} onChange={(e) => setDenoiseLp(e.target.checked)} />
              LP-Entknistern aktiv
            </label>
          </div>
          <div className="flex gap-2">
            {!recording ? (
              <button
                type="button"
                onClick={handleStartAnalog}
                className="flex-1 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <Disc3 className="w-3.5 h-3.5" />
                Aufnahme starten (FLAC)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopAnalog}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 animate-pulse"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stoppen, schneiden &amp; hochladen
              </button>
            )}
          </div>
          {analogMsg && <p className="text-[11px] text-cyan-300">{analogMsg}</p>}
        </div>

        {/* 2. USB-Stick / SD-Card Auto-MP3 Exporter */}
        <div className="p-4 rounded-2xl bg-slate-950/75 border border-cyan-500/30 space-y-3">
          <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs uppercase">
            <HardDrive className="w-4 h-4" />
            <span>2. USB-Stick / Auto-MP3 Exporter</span>
          </div>
          <div className="flex gap-2">
            <select
              value={usbTarget}
              onChange={(e) => setUsbTarget(e.target.value)}
              className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
            >
              {drives.length === 0 && <option value="">Kein USB-Stick erkannt</option>}
              {drives.map((d) => (
                <option key={d.path} value={d.path}>
                  💾 {d.name}
                </option>
              ))}
              {usbTarget && !drives.some((d) => d.path === usbTarget) && (
                <option value={usbTarget}>📁 {usbTarget}</option>
              )}
            </select>
            <button
              type="button"
              onClick={async () => {
                const res = await bridge.selectUsbFolder?.();
                if (res?.ok && res.path) setUsbTarget(res.path);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-xs text-slate-200 hover:border-cyan-400"
            >
              Ordner...
            </button>
          </div>
          <select
            value={selectedPlaylistId}
            onChange={(e) => setSelectedPlaylistId(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="">Neueste 30 Songs</option>
            {playlists.map((pl) => (
              <option key={pl.id} value={String(pl.id)}>
                Playlist: {pl.name} ({pl.track_count} Titel)
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={usbExporting}
            onClick={handleUsbExport}
            className="w-full py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {usbExporting ? 'Exportiere als 320k MP3...' : '🚗 Als Auto-MP3 auf USB-Stick exportieren'}
          </button>
          {usbMsg && <p className="text-[11px] text-emerald-300 break-all">{usbMsg}</p>}
        </div>

        {/* 3. Local CPU FX: Karaoke & Vinyl Restore */}
        <div className="p-4 rounded-2xl bg-slate-950/75 border border-amber-500/30 space-y-3">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-xs uppercase">
            <Wand2 className="w-4 h-4" />
            <span>3. Lokale CPU-Werkzeuge (Karaoke &amp; LP-Restaurierung)</span>
          </div>
          <p className="text-[11px] text-slate-400">
            Rechnet direkt auf deinem Mac/PC ohne Serverlast und lädt das Ergebnis automatisch hoch.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={fxRunning !== null}
              onClick={() => handleRunFx('karaoke')}
              className="py-2 px-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-bold transition disabled:opacity-50"
            >
              {fxRunning === 'karaoke' ? 'Rechne...' : '🎤 Karaoke-Spur'}
            </button>
            <button
              type="button"
              disabled={fxRunning !== null}
              onClick={() => handleRunFx('vinyl_restore')}
              className="py-2 px-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/50 text-purple-200 text-xs font-bold transition disabled:opacity-50"
            >
              {fxRunning === 'vinyl_restore' ? 'Rechne...' : '✨ LP entknistern'}
            </button>
          </div>
          {fxMsg && <p className="text-[11px] text-amber-200">{fxMsg}</p>}
        </div>

        {/* 4. LAN Casting (Sonos / DLNA / AVR) */}
        <div className="p-4 rounded-2xl bg-slate-950/75 border border-emerald-500/30 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-xs uppercase">
              <Tv className="w-4 h-4" />
              <span>4. Heimnetz-Casting (Sonos / DLNA / AVR)</span>
            </div>
            <button
              type="button"
              disabled={scanningLan}
              onClick={handleScanLan}
              className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold transition flex items-center gap-1"
            >
              {scanningLan ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radio className="w-3 h-3" />}
              <span>Suchen</span>
            </button>
          </div>
          {speakers.length > 0 && (
            <div className="space-y-1.5">
              {speakers.map((sp) => (
                <div
                  key={sp.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-white truncate">{sp.name}</p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {sp.model} · {sp.host}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCast(sp)}
                    className="px-2.5 py-1 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-[11px] font-bold flex-shrink-0"
                  >
                    Senden
                  </button>
                </div>
              ))}
            </div>
          )}
          {lanMsg && <p className="text-[11px] text-emerald-300">{lanMsg}</p>}
        </div>

      </div>
    </div>
  );
}
