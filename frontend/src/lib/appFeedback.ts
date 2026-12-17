'use client';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

export interface ToastEventPayload {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface ConfirmRequestPayload {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (accepted: boolean) => void;
}

type ToastListener = (toast: ToastEventPayload) => void;
type ConfirmListener = (req: ConfirmRequestPayload) => void;

const toastListeners = new Set<ToastListener>();
const confirmListeners = new Set<ConfirmListener>();
let nextToastId = 1;

export function subscribeToasts(fn: ToastListener): () => void {
  toastListeners.add(fn);
  return () => toastListeners.delete(fn);
}

export function subscribeConfirms(fn: ConfirmListener): () => void {
  confirmListeners.add(fn);
  return () => confirmListeners.delete(fn);
}

export function showToast(message: string, kind: ToastKind = 'info'): void {
  if (toastListeners.size === 0) {
    return;
  }
  const payload: ToastEventPayload = {
    id: nextToastId++,
    message,
    kind,
  };
  toastListeners.forEach((fn) => fn(payload));
}

export function askConfirm(
  message: string,
  options?: {
    title?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
  }
): Promise<boolean> {
  if (confirmListeners.size === 0) {
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(message) : false);
  }
  return new Promise<boolean>((resolve) => {
    const req: ConfirmRequestPayload = {
      title: options?.title || 'Bitte bestätigen',
      message,
      confirmLabel: options?.confirmLabel || 'Bestätigen',
      cancelLabel: options?.cancelLabel || 'Abbrechen',
      danger: options?.danger ?? true,
      resolve,
    };
    confirmListeners.forEach((fn) => fn(req));
  });
}
