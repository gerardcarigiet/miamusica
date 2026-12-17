'use client';

import React from 'react';
import axios from 'axios';
import { Play, X } from 'lucide-react';
import { Track } from '@/types';

export interface FamilyTipItem {
  id: number;
  from_username: string;
  to_username: string;
  message?: string;
  can_delete?: boolean;
  created_at?: string;
  track?: Track;
}

interface FamilyTipsCardProps {
  familyTips: FamilyTipItem[];
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onRefresh: () => void;
}

export default function FamilyTipsCard({
  familyTips,
  onPlayTrack,
  onRefresh,
}: FamilyTipsCardProps) {
  if (!familyTips || familyTips.length === 0) return null;

  return (
    <div className="scratchy-glass-card rounded-2xl p-4 border border-amber-500/35 space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-black uppercase tracking-wider text-amber-300">
          💡 Familien-Tipps ({familyTips.length})
        </h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {familyTips.slice(0, 6).map((tip) => (
          <div
            key={tip.id}
            className="p-2.5 rounded-xl bg-slate-950/75 border border-amber-500/25 flex items-center justify-between gap-2"
          >
            <button
              type="button"
              onClick={() => tip.track && onPlayTrack(tip.track, [tip.track])}
              className="flex items-center gap-2.5 min-w-0 text-left flex-1"
            >
              <div className="w-9 h-9 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 flex-shrink-0">
                <Play className="w-3.5 h-3.5 fill-current" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-100 truncate">{tip.track?.title}</p>
                <p className="text-[10px] text-amber-300 truncate">
                  Von {tip.from_username}
                  {tip.to_username !== 'all' ? ` → ${tip.to_username}` : ' → Familie'}
                  {tip.message ? ` · „${tip.message}“` : ''}
                </p>
              </div>
            </button>
            {tip.can_delete && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await axios.delete(`/api/extras/family-tips/${tip.id}`, { withCredentials: true });
                    onRefresh();
                  } catch {
                    // ignore
                  }
                }}
                className="p-1 text-slate-500 hover:text-rose-400 transition flex-shrink-0"
                title="Tipp entfernen"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
