'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { useUploadStore } from '@/store/useUploadStore';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

/**
 * Global toast for background File & Folder uploads only.
 * Tracks local file and CD import progress.
 * (with a subtle sidebar counter badge in Navbar) so the start screen stays uncluttered.
 */
export default function ImportProgressToast() {
  const pathname = usePathname();
  const {
    uploading: bgUploading,
    progress: bgProgress,
    statusText: bgStatusText,
    successMessage: bgSuccess,
    errorMessage: bgError,
    dismissedToast: bgDismissed,
    dismissToast: dismissBgToast,
  } = useUploadStore();

  const showBgUploadCard = bgUploading || (!bgDismissed && Boolean(bgSuccess || bgError));

  if (!showBgUploadCard || pathname === '/import') return null;

  return (
    <div className="fixed top-16 left-4 right-4 sm:left-auto sm:w-full sm:max-w-sm z-50 space-y-2 font-mono">
      <div
        className={`p-3.5 rounded-2xl shadow-2xl backdrop-blur-xl border transition-all ${
          bgUploading
            ? 'bg-[#120a22]/95 border-sky-400/60 shadow-[0_0_20px_rgba(56,189,248,0.3)]'
            : bgError
            ? 'bg-rose-950/90 border-rose-500/60'
            : 'bg-[#0e071b]/95 border-emerald-400/60'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2 min-w-0">
            {bgUploading ? (
              <Loader2 className="w-4 h-4 text-sky-400 animate-spin flex-shrink-0" />
            ) : bgError ? (
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            )}
            <span className="font-bold text-xs text-slate-100 truncate">
              {bgUploading ? 'Hintergrund-Import läuft...' : bgError ? 'Import-Hinweis' : 'Import abgeschlossen'}
            </span>
          </div>
          {!bgUploading && (
            <button
              onClick={dismissBgToast}
              className="text-slate-400 hover:text-white text-xs px-1"
              title="Schliessen"
            >
              ✕
            </button>
          )}
        </div>
        {bgUploading && (
          <>
            <p className="text-[10px] text-sky-300 truncate mb-1.5">{bgStatusText}</p>
            <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-gradient-to-r from-sky-400 to-pink-500 h-full transition-all duration-300"
                style={{ width: `${bgProgress}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-400 text-right mt-0.5">{bgProgress}%</p>
          </>
        )}
        {!bgUploading && bgSuccess && (
          <p className="text-[11px] text-emerald-300">{bgSuccess}</p>
        )}
        {!bgUploading && bgError && (
          <p className="text-[11px] text-rose-300 line-clamp-2">{bgError}</p>
        )}
      </div>
    </div>
  );
}
