'use client';

import React, { useEffect, useState } from 'react';
import { useEscapeClose } from '@/hooks/useEscapeClose';
import { createPortal } from 'react-dom';
import {
  X,
  ListMusic,
  ChevronUp,
  ChevronDown,
  Trash2,
  Play,
  GripVertical,
  Music,
} from 'lucide-react';
import { usePlayerStore } from '@/store/usePlayerStore';

interface QueueDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function QueueDrawer({ isOpen, onClose }: QueueDrawerProps) {
  useEscapeClose(isOpen, onClose);
  const {
    currentTrack,
    queue,
    queueIndex,
    moveQueueItem,
    removeFromQueue,
    playQueueIndex,
    clearUpcomingQueue,
  } = usePlayerStore();
  const [mounted, setMounted] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!isOpen || !mounted) return null;

  const upcomingStart = queueIndex >= 0 ? queueIndex + 1 : 0;
  const upcomingItems = queue.slice(upcomingStart);

  return createPortal(
    <div
      className="fixed inset-0 z-[210] bg-black/60 backdrop-blur-sm flex justify-end font-mono"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[#0c0618]/95 border-l border-cyan-500/40 shadow-[-10px_0_35px_rgba(0,240,255,0.2)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-cyan-500/30 bg-gradient-to-r from-purple-950/50 to-cyan-950/40 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300">
              <ListMusic className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-cyan-200">
                Warteschlange
              </h2>
              <p className="text-[10px] text-slate-400">
                {upcomingItems.length} Titel als Nächstes · Drag & Drop sortierbar
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Now Playing */}
          {currentTrack && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-pink-400">
                Läuft gerade
              </p>
              <div className="p-3 rounded-2xl bg-gradient-to-r from-pink-950/50 to-purple-950/40 border border-pink-500/40 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-900 border border-pink-400/40 overflow-hidden flex items-center justify-center flex-shrink-0">
                  {currentTrack.cover_path ? (
                    <img src={currentTrack.cover_path} alt={currentTrack.title} className="w-full h-full object-cover" />
                  ) : (
                    <Music className="w-4 h-4 text-pink-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-cyan-300 truncate">{currentTrack.title}</p>
                  <p className="text-[10px] text-slate-300 truncate">{currentTrack.artist}</p>
                </div>
              </div>
            </div>
          )}

          {/* Upcoming Queue */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">
                Als Nächstes ({upcomingItems.length})
              </p>
              {upcomingItems.length > 0 && (
                <button
                  onClick={clearUpcomingQueue}
                  className="text-[10px] font-bold text-rose-400 hover:text-rose-300 transition"
                >
                  Warteschlange leeren
                </button>
              )}
            </div>

            {upcomingItems.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-800 rounded-2xl">
                Keine weiteren Titel in der Warteschlange.
              </div>
            ) : (
              <div className="space-y-1.5">
                {upcomingItems.map((tr, offset) => {
                  const realIdx = upcomingStart + offset;
                  return (
                    <div
                      key={`${tr.id}-${realIdx}`}
                      draggable
                      onDragStart={() => setDraggedIdx(realIdx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (draggedIdx !== null && draggedIdx !== realIdx) {
                          moveQueueItem(draggedIdx, realIdx);
                        }
                        setDraggedIdx(null);
                      }}
                      onDragEnd={() => setDraggedIdx(null)}
                      className={`p-2.5 rounded-xl bg-slate-900/75 border transition flex items-center gap-2 ${
                        draggedIdx === realIdx
                          ? 'border-cyan-400 opacity-60'
                          : 'border-slate-800 hover:border-purple-500/50'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-slate-600 cursor-grab flex-shrink-0" />
                      <button
                        onClick={() => playQueueIndex(realIdx)}
                        className="min-w-0 flex-1 text-left group"
                        title="Sofort abspielen"
                      >
                        <p className="text-xs font-bold text-slate-100 group-hover:text-cyan-300 truncate flex items-center gap-1">
                          <Play className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-cyan-400 flex-shrink-0" />
                          <span className="truncate">{tr.title}</span>
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">{tr.artist}</p>
                      </button>

                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <button
                          onClick={() => moveQueueItem(realIdx, realIdx - 1)}
                          disabled={offset === 0}
                          className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-25 transition"
                          title="Nach oben"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => moveQueueItem(realIdx, realIdx + 1)}
                          disabled={offset === upcomingItems.length - 1}
                          className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-25 transition"
                          title="Nach unten"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => removeFromQueue(realIdx)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition"
                          title="Aus Warteschlange entfernen"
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
        </div>
      </div>
    </div>,
    document.body
  );
}
