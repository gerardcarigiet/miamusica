import { create } from 'zustand';
import axios from 'axios';

export interface ImportQueueJob {
  id: string;
  user_id?: number;
  url?: string | null;
  status: 'pending' | 'pending_worker' | 'downloading' | 'processing' | 'completed' | 'error' | 'skipped' | string;
  progress: number;
  title?: string | null;
  artist?: string | null;
  track_id?: number | null;
  cover_path?: string | null;
  error?: string | null;
  created_at?: string;
  updated_at?: string;
}

export function isUrlImportJob(job: ImportQueueJob): boolean {
  return !(job.url && job.url.startsWith('cd://'));
}

export function isActiveImportStatus(status: string): boolean {
  return (
    status === 'pending' ||
    status === 'pending_worker' ||
    status === 'downloading' ||
    status === 'processing'
  );
}

interface ImportQueueState {
  jobs: ImportQueueJob[];
  loading: boolean;
  lastFetchedAt: number | null;
  fetchJobs: () => Promise<ImportQueueJob[]>;
  deleteJob: (jobId: string) => Promise<void>;
  clearFinishedJobs: () => Promise<void>;
  reset: () => void;
}

export const useImportQueueStore = create<ImportQueueState>((set, get) => ({
  jobs: [],
  loading: false,
  lastFetchedAt: null,

  fetchJobs: async () => {
    set({ loading: true });
    try {
      const res = await axios.get('/api/import/active', { withCredentials: true });
      const raw: any[] = Array.isArray(res.data) ? res.data : [];
      const normalized: ImportQueueJob[] = raw
        .map((j) => ({
          ...j,
          id: String(j.id ?? j.job_id ?? ''),
          progress: typeof j.progress === 'number' ? j.progress : 0,
        }))
        .filter((j) => Boolean(j.id));
      set({ jobs: normalized, loading: false, lastFetchedAt: Date.now() });
      return normalized;
    } catch {
      set({ loading: false });
      return get().jobs;
    }
  },

  deleteJob: async (jobId: string) => {
    if (!jobId) return;
    set((state) => ({
      jobs: state.jobs.filter((j) => j.id !== jobId),
    }));
    try {
      await axios.delete(`/api/import/job/${encodeURIComponent(jobId)}`, { withCredentials: true });
    } catch (e) {
      console.error('Failed to delete import job from DB:', e);
    }
  },

  clearFinishedJobs: async () => {
    set((state) => ({
      jobs: state.jobs.filter(
        (j) => j.status !== 'completed' && j.status !== 'error' && j.status !== 'skipped'
      ),
    }));
    try {
      await axios.delete('/api/import/jobs/clear', { withCredentials: true });
    } catch (e) {
      console.error('Failed to clear import jobs from DB:', e);
    }
  },

  reset: () => set({ jobs: [], loading: false, lastFetchedAt: null }),
}));
