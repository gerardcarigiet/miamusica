export function isNativeIosApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as any).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    if (typeof cap.getPlatform === 'function') {
      return cap.getPlatform() === 'ios';
    }
    return true;
  }
  return false;
}
