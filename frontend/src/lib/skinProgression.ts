import type { SkinId } from '@/components/SkinSwitcher';

const PLAYS_KEY = 'miamusica_skin_plays_v1';
const UNLOCK_ALL_KEY = 'miamusica_unlock_all_skins_v1';
const UNLOCKED_SKINS_KEY = 'miamusica_unlocked_skins_v1';
const EARLY_ADOPTER_KEY = 'miamusica_early_adopter_v1';
const BILLING_MODE_KEY = 'miamusica_billing_mode_v1';

export const CLASSIC_SKINS: SkinId[] = ['studio', 'studio_light', 'synthwave'];

export interface UserEntitlements {
  skin_plays: number;
  unlocked_skins: SkinId[];
  all_worlds_pass: boolean;
  early_adopter: boolean;
  pro_studio: boolean;
  family_cloud: boolean;
  billing_mode: 'open_beta' | 'paid' | 'store';
  catalog?: {
    single_skin?: { product_id: string; label: string; price_chf: number; type: string };
    all_worlds_pass?: { product_id: string; label: string; price_chf: number; type: string };
    supporter_coin?: { product_id: string; label: string; price_chf: number; type: string };
  };
}

export const SKIN_UNLOCK_PLAYS: Record<SkinId, number> = {
  // Flagship Swiss Hi-Fi skins & classics (always unlocked)
  studio: 0,
  studio_light: 0,
  synthwave: 0,
  fireplace: 0,

  // First classics unlock right away (1 & 2 songs), followed by Living Worlds
  cupertino: 1,
  wurlitzer: 2,
  elven: 3,
  winter: 6,
  ocean: 10,
  wildwest: 12,
  dystopic: 15,
  iss: 18,
  scrapbot: 22,
  drift: 26,
  rollerdisco: 28,
  teendj: 30,
  kpop: 35,
  walnut: 40,
  paper: 40,
  steampunk: 55,
  winamp: 55,
  christmas: 70,
  cartoon: 70,
  blockworld: 90,
  starbridge: 90,
  matrix: 115,
  moon: 115,
  earth_orbit: 140,
  antarctica: 140,
};

export function getSkinRequiredPlays(skin: SkinId): number {
  return SKIN_UNLOCK_PLAYS[skin] ?? 0;
}

export function getRecordedPlays(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(PLAYS_KEY);
    const num = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(num) && num >= 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function getUnlockAllOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(UNLOCK_ALL_KEY) === '1';
  } catch {
    return false;
  }
}

export function getIndividuallyUnlockedSkins(): SkinId[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(UNLOCKED_SKINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is SkinId => typeof id === 'string' && id in SKIN_UNLOCK_PLAYS);
  } catch {
    return [];
  }
}

export function getEarlyAdopterFlag(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(EARLY_ADOPTER_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function getBillingMode(): 'open_beta' | 'paid' | 'store' {
  if (typeof window === 'undefined') return 'open_beta';
  try {
    const raw = localStorage.getItem(BILLING_MODE_KEY);
    if (raw === 'paid' || raw === 'store' || raw === 'open_beta') return raw;
    return 'open_beta';
  } catch {
    return 'open_beta';
  }
}

export function setUnlockAllOverride(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      localStorage.setItem(UNLOCK_ALL_KEY, '1');
    } else {
      localStorage.removeItem(UNLOCK_ALL_KEY);
    }
    window.dispatchEvent(new CustomEvent('miamusica:skin-progress-updated'));
  } catch {
    // ignore
  }
}

function applyEntitlementsLocally(data: Partial<UserEntitlements>): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof data.skin_plays === 'number' && Number.isFinite(data.skin_plays)) {
      const current = getRecordedPlays();
      const merged = Math.max(current, Math.floor(data.skin_plays));
      localStorage.setItem(PLAYS_KEY, String(merged));
    }
    if (Array.isArray(data.unlocked_skins)) {
      const clean = data.unlocked_skins.filter((id): id is SkinId => id in SKIN_UNLOCK_PLAYS);
      localStorage.setItem(UNLOCKED_SKINS_KEY, JSON.stringify(clean));
    }
    if (typeof data.all_worlds_pass === 'boolean') {
      if (data.all_worlds_pass) {
        localStorage.setItem(UNLOCK_ALL_KEY, '1');
      } else {
        localStorage.removeItem(UNLOCK_ALL_KEY);
      }
    }
    if (typeof data.early_adopter === 'boolean') {
      localStorage.setItem(EARLY_ADOPTER_KEY, data.early_adopter ? '1' : '0');
    }
    if (data.billing_mode) {
      localStorage.setItem(BILLING_MODE_KEY, data.billing_mode);
    }
    window.dispatchEvent(new CustomEvent('miamusica:skin-progress-updated'));
  } catch {
    // ignore
  }
}

