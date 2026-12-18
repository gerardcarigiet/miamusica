import { create } from 'zustand';
import axios from 'axios';

interface UploadState {
  selectedFiles: File[];
  uploading: boolean;
  progress: number;
  statusText: string;
  currentIndex: number;
  totalCount: number;
  successMessage: string;
  errorMessage: string;
  dismissedToast: boolean;

  addFiles: (files: File[]) => number;
  removeFile: (index: number) => void;
  clearSelectedFiles: () => void;
  startUpload: () => Promise<void>;
  dismissToast: () => void;
}

const ALLOWED_EXTENSIONS = ['mp3', 'flac', 'm4a', 'wav', 'ogg', 'aiff', 'aif'];

function isAudioFile(fileName: string): boolean {
  const ext = fileName.split('.').pop()?.toLowerCase();
  return ext ? ALLOWED_EXTENSIONS.includes(ext) : false;
}

export const useUploadStore = create<UploadState>((set, get) => ({
  selectedFiles: [],
  uploading: false,
  progress: 0,
  statusText: '',
  currentIndex: 0,
  totalCount: 0,
  successMessage: '',
  errorMessage: '',
  dismissedToast: false,

  addFiles: (incoming: File[]) => {
    const valid = incoming.filter((f) => isAudioFile(f.name));
    if (valid.length === 0) return 0;
    const prev = get().selectedFiles;
    const seen = new Set(
      prev.map((f) => `${(f as any).webkitRelativePath || f.name}::${f.size}`)
    );
    const unique = valid.filter((f) => {
      const key = `${(f as any).webkitRelativePath || f.name}::${f.size}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    set({
      selectedFiles: [...prev, ...unique],
      successMessage: '',
      errorMessage: '',
    });
    return valid.length;
  },

  removeFile: (index: number) => {
    set({ selectedFiles: get().selectedFiles.filter((_, i) => i !== index) });
  },

  clearSelectedFiles: () => {
    set({ selectedFiles: [] });
  },

  dismissToast: () => {
    set({ dismissedToast: true, successMessage: '', errorMessage: '' });
  },

  startUpload: async () => {
    const { selectedFiles, uploading } = get();
    if (uploading || selectedFiles.length === 0) return;

    const filesToUpload = [...selectedFiles];
    const uploadedSet = new Set<File>(filesToUpload);
    const failedSet = new Set<File>();
    const total = filesToUpload.length;
    set({
      uploading: true,
      progress: 0,
      currentIndex: 0,
      totalCount: total,
      statusText: `Starte Import von ${total} Datei(en)...`,
      successMessage: '',
      errorMessage: '',
      dismissedToast: false,
    });

    let successCount = 0;
    const skippedFiles: string[] = [];
    const failedFiles: string[] = [];

    for (let i = 0; i < total; i++) {
      const file = filesToUpload[i];
      const formData = new FormData();
      formData.append('file', file);

      set({
        currentIndex: i + 1,
        statusText: `Importiere ${i + 1}/${total}: ${file.name}`,
      });

      try {
        await axios.post('/api/import/file', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          withCredentials: true,
          onUploadProgress: (progressEvent) => {
            if (progressEvent.total) {
              const filePercent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
              const overallPercent = Math.round(((i + filePercent / 100) / total) * 100);
              set({ progress: overallPercent });
            }
          },
        });
        successCount++;
      } catch (err: any) {
        const msg = err.response?.data?.detail || err.message || 'Upload fehlgeschlagen';
        if (err.response?.status === 409) {
          skippedFiles.push(`${file.name}: ${msg}`);
        } else {
          console.error(`Error uploading ${file.name}:`, err);
          failedSet.add(file);
          failedFiles.push(`${file.name} (${msg})`);
        }
      }
    }

    const summaryParts: string[] = [];
    if (successCount > 0) summaryParts.push(`${successCount} Datei(en) importiert/aktualisiert`);
    if (skippedFiles.length > 0) {
      summaryParts.push(`${skippedFiles.length} übersprungen (bereits in gleicher/besserer Qualität)`);
    }

    set((state) => ({
      uploading: false,
      progress: 100,
      statusText: '',
      successMessage: summaryParts.join(' · '),
      errorMessage: failedFiles.length > 0 ? `Fehler bei ${failedFiles.length} Datei(en):\n${failedFiles.join('\n')}` : '',
      selectedFiles: state.selectedFiles.filter((f) => !uploadedSet.has(f) || failedSet.has(f)),
    }));
  },
}));
