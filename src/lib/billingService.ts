import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_FIRM_ID,
  DEFAULT_SETTINGS,
  EMPTY_BANK,
  EMPTY_PROFILE,
  type AppSettings,
  type BackupPayload,
  type BankDetails,
  type BillingSnapshot,
  type BillRecord,
  type BusinessProfile,
  type ChequeStatus,
  type Customer,
  type CustomerPayment,
  type FirmSummary,
  type PaymentMethod,
  type PnlAmounts,
  type ProductItem,
  type Supplier,
} from '../types/billing';
import { normalizePaymentMethod, sortPaymentsNewestFirst } from './creditHelpers';
import {
  db,
  FirestoreOfflineError,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './firebase';
import { N, R, safeId, sanitizeId, todayIso, truncStr } from './format';

const LIST_LIMIT = 500;
const PAYMENT_LIST_LIMIT = 1000;
const FIRM_LIST_LIMIT = 100;

function firmBaseSegments(uid: string, firmId: string): [string, ...string[]] {
  const cleanFirm = sanitizeId(firmId || DEFAULT_FIRM_ID, DEFAULT_FIRM_ID);
  return cleanFirm === DEFAULT_FIRM_ID ? ['users', uid] : ['users', uid, 'firms', cleanFirm];
}

function firmPath(uid: string, firmId: string, ...rest: string[]): string {
  return [...firmBaseSegments(uid, firmId), ...rest].join('/');
}

function firmDocRef(uid: string, firmId: string, col: string, docId: string) {
  const [first, ...segments] = firmBaseSegments(uid, firmId);
  return doc(db, first, ...segments, col, docId);
}

function firmColRef(uid: string, firmId: string, col: string) {
  const [first, ...segments] = firmBaseSegments(uid, firmId);
  return collection(db, first, ...segments, col);
}

export function applyTheme(dark: string): void {
  if (dark === 'light' || dark === 'dark') {
    document.documentElement.dataset.theme = dark;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

export async function loadFirms(uid: string): Promise<FirmSummary[]> {
  const path = `users/${uid}/firms`;
  try {
    const q = query(
      collection(db, 'users', uid, 'firms'),
      where('ownerId', '==', uid),
      limit(FIRM_LIST_LIMIT),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((ds) => {
        const d = ds.data();
        return {
          id: ds.id,
          name: String(d.name ?? ''),
          phone: String(d.phone ?? ''),
          gstin: String(d.gstin ?? ''),
          logo: String(d.logo ?? ''),
          createdAt: d.createdAt instanceof Timestamp ? d.createdAt : undefined,
        };
      })
      .sort((a, b) => {
        if (a.id === DEFAULT_FIRM_ID) return -1;
        if (b.id === DEFAULT_FIRM_ID) return 1;
        return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
      });
  } catch (err) {
    if (isFirestoreOfflineError(err)) {
      throw new FirestoreOfflineError();
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFirmSummary(uid: string, firm: FirmSummary): Promise<FirmSummary> {
  const id = sanitizeId(firm.id || DEFAULT_FIRM_ID, DEFAULT_FIRM_ID);
  const path = `users/${uid}/firms/${id}`;
  const ref = doc(db, 'users', uid, 'firms', id);
  const logo = firm.logo && firm.logo.startsWith('data:image/') ? truncStr(firm.logo, 95000) : '';
  const clean = {
    name: truncStr(firm.name, 150) || 'My Business',
    phone: truncStr(firm.phone, 20),
    gstin: truncStr(firm.gstin, 15).toUpperCase(),
    logo,
  };
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
      const createdAt = existingSnap.data().createdAt as Timestamp | undefined;
      return { id, ...clean, createdAt };
    }
    await setDoc(ref, {
      id,
      ownerId: uid,
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...clean, createdAt: Timestamp.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createNewFirm(uid: string, profile: BusinessProfile): Promise<FirmSummary> {
  const id = safeId('f');
  // Master Gate: create parent /users/{uid}/firms/{firmId} document BEFORE any subcollection writes.
  const summary = await saveFirmSummary(uid, {
    id,
    name: profile.name,
    phone: profile.phone,
    gstin: profile.gstin,
    logo: profile.logo,
  });
  await saveProfile(uid, profile, id);
  await saveSettings(uid, { ...DEFAULT_SETTINGS }, id);
  return summary;
}

export async function deleteFirm(uid: string, firmId: string): Promise<void> {
  const id = sanitizeId(firmId, '');
  if (!id || id === DEFAULT_FIRM_ID) return;

  const listCols = ['pnlPeriods', 'customers', 'suppliers', 'items', 'sales', 'purchases', 'customerPayments'];
  for (const col of listCols) {
    const path = firmPath(uid, id, col);
    try {
      const q = query(firmColRef(uid, id, col), where('ownerId', '==', uid), limit(LIST_LIMIT));
      const snap = await getDocs(q);
      for (let i = 0; i < snap.docs.length; i += 300) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 300).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }

  const singletons: Array<[string, string]> = [
    ['profile', 'business'],
    ['settings', 'preferences'],
    ['settings', 'bank'],
    ['settings', 'payments'],
  ];
  for (const [col, docId] of singletons) {
    const path = firmPath(uid, id, col, docId);
    try {
      await deleteDoc(firmDocRef(uid, id, col, docId));
    } catch (err) {
      // Ignore if singleton was never created
      const code = (err as { code?: string })?.code;
      if (code !== 'not-found') {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }

  const path = `users/${uid}/firms/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'firms', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function ensureUserAccount(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const email = truncStr(user.email || '', 160);
    const displayName = truncStr(user.displayName || '', 120);
    const photoURL = truncStr(user.photoURL || '', 500);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (
        existing.email !== email ||
        existing.displayName !== displayName ||
        existing.photoURL !== photoURL
      ) {
        await updateDoc(ref, {
          email,
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    if (isFirestoreOfflineError(err)) return;
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function cleanBillItems(items: BillRecord['items']) {
  return (Array.isArray(items) ? items : []).slice(0, 100).map((i) => ({
    name: truncStr(i.name, 150) || 'Item',
    hsn: truncStr(i.hsn, 20),
    q: Number.isFinite(i.q) ? i.q : 0,
    u: truncStr(i.u || 'Pcs', 20),
    r: truncStr(i.r, 24),
    wt: (i.wt === '0' ? '0' : '1') as '0' | '1',
    tx: Math.min(17, Math.max(0, Math.round(N(i.tx)))),
    base: Number.isFinite(i.base) ? i.base : 0,
    sub: Number.isFinite(i.sub) ? i.sub : 0,
    dp: Number.isFinite(i.dp) ? i.dp : 0,
    da: Number.isFinite(i.da) ? i.da : 0,
    ta: Number.isFinite(i.ta) ? i.ta : 0,
    total: Number.isFinite(i.total) ? i.total : 0,
    mu: truncStr(i.mu, 20),
    iu: truncStr(i.iu, 20),
    per: Number.isFinite(i.per) && i.per >= 0 ? i.per : 0,
  }));
}

function toDocBill(uid: string, bill: BillRecord, isPurchase: boolean) {
  const pic = bill.pic && bill.pic.startsWith('data:image/') ? truncStr(bill.pic, 120000) : '';
  const base = {
    id: sanitizeId(bill.id, isPurchase ? 'p' : 's'),
    ownerId: uid,
    pre: truncStr(bill.pre, 40),
    no: truncStr(bill.no || (isPurchase ? '' : '1'), 30),
    date: /^\d{4}-\d{2}-\d{2}$/.test(bill.date) ? bill.date : new Date().toLocaleDateString('en-CA'),
    cust: truncStr(bill.cust, 150),
    cph: truncStr(bill.cph, 25),
    eway: truncStr(bill.eway, 40),
    ship: truncStr(bill.ship, 400),
    items: cleanBillItems(bill.items),
    tot: truncStr(bill.tot, 24),
    total: Number.isFinite(bill.total) && bill.total >= 0 ? bill.total : 0,
    rc: Boolean(bill.rc),
    rv: truncStr(bill.rv, 24),
    prev: truncStr(bill.prev, 24),
    due: Number.isFinite(bill.due) ? bill.due : 0,
    pay: truncStr(bill.pay, 60),
    state: truncStr(bill.state, 80),
    note: truncStr(bill.note, 600),
    pic,
    fileName: truncStr(bill.file?.name || '', 160),
    fileData: truncStr(bill.file?.data || '', 150000),
    tt: truncStr(bill.tt, 120),
    terms: truncStr(bill.terms, 1000),
    cash: Boolean(bill.cash),
  };
  if (isPurchase) {
    return {
      ...base,
      gstin: truncStr(bill.gstin || '', 15).toUpperCase(),
    };
  }
  return base;
}

function fromDocBill(d: Record<string, unknown>): BillRecord {
  const fileName = String(d.fileName ?? '');
  const fileData = String(d.fileData ?? '');
  return {
    id: String(d.id ?? ''),
    pre: String(d.pre ?? ''),
    no: String(d.no ?? ''),
    date: String(d.date ?? ''),
    cust: String(d.cust ?? ''),
    cph: String(d.cph ?? ''),
    gstin: d.gstin !== undefined ? String(d.gstin) : undefined,
    eway: String(d.eway ?? ''),
    ship: String(d.ship ?? ''),
    items: Array.isArray(d.items) ? (d.items as BillRecord['items']) : [],
    tot: String(d.tot ?? ''),
    total: N(d.total),
    rc: Boolean(d.rc),
    rv: String(d.rv ?? ''),
    prev: String(d.prev ?? ''),
    due: N(d.due),
    pay: String(d.pay ?? 'Cash'),
    state: String(d.state ?? 'Select state'),
    note: String(d.note ?? ''),
    pic: String(d.pic ?? ''),
    file: fileName && fileData ? { name: fileName, data: fileData } : null,
    tt: String(d.tt ?? 'Sale invoice'),
    terms: String(d.terms ?? ''),
    cash: Boolean(d.cash),
    createdAt: d.createdAt instanceof Timestamp ? d.createdAt : undefined,
  };
}

export async function loadAllBillingData(
  uid: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<BillingSnapshot> {
  let offlineErrorCount = 0;

  const readDoc = async (col: string, id: string) => {
    const path = firmPath(uid, firmId, col, id);
    try {
      return await getDoc(firmDocRef(uid, firmId, col, id));
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        offlineErrorCount += 1;
        return null;
      }
      handleFirestoreError(err, OperationType.GET, path);
    }
  };

  const readList = async (col: string, maxRows = LIST_LIMIT) => {
    const path = firmPath(uid, firmId, col);
    try {
      const q = query(firmColRef(uid, firmId, col), where('ownerId', '==', uid), limit(maxRows));
      return await getDocs(q);
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        offlineErrorCount += 1;
        return null;
      }
      handleFirestoreError(err, OperationType.LIST, path);
    }
  };

  const [
    profileSnap,
    settingsSnap,
    bankSnap,
    paymentsSnap,
    pnlSnap,
    custSnap,
    supSnap,
    itemSnap,
    saleSnap,
    purSnap,
    custPaySnap,
  ] = await Promise.all([
    readDoc('profile', 'business'),
    readDoc('settings', 'preferences'),
    readDoc('settings', 'bank'),
    readDoc('settings', 'payments'),
    readList('pnlPeriods'),
    readList('customers'),
    readList('suppliers'),
    readList('items'),
    readList('sales'),
    readList('purchases'),
    readList('customerPayments', PAYMENT_LIST_LIMIT),
  ]);

  if (
    offlineErrorCount > 0 ||
    !profileSnap ||
    !settingsSnap ||
    !bankSnap ||
    !paymentsSnap ||
    !pnlSnap ||
    !custSnap ||
    !supSnap ||
    !itemSnap ||
    !saleSnap ||
    !purSnap ||
    !custPaySnap
  ) {
    throw new FirestoreOfflineError();
  }

  const profileData = profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : null;
  const profile: BusinessProfile = profileData
    ? {
        name: String(profileData.name ?? ''),
        gstin: String(profileData.gstin ?? ''),
        phone: String(profileData.phone ?? ''),
        phone2: String(profileData.phone2 ?? ''),
        email: String(profileData.email ?? ''),
        address: String(profileData.address ?? ''),
        pin: String(profileData.pin ?? ''),
        desc: String(profileData.desc ?? ''),
        logo: String(profileData.logo ?? ''),
        sign: String(profileData.sign ?? ''),
      }
    : { ...EMPTY_PROFILE };

  const settingsData = settingsSnap.exists() ? (settingsSnap.data() as Record<string, unknown>) : null;
  const settings: AppSettings = settingsData
    ? {
        pre: String(settingsData.pre ?? ''),
        terms: String(settingsData.terms ?? DEFAULT_SETTINGS.terms),
        dark:
          settingsData.dark === 'light' || settingsData.dark === 'dark' ? settingsData.dark : '',
      }
    : { ...DEFAULT_SETTINGS };

  const bankData = bankSnap.exists() ? (bankSnap.data() as Record<string, unknown>) : null;
  const bank: BankDetails = bankData
    ? {
        bn: String(bankData.bn ?? ''),
        ac: String(bankData.ac ?? ''),
        ifsc: String(bankData.ifsc ?? ''),
        hold: String(bankData.hold ?? ''),
      }
    : { ...EMPTY_BANK };

  const paymentsData = paymentsSnap.exists() ? (paymentsSnap.data() as Record<string, unknown>) : null;
  const payments: string[] = Array.isArray(paymentsData?.list)
    ? paymentsData.list.map(String).filter(Boolean).slice(0, 50)
    : [];

  const pnl: Record<string, PnlAmounts> = {};
  pnlSnap.docs.forEach((ds) => {
    const d = ds.data();
    pnl[ds.id] = {
      os: String(d.os ?? ''),
      cs: String(d.cs ?? ''),
      de: String(d.de ?? ''),
      ie: String(d.ie ?? ''),
      oi: String(d.oi ?? ''),
    };
  });

  const customers: Customer[] = custSnap.docs.map((ds) => {
    const d = ds.data();
    return {
      id: ds.id,
      name: String(d.name ?? ''),
      phone: String(d.phone ?? ''),
      gstin: String(d.gstin ?? ''),
      addr: String(d.addr ?? ''),
      ship: String(d.ship ?? ''),
      email: String(d.email ?? ''),
    };
  });

  const suppliers: Supplier[] = supSnap.docs.map((ds) => {
    const d = ds.data();
    return {
      id: ds.id,
      name: String(d.name ?? ''),
      gstin: String(d.gstin ?? ''),
      phone: String(d.phone ?? ''),
      ob: String(d.ob ?? ''),
      asof: String(d.asof ?? ''),
      dir: d.dir === 'recv' ? 'recv' : 'pay',
      addr: String(d.addr ?? ''),
      email: String(d.email ?? ''),
    };
  });

  const items: ProductItem[] = itemSnap.docs.map((ds) => {
    const d = ds.data();
    return {
      id: ds.id,
      name: String(d.name ?? ''),
      hsn: String(d.hsn ?? ''),
      u: String(d.u ?? 'Pcs'),
      r: String(d.r ?? ''),
      wt: d.wt === '0' ? '0' : '1',
      tx: Math.min(17, Math.max(0, Math.round(N(d.tx)))),
      mu: String(d.mu ?? ''),
      iu: String(d.iu ?? ''),
      per: Math.max(0, N(d.per)),
      su: String(d.su ?? ''),
      oq: String(d.oq ?? ''),
      cp: String(d.cp ?? ''),
      min: String(d.min ?? ''),
      cat: String(d.cat ?? ''),
      off: Boolean(d.off),
    };
  });

  const sales = saleSnap.docs.map((ds) => fromDocBill({ ...ds.data(), id: ds.id }));
  const purchases = purSnap.docs.map((ds) => fromDocBill({ ...ds.data(), id: ds.id }));
  const customerPayments = sortPaymentsNewestFirst(
    custPaySnap.docs.map((ds) => fromDocCustomerPayment({ ...ds.data(), id: ds.id })),
  );

  return {
    profile,
    settings,
    bank,
    payments,
    customerPayments,
    pnl,
    customers,
    suppliers,
    items,
    sales,
    purchases,
  };
}

export async function saveProfile(
  uid: string,
  profile: BusinessProfile,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<FirmSummary> {
  const path = firmPath(uid, firmId, 'profile', 'business');
  try {
    const logo = profile.logo && profile.logo.startsWith('data:image/') ? truncStr(profile.logo, 95000) : '';
    const sign = profile.sign && profile.sign.startsWith('data:image/') ? truncStr(profile.sign, 95000) : '';
    // Keep the parent firm summary doc created/updated in sync with profile metadata.
    const summary = await saveFirmSummary(uid, {
      id: firmId,
      name: profile.name,
      phone: profile.phone,
      gstin: profile.gstin,
      logo,
    });
    await setDoc(firmDocRef(uid, firmId, 'profile', 'business'), {
      ownerId: uid,
      name: truncStr(profile.name, 150),
      gstin: truncStr(profile.gstin, 15).toUpperCase(),
      phone: truncStr(profile.phone, 20),
      phone2: truncStr(profile.phone2, 20),
      email: truncStr(profile.email, 160),
      address: truncStr(profile.address, 400),
      pin: truncStr(profile.pin, 6),
      desc: truncStr(profile.desc, 500),
      logo,
      sign,
      updatedAt: serverTimestamp(),
    });
    return summary;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveSettings(
  uid: string,
  settings: AppSettings,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'settings', 'preferences');
  try {
    await setDoc(firmDocRef(uid, firmId, 'settings', 'preferences'), {
      ownerId: uid,
      pre: truncStr(settings.pre, 40),
      terms: truncStr(settings.terms, 1000),
      dark: settings.dark === 'light' || settings.dark === 'dark' ? settings.dark : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveBank(
  uid: string,
  bank: BankDetails,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'settings', 'bank');
  try {
    await setDoc(firmDocRef(uid, firmId, 'settings', 'bank'), {
      ownerId: uid,
      bn: truncStr(bank.bn, 120),
      ac: truncStr(bank.ac, 40),
      ifsc: truncStr(bank.ifsc, 20),
      hold: truncStr(bank.hold, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function savePayments(
  uid: string,
  list: string[],
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'settings', 'payments');
  try {
    const clean = [...new Set(list.map((v) => truncStr(v.trim(), 60)).filter(Boolean))].slice(0, 50);
    await setDoc(firmDocRef(uid, firmId, 'settings', 'payments'), {
      ownerId: uid,
      list: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function savePnlPeriod(
  uid: string,
  periodKey: string,
  val: PnlAmounts,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const safeKey = sanitizeId(periodKey, 'period');
  const path = firmPath(uid, firmId, 'pnlPeriods', safeKey);
  try {
    await setDoc(firmDocRef(uid, firmId, 'pnlPeriods', safeKey), {
      ownerId: uid,
      os: truncStr(val.os, 24),
      cs: truncStr(val.cs, 24),
      de: truncStr(val.de, 24),
      ie: truncStr(val.ie, 24),
      oi: truncStr(val.oi, 24),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveCustomer(
  uid: string,
  c: Customer,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<Customer> {
  const id = sanitizeId(c.id, 'c');
  const path = firmPath(uid, firmId, 'customers', id);
  const clean: Customer = {
    id,
    name: truncStr(c.name, 150),
    phone: truncStr(c.phone, 25),
    gstin: truncStr(c.gstin, 15).toUpperCase(),
    addr: truncStr(c.addr, 400),
    ship: truncStr(c.ship, 400),
    email: truncStr(c.email, 160),
  };
  try {
    await setDoc(firmDocRef(uid, firmId, 'customers', id), {
      ...clean,
      ownerId: uid,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCustomer(
  uid: string,
  id: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'customers', id);
  try {
    await deleteDoc(firmDocRef(uid, firmId, 'customers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveSupplier(
  uid: string,
  s: Supplier,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<Supplier> {
  const id = sanitizeId(s.id, 'v');
  const path = firmPath(uid, firmId, 'suppliers', id);
  const clean: Supplier = {
    id,
    name: truncStr(s.name, 150),
    gstin: truncStr(s.gstin, 15).toUpperCase(),
    phone: truncStr(s.phone, 25),
    ob: truncStr(s.ob, 24),
    asof: truncStr(s.asof, 16),
    dir: s.dir === 'recv' ? 'recv' : 'pay',
    addr: truncStr(s.addr, 400),
    email: truncStr(s.email, 160),
  };
  try {
    await setDoc(firmDocRef(uid, firmId, 'suppliers', id), {
      ...clean,
      ownerId: uid,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSupplier(
  uid: string,
  id: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'suppliers', id);
  try {
    await deleteDoc(firmDocRef(uid, firmId, 'suppliers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveItem(
  uid: string,
  item: ProductItem,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<ProductItem> {
  const id = sanitizeId(item.id, 'it');
  const path = firmPath(uid, firmId, 'items', id);
  const clean: ProductItem = {
    id,
    name: truncStr(item.name, 150),
    hsn: truncStr(item.hsn, 20),
    u: truncStr(item.u || 'Pcs', 20),
    r: truncStr(item.r, 24),
    wt: item.wt === '0' ? '0' : '1',
    tx: Math.min(17, Math.max(0, Math.round(N(item.tx)))),
    mu: truncStr(item.mu, 20),
    iu: truncStr(item.iu, 20),
    per: Number.isFinite(item.per) && item.per >= 0 ? item.per : 0,
    su: truncStr(item.su, 20),
    oq: truncStr(item.oq, 24),
    cp: truncStr(item.cp, 24),
    min: truncStr(item.min, 24),
    cat: truncStr(item.cat, 80),
    off: Boolean(item.off),
  };
  try {
    await setDoc(firmDocRef(uid, firmId, 'items', id), {
      ...clean,
      ownerId: uid,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveSale(
  uid: string,
  bill: BillRecord,
  isExisting: boolean,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<BillRecord> {
  const payload = toDocBill(uid, bill, false);
  const path = firmPath(uid, firmId, 'sales', payload.id);
  const ref = firmDocRef(uid, firmId, 'sales', payload.id);
  try {
    if (isExisting && bill.createdAt) {
      const { id: _id, ownerId: _owner, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      return { ...bill, id: payload.id, createdAt: bill.createdAt };
    }
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { id: _id, ownerId: _owner, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      const createdAt = existingSnap.data().createdAt as Timestamp | undefined;
      return { ...bill, id: payload.id, createdAt };
    }
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...bill, id: payload.id, createdAt: Timestamp.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSale(
  uid: string,
  id: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'sales', id);
  try {
    await deleteDoc(firmDocRef(uid, firmId, 'sales', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function savePurchase(
  uid: string,
  bill: BillRecord,
  isExisting: boolean,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<BillRecord> {
  const payload = toDocBill(uid, bill, true);
  const path = firmPath(uid, firmId, 'purchases', payload.id);
  const ref = firmDocRef(uid, firmId, 'purchases', payload.id);
  try {
    if (isExisting && bill.createdAt) {
      const { id: _id, ownerId: _owner, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      return { ...bill, id: payload.id, createdAt: bill.createdAt };
    }
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { id: _id, ownerId: _owner, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      const createdAt = existingSnap.data().createdAt as Timestamp | undefined;
      return { ...bill, id: payload.id, createdAt };
    }
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...bill, id: payload.id, createdAt: Timestamp.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePurchase(
  uid: string,
  id: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'purchases', id);
  try {
    await deleteDoc(firmDocRef(uid, firmId, 'purchases', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function toDocCustomerPayment(uid: string, p: CustomerPayment) {
  const id = sanitizeId(p.id, 'pay');
  const billId = sanitizeId(p.billId, 's');
  const method: PaymentMethod = normalizePaymentMethod(p.method);
  const rawChequeStatus = String(p.chequeStatus ?? '');
  const chequeStatus: ChequeStatus =
    method === 'Cheque'
      ? rawChequeStatus === 'cleared' || rawChequeStatus === 'bounced'
        ? rawChequeStatus
        : 'pending'
      : '';
  const today = todayIso();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : today;
  const recordedDate = /^\d{4}-\d{2}-\d{2}$/.test(p.recordedDate) ? p.recordedDate : today;
  const chequeDate =
    method === 'Cheque' && /^\d{4}-\d{2}-\d{2}$/.test(p.chequeDate) ? p.chequeDate : '';
  const clearedDate =
    method === 'Cheque' && chequeStatus === 'cleared'
      ? /^\d{4}-\d{2}-\d{2}$/.test(p.clearedDate || '')
        ? String(p.clearedDate)
        : today
      : method !== 'Cheque' && /^\d{4}-\d{2}-\d{2}$/.test(p.clearedDate || '')
        ? String(p.clearedDate)
        : '';
  const amount = Math.min(1000000000, Math.max(0.01, R(N(p.amount))));

  return {
    id,
    ownerId: uid,
    billId,
    billNo: truncStr(p.billNo, 70),
    customerId: truncStr(p.customerId, 128),
    customerName: truncStr(p.customerName, 150) || 'Customer',
    amount,
    method,
    date,
    recordedDate,
    referenceId: truncStr(p.referenceId, 120),
    remarks: truncStr(p.remarks, 500),
    chequeNumber: method === 'Cheque' ? truncStr(p.chequeNumber, 60) : '',
    chequeBank: method === 'Cheque' ? truncStr(p.chequeBank, 120) : '',
    chequeDate,
    chequeStatus,
    clearedDate,
  };
}

function fromDocCustomerPayment(d: Record<string, unknown>): CustomerPayment {
  const method: PaymentMethod = normalizePaymentMethod(String(d.method ?? 'Cash'));
  const rawStatus = String(d.chequeStatus ?? '');
  const chequeStatus: ChequeStatus =
    method === 'Cheque'
      ? rawStatus === 'cleared' || rawStatus === 'bounced'
        ? rawStatus
        : 'pending'
      : '';
  return {
    id: String(d.id ?? ''),
    billId: String(d.billId ?? ''),
    billNo: String(d.billNo ?? ''),
    customerId: String(d.customerId ?? ''),
    customerName: String(d.customerName ?? ''),
    amount: R(N(d.amount)),
    method,
    date: String(d.date ?? todayIso()),
    recordedDate: String(d.recordedDate ?? d.date ?? todayIso()),
    referenceId: String(d.referenceId ?? ''),
    remarks: String(d.remarks ?? ''),
    chequeNumber: String(d.chequeNumber ?? ''),
    chequeBank: String(d.chequeBank ?? ''),
    chequeDate: String(d.chequeDate ?? ''),
    chequeStatus,
    clearedDate: String(d.clearedDate ?? ''),
    createdAt: d.createdAt instanceof Timestamp ? d.createdAt : undefined,
    updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt : undefined,
  };
}

export async function saveCustomerPayment(
  uid: string,
  payment: CustomerPayment,
  isExisting: boolean,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<CustomerPayment> {
  const payload = toDocCustomerPayment(uid, payment);
  const path = firmPath(uid, firmId, 'customerPayments', payload.id);
  const ref = firmDocRef(uid, firmId, 'customerPayments', payload.id);
  try {
    if (isExisting && payment.createdAt) {
      const { id: _id, ownerId: _owner, billId: _billId, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      return {
        ...payload,
        createdAt: payment.createdAt,
        updatedAt: Timestamp.now(),
      };
    }
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { id: _id, ownerId: _owner, billId: _billId, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      const createdAt = existingSnap.data().createdAt as Timestamp | undefined;
      return {
        ...payload,
        createdAt,
        updatedAt: Timestamp.now(),
      };
    }
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...payload,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCustomerPayment(
  uid: string,
  id: string,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  const path = firmPath(uid, firmId, 'customerPayments', id);
  try {
    await deleteDoc(firmDocRef(uid, firmId, 'customerPayments', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function restoreBackupToCloud(
  uid: string,
  backup: BackupPayload,
  current: BillingSnapshot,
  onProgress: (msg: string) => void,
  firmId: string = DEFAULT_FIRM_ID,
): Promise<void> {
  onProgress('Restoring profile & settings…');
  await saveProfile(uid, backup.profile, firmId);
  await saveSettings(uid, backup.settings || DEFAULT_SETTINGS, firmId);
  await saveBank(uid, backup.bank || EMPTY_BANK, firmId);
  const mergedPayments = [...new Set([...current.payments, ...(backup.payments || [])])];
  await savePayments(uid, mergedPayments, firmId);

  const byNameCust = new Map<string, Customer>();
  for (const c of current.customers) byNameCust.set(c.name.toLowerCase(), c);
  for (const raw of backup.customers || []) {
    const existing = byNameCust.get(raw.name.toLowerCase());
    byNameCust.set(raw.name.toLowerCase(), {
      id: existing?.id || sanitizeId((raw as Partial<Customer>).id, 'c'),
      name: raw.name,
      phone: raw.phone || existing?.phone || '',
      gstin: (raw.gstin || existing?.gstin || '').toUpperCase(),
      addr: raw.addr || existing?.addr || '',
      ship: raw.ship || existing?.ship || '',
      email: raw.email || existing?.email || '',
    });
  }

  const byNameSup = new Map<string, Supplier>();
  for (const s of current.suppliers) byNameSup.set(s.name.toLowerCase(), s);
  for (const raw of backup.suppliers || []) {
    const existing = byNameSup.get(raw.name.toLowerCase());
    byNameSup.set(raw.name.toLowerCase(), {
      id: existing?.id || sanitizeId((raw as Partial<Supplier>).id, 'v'),
      name: raw.name,
      gstin: (raw.gstin || existing?.gstin || '').toUpperCase(),
      phone: raw.phone || existing?.phone || '',
      ob: raw.ob ?? existing?.ob ?? '',
      asof: raw.asof ?? existing?.asof ?? '',
      dir: raw.dir === 'recv' ? 'recv' : existing?.dir || 'pay',
      addr: raw.addr || existing?.addr || '',
      email: raw.email || existing?.email || '',
    });
  }

  const byNameItem = new Map<string, ProductItem>();
  for (const it of current.items) byNameItem.set(it.name.toLowerCase(), it);
  for (const raw of backup.items || []) {
    const existing = byNameItem.get(raw.name.toLowerCase());
    byNameItem.set(raw.name.toLowerCase(), {
      id: existing?.id || sanitizeId((raw as Partial<ProductItem>).id, 'it'),
      name: raw.name,
      hsn: raw.hsn || existing?.hsn || '',
      u: raw.u || existing?.u || 'Pcs',
      r: raw.r ?? existing?.r ?? '',
      wt: raw.wt === '0' ? '0' : '1',
      tx: Math.min(17, Math.max(0, Math.round(N(raw.tx ?? existing?.tx ?? 0)))),
      mu: raw.mu || existing?.mu || '',
      iu: raw.iu || existing?.iu || '',
      per: Math.max(0, N(raw.per ?? existing?.per ?? 0)),
      su: raw.su || existing?.su || '',
      oq: raw.oq ?? existing?.oq ?? '',
      cp: raw.cp ?? existing?.cp ?? '',
      min: raw.min ?? existing?.min ?? '',
      cat: raw.cat || existing?.cat || '',
      off: Boolean(raw.off),
    });
  }

  // Write customers, suppliers, items in batches (max 400 per batch)
  const commitOps = async (ops: Array<{ col: string; id: string; data: Record<string, unknown> }>) => {
    for (let i = 0; i < ops.length; i += 300) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 300)) {
        batch.set(firmDocRef(uid, firmId, op.col, op.id), {
          ...op.data,
          ownerId: uid,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, firmPath(uid, firmId, 'batch'));
      }
    }
  };

  onProgress('Restoring parties & items…');
  await commitOps([
    ...[...byNameCust.values()].map((c) => ({ col: 'customers', id: c.id, data: { ...c } })),
    ...[...byNameSup.values()].map((s) => ({ col: 'suppliers', id: s.id, data: { ...s } })),
    ...[...byNameItem.values()].map((it) => ({ col: 'items', id: it.id, data: { ...it } })),
    ...Object.entries(backup.pnl || {}).map(([k, v]) => ({
      col: 'pnlPeriods',
      id: sanitizeId(k, 'period'),
      data: {
        os: truncStr(v.os, 24),
        cs: truncStr(v.cs, 24),
        de: truncStr(v.de, 24),
        ie: truncStr(v.ie, 24),
        oi: truncStr(v.oi, 24),
      },
    })),
  ]);

  let count = 0;
  for (const s of backup.sales || []) {
    onProgress(`Restoring sale ${++count} of ${backup.sales.length}…`);
    await saveSale(uid, s, false, firmId);
  }
  count = 0;
  for (const p of backup.purchases || []) {
    onProgress(`Restoring purchase ${++count} of ${backup.purchases.length}…`);
    await savePurchase(uid, p, false, firmId);
  }
  if (Array.isArray(backup.customerPayments) && backup.customerPayments.length > 0) {
    count = 0;
    for (const cp of backup.customerPayments) {
      onProgress(`Restoring payment ${++count} of ${backup.customerPayments.length}…`);
      await saveCustomerPayment(uid, cp, false, firmId);
    }
  }
}
