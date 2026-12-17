'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { usePlayerStore } from '@/store/usePlayerStore';

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuthStore();
  const syncUserAudioPrefs = usePlayerStore((s) => s.syncUserAudioPrefs);
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !user) {
      syncUserAudioPrefs(null);
      router.replace('/login');
    } else if (!isLoading && user?.id) {
      syncUserAudioPrefs(user.id);
    }
  }, [isLoading, user?.id, user, router, syncUserAudioPrefs]);

  if (isLoading || !user) {
    return (
      <div className="fixed inset-0 bg-[#0a0512] flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-purple-500/30 border-t-pink-400 rounded-full animate-spin" />
      </div>
    );
  }

  return <>{children}</>;
}
