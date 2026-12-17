'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Camera, Coins, Disc3, Search, Sparkles, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { Track } from '@/types';

interface CoinDropModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function CoinDropModal({ isOpen, onClose }: CoinDropModalProps) {
  const [mounted, setMounted] = useState(false);
  const [coinDataUrl, setCoinDataUrl] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [search, setSearch] = useState('');
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSuccessMsg(null);
    setErrorMsg(null);
    axios
      .get('/api/tracks', { withCredentials: true })
      .then((res) => {
        if (Array.isArray(res.data)) {
          setTracks(res.data);
        }
      })
      .catch(() => {
        // optional track list; surprise mode still works
      });
  }, [isOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Circular crop from center of the coin photo
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        ctx.restore();

        // Subtle metallic gold rim around the cropped coin
        ctx.strokeStyle = 'rgba(255, 204, 102, 0.9)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
        ctx.stroke();

        const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
        setCoinDataUrl(dataUrl);
      };
      img.onerror = () => {
        setErrorMsg('Bild konnte nicht gelesen werden. Bitte erneut versuchen.');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDropCoin = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await axios.post(
        '/api/jukebox/coin-drop',
        {
          coin_image_data_url: coinDataUrl,
          track_id: selectedTrackId,
        },
        { withCredentials: true }
      );
      const track = res.data?.event?.track;
      if (track) {
        setSuccessMsg(`Münze eingeworfen! „${track.title}“ – ${track.artist} landet in der Wurlitzer-Pipeline!`);
      } else {
        setSuccessMsg('Münze erfolgreich in die Wurlitzer-Jukebox eingeworfen!');
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Münze konnte nicht gesendet werden.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !mounted) return null;

  const filteredTracks = tracks
    .filter((t) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
      );
    })
    .slice(0, 30);

  return createPortal(
    <div
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl font-mono"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] flex flex-col bg-[#1b0c06]/98 border-2 border-amber-400/55 rounded-3xl shadow-[0_0_45px_rgba(255,179,71,0.32)] overflow-hidden text-amber-50"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-amber-500/30 bg-gradient-to-r from-[#3a1609] via-[#511d0a] to-[#2c1108] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-300 via-yellow-500 to-amber-700 border-2 border-amber-200 flex items-center justify-center shadow-[0_0_16px_rgba(255,204,102,0.55)]">
              <Coins className="w-5 h-5 text-[#2a1106]" />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-200">
                Wurlitzer 1956 · Münzeinwurf
              </h2>
              <p className="text-[10px] text-amber-300/80">
                Foto deiner Münze → landet live in der Desktop-Jukebox
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-amber-300/70 hover:text-white hover:bg-amber-900/50 transition"
            aria-label="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Coin Preview & Camera Capture */}
          <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-[#120704]/85 border border-amber-500/25">
            <div className="relative">
              {coinDataUrl ? (
                <img
                  src={coinDataUrl}
                  alt="Deine fotografierte Münze"
                  className="w-24 h-24 rounded-full object-cover border-4 border-amber-300 shadow-[0_0_24px_rgba(255,204,102,0.55)]"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-gradient-to-br from-amber-200 via-yellow-500 to-amber-700 border-4 border-amber-100/90 shadow-[0_0_24px_rgba(255,204,102,0.5)] flex flex-col items-center justify-center text-[#3a1608] select-none">
                  <span className="text-lg font-black leading-none">1.–</span>
                  <span className="text-[9px] font-black tracking-widest uppercase mt-0.5">
                    WURLITZER
                  </span>
                  <span className="text-[8px] font-bold opacity-80">1956</span>
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-400 text-[#2a1106] shadow">
                {coinDataUrl ? 'Echt' : 'Gold'}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-center gap-2 w-full">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-[#220c04] text-xs font-black transition shadow-[0_0_14px_rgba(255,179,71,0.35)]"
              >
                <Camera className="w-4 h-4" />
                <span>{coinDataUrl ? 'Neue Münze fotografieren' : 'Echte Münze fotografieren'}</span>
              </button>
              {coinDataUrl && (
                <button
                  type="button"
                  onClick={() => setCoinDataUrl(null)}
                  className="px-3 py-2 rounded-xl bg-amber-950/70 border border-amber-500/35 text-amber-200 hover:bg-amber-900/60 text-xs font-bold transition"
                >
                  🪙 Goldmünze
                </button>
              )}
            </div>
          </div>

          {/* Track Selection */}
          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
              Song für die Jukebox-Pipeline (optional)
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-amber-400/70 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Song oder Künstler suchen..."
                className="w-full bg-[#120704] border border-amber-500/30 rounded-xl pl-8 pr-3 py-2 text-xs text-amber-50 placeholder:text-amber-200/40 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="max-h-40 overflow-y-auto space-y-1 pr-1 rounded-xl bg-[#120704]/70 border border-amber-500/20 p-1.5">
              <button
                type="button"
                onClick={() => setSelectedTrackId(null)}
                className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition ${
                  selectedTrackId === null
                    ? 'bg-amber-500/25 border border-amber-400/60 text-amber-100 font-bold'
                    : 'text-amber-200/75 hover:bg-amber-900/30 border border-transparent'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300 flex-shrink-0" />
                <span className="truncate">🎲 Überraschungs-Hit (Nächster Song)</span>
              </button>

              {filteredTracks.map((t) => {
                const active = selectedTrackId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTrackId(t.id)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition ${
                      active
                        ? 'bg-amber-500/25 border border-amber-400/60 text-amber-100 font-bold'
                        : 'text-amber-100/80 hover:bg-amber-900/30 border border-transparent'
                    }`}
                  >
                    <Disc3 className="w-3.5 h-3.5 text-amber-400/80 flex-shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate leading-tight">{t.title}</p>
                      <p className="text-[10px] text-amber-300/65 truncate">{t.artist}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feedback messages */}
          {successMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-950/70 border border-emerald-400/45 text-emerald-200 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-950/70 border border-rose-400/45 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Submit */}
          <button
            type="button"
            onClick={handleDropCoin}
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-[#240d04] font-black text-xs uppercase tracking-wider shadow-[0_0_24px_rgba(255,179,71,0.45)] transition disabled:opacity-50"
          >
            {submitting ? 'Werfe Münze ein...' : '🎰 Münze in Wurlitzer einwerfen!'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
