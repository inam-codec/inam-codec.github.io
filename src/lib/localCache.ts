import {
  type BillingSnapshot,
  type FirmSummary,
} from '../types/billing';

const PREFIX = 'xotific_cache_v1';
const LAST_UID_KEY = `${PREFIX}_last_uid`;
const firmsKey = (uid: string) => `${PREFIX}_firms_${uid}`;
const snapKey = (uid: string, firmId: string) => `${PREFIX}_snap_${uid}_${firmId}`;

export function readLastUid(): string {
  try {
    return localStorage.getItem(LAST_UID_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLastUid(uid: string): void {
  try {
    if (uid) localStorage.setItem(LAST_UID_KEY, uid);
    else localStorage.removeItem(LAST_UID_KEY);
  } catch {
    // ignore storage errors
  }
}

export function readCachedFirms(uid: string): FirmSummary[] | null {
  try {
    const raw = localStorage.getItem(firmsKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FirmSummary[]) : null;
  } catch {
    return null;
  }
}

export function writeCachedFirms(uid: string, firms: FirmSummary[]): void {
  try {
    const safe = firms.map(({ id, name, phone, gstin, logo }) => ({
      id,
      name,
      phone,
      gstin,
      logo,
    }));
    localStorage.setItem(firmsKey(uid), JSON.stringify(safe));
  } catch {
    // Retry without logo data URLs if storage quota is tight
    try {
      const compact = firms.map(({ id, name, phone, gstin }) => ({
        id,
        name,
        phone,
        gstin,
        logo: '',
      }));
      localStorage.setItem(firmsKey(uid), JSON.stringify(compact));
    } catch {
      // ignore storage errors
    }
  }
}

export function readCachedSnapshot(uid: string, firmId: string): BillingSnapshot | null {
  try {
    const raw = localStorage.getItem(snapKey(uid, firmId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BillingSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.profile || !Array.isArray(parsed.sales)) {
      return null;
    }
    return {
      ...parsed,
      ledgerPayments: Array.isArray(parsed.ledgerPayments) ? parsed.ledgerPayments : [],
    };
  } catch {
    return null;
  }
}

export function writeCachedSnapshot(uid: string, firmId: string, snap: BillingSnapshot): void {
  const serialize = (stripMedia: boolean): BillingSnapshot => ({
    ...snap,
    profile: stripMedia ? { ...snap.profile, logo: '', sign: '' } : snap.profile,
    sales: snap.sales.map((s) => ({
      ...s,
      createdAt: undefined,
      pic: stripMedia ? '' : s.pic,
      file: stripMedia ? null : s.file,
    })),
    purchases: snap.purchases.map((p) => ({
      ...p,
      createdAt: undefined,
      pic: stripMedia ? '' : p.pic,
      file: stripMedia ? null : p.file,
    })),
    ledgerPayments: (snap.ledgerPayments || []).map((lp) => ({
      ...lp,
      createdAt: undefined,
    })),
  });

  try {
    localStorage.setItem(snapKey(uid, firmId), JSON.stringify(serialize(false)));
  } catch {
    try {
      localStorage.setItem(snapKey(uid, firmId), JSON.stringify(serialize(true)));
    } catch {
      // ignore storage errors if device quota is full
    }
  }
}

export function removeCachedFirmSnapshot(uid: string, firmId: string): void {
  try {
    localStorage.removeItem(snapKey(uid, firmId));
  } catch {
    // ignore storage errors
  }
}

export function clearUserCache(uid: string): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && k.includes(uid)) {
        keys.push(k);
      }
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}