export async function fetchEntitlementsFromServer(): Promise<UserEntitlements | null> {
  if (typeof window === 'undefined') return null;
  try {
    const localPlays = getRecordedPlays();
    const res = await fetch('/api/entitlements/me', { credentials: 'include' });
    if (!res.ok) return null;
    const data = (await res.json()) as UserEntitlements;
    applyEntitlementsLocally(data);

    // If offline plays exceeded server plays, push them up gently
    if (localPlays > (data.skin_plays || 0)) {
      fetch('/api/entitlements/sync-plays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ skin_plays: localPlays }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((synced) => {
          if (synced) applyEntitlementsLocally(synced);
        })
        .catch(() => {});
    }
    return data;
  } catch {
    return null;
  }
}

export async function instantUnlockSkin(
  skinId: SkinId
): Promise<{
  ok: boolean;
  paymentRequired?: boolean;
  checkoutUrl?: string | null;
  error?: string;
  entitlements?: UserEntitlements;
}> {
  try {
    const res = await fetch('/api/entitlements/unlock-skin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ skin_id: skinId }),
    });
    if (res.status === 402) {
      const errBody = await res.json().catch(() => ({}));
      const checkoutUrl = errBody?.detail?.checkout_url || null;
      return { ok: false, paymentRequired: true, checkoutUrl };
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      return { ok: false, error: errBody?.detail || 'Freischaltung fehlgeschlagen.' };
    }
    const body = await res.json();
    if (body?.entitlements) {
      applyEntitlementsLocally(body.entitlements);
    } else {
      const existing = getIndividuallyUnlockedSkins();
      if (!existing.includes(skinId)) {
        applyEntitlementsLocally({ unlocked_skins: [...existing, skinId] });
      }
    }
    return { ok: true, entitlements: body?.entitlements };
  } catch {
    return { ok: false, error: 'Server nicht erreichbar.' };
  }
}

export async function setAllWorldsPassOnServer(
  enabled: boolean
): Promise<{
  ok: boolean;
  paymentRequired?: boolean;
  checkoutUrl?: string | null;
  error?: string;
  entitlements?: UserEntitlements;
}> {
  try {
    const res = await fetch('/api/entitlements/unlock-all-worlds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ enabled }),
    });
    if (res.status === 402) {
      const errBody = await res.json().catch(() => ({}));
      const checkoutUrl = errBody?.detail?.checkout_url || null;
      return { ok: false, paymentRequired: true, checkoutUrl };
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      return { ok: false, error: errBody?.detail || 'Freischaltung fehlgeschlagen.' };
    }
    const body = await res.json();
    if (body?.entitlements) {
      applyEntitlementsLocally(body.entitlements);
    } else {
      setUnlockAllOverride(enabled);
    }
    return { ok: true, entitlements: body?.entitlements };
  } catch {
    setUnlockAllOverride(enabled);
    return { ok: true };
  }
}

export function isSkinUnlocked(
  skin: SkinId,
  plays?: number,
  unlockAll?: boolean,
  unlockedSkins?: SkinId[]
): boolean {
  if (unlockAll ?? getUnlockAllOverride()) return true;
  const individual = unlockedSkins ?? getIndividuallyUnlockedSkins();
  if (individual.includes(skin)) return true;
  const required = getSkinRequiredPlays(skin);
  if (required <= 0) return true;
  const currentPlays = plays ?? getRecordedPlays();
  return currentPlays >= required;
}

export function syncMinPlays(minPlays: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(minPlays) || minPlays <= 0) return;
  const current = getRecordedPlays();
  if (minPlays > current) {
    try {
      localStorage.setItem(PLAYS_KEY, String(Math.floor(minPlays)));
      window.dispatchEvent(new CustomEvent('miamusica:skin-progress-updated'));
    } catch {
      // ignore
    }
  }
}

export function recordSkinPlay(): { totalPlays: number; newlyUnlocked: SkinId[] } {
  if (typeof window === 'undefined') return { totalPlays: 0, newlyUnlocked: [] };
  const prev = getRecordedPlays();
  const next = prev + 1;
  try {
    localStorage.setItem(PLAYS_KEY, String(next));
  } catch {
    // ignore
  }

  const individual = getIndividuallyUnlockedSkins();
  const newlyUnlocked = (Object.keys(SKIN_UNLOCK_PLAYS) as SkinId[]).filter((id) => {
    const req = SKIN_UNLOCK_PLAYS[id];
    return req > 0 && !individual.includes(id) && prev < req && next >= req;
  });

  window.dispatchEvent(new CustomEvent('miamusica:skin-progress-updated'));
  if (newlyUnlocked.length > 0 && !getUnlockAllOverride()) {
    window.dispatchEvent(
      new CustomEvent('miamusica:skin-unlocked', {
        detail: { totalPlays: next, skins: newlyUnlocked },
      })
    );
  }

  return { totalPlays: next, newlyUnlocked };
}
