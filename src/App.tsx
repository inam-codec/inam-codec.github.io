import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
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
  type GstReportName,
  type InitialPaymentDraft,
  type PnlAmounts,
  type ProductItem,
  type ScreenId,
  type Supplier,
} from './types/billing';
import { auth, googleProvider, isFirestoreOfflineError } from './lib/firebase';
import {
  applyTheme,
  createNewFirm,
  deleteCustomer,
  deleteCustomerPayment,
  deleteFirm,
  deletePurchase,
  deleteSale,
  deleteSupplier,
  ensureUserAccount,
  loadAllBillingData,
  loadFirms,
  restoreBackupToCloud,
  saveBank,
  saveCustomer,
  saveCustomerPayment,
  saveFirmSummary,
  saveItem,
  savePayments,
  savePnlPeriod,
  saveProfile,
  savePurchase,
  saveSale,
  saveSettings,
  saveSupplier,
} from './lib/billingService';
import {
  computeBillPaymentSummary,
  computePaymentAllocation,
  computePreviousBalanceForBill,
  isConfirmedPayment,
  legacyPaidAmount,
  normalizePaymentMethod,
  sortPaymentsNewestFirst,
  syncBillWithPayments,
} from './lib/creditHelpers';
import {
  clearUserCache,
  readCachedFirms,
  readCachedSnapshot,
  removeCachedFirmSnapshot,
  writeCachedFirms,
  writeCachedSnapshot,
} from './lib/localCache';
import { canvasToPdfBlob, downloadBlob, N, R, safeId, shareOrDownload, todayIso } from './lib/format';
import { renderSaleInvoiceCanvas } from './lib/pdfRenderer';
import { AuthGate } from './components/AuthGate';
import { BillEditorView } from './components/BillEditorView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirmsView } from './components/FirmsView';
import { GeneralReportsView } from './components/GeneralReportsView';
import { GstReportsView } from './components/GstReportsView';
import { HomeView } from './components/HomeView';
import { InvoicePreviewView } from './components/InvoicePreviewView';
import { CustomerEditorView, SupplierEditorView } from './components/PartyEditorView';
import { OfflineBanner } from './components/OfflineBanner';
import { PartyStatementView } from './components/PartyStatementView';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { PaymentModal } from './components/PaymentModal';
import { PaymentReceiptModal } from './components/PaymentReceiptModal';
import { ProfileView } from './components/ProfileView';
import { PurchaseListView } from './components/PurchaseListView';
import { SaleReportView } from './components/SaleReportView';
import {
  BackupView,
  SettingsView,
  validateBackupJson,
} from './components/SettingsBackupViews';
import { buildBillRecordFromScan, type ScannedBillData } from './lib/billScanner';
import { ScanBillModal } from './components/ScanBillModal';
import { SheetModal, type SheetAction } from './components/SheetModal';
import { StockSummaryView } from './components/StockSummaryView';
import { Toast } from './components/Toast';

const activeFirmStorageKey = (uid: string) => `xotific_active_firm_${uid}`;

function readStoredFirmId(uid: string): string {
  try {
    return localStorage.getItem(activeFirmStorageKey(uid)) || '';
  } catch {
    return '';
  }
}

function writeStoredFirmId(uid: string, firmId: string): void {
  try {
    localStorage.setItem(activeFirmStorageKey(uid), firmId);
  } catch {
    // ignore storage errors
  }
}

type HomeTab = 'tx' | 'parties' | 'menu';

interface NavHistoryState {
  __xotific: true;
  depth: number;
  screen: ScreenId;
  homeTab: HomeTab;
  sheetOpen?: boolean;
  exitGuard?: boolean;
}

const EMPTY_SNAPSHOT: BillingSnapshot = {
  profile: EMPTY_PROFILE,
  settings: DEFAULT_SETTINGS,
  bank: EMPTY_BANK,
  payments: [],
  customerPayments: [],
  pnl: {},
  customers: [],
  suppliers: [],
  items: [],
  sales: [],
  purchases: [],
};

function BillingApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const lastSyncRef = useRef<number>(0);
  const cacheReadyRef = useRef<boolean>(false);
  const [data, setData] = useState<BillingSnapshot>(EMPTY_SNAPSHOT);
  const [firms, setFirms] = useState<FirmSummary[]>([]);
  const [activeFirmId, setActiveFirmId] = useState<string>(DEFAULT_FIRM_ID);

  const [screen, setScreen] = useState<ScreenId>('home');
  const [homeTab, setHomeTab] = useState<HomeTab>('tx');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [sheet, setSheet] = useState<{ title: string; actions: SheetAction[] } | null>(null);

  // Navigation history refs so popstate and rapid actions never see stale values
  const navDepthRef = useRef(1);
  const screenRef = useRef<ScreenId>('home');
  const homeTabRef = useRef<HomeTab>('tx');
  const sheetRef = useRef<{ title: string; actions: SheetAction[] } | null>(null);
  const activeBillRef = useRef<BillRecord | null>(null);
  const previewSaleRef = useRef<BillRecord | null>(null);
  const lastBackPressRef = useRef<number>(0);

  // Navigation context state
  const [billMode, setBillMode] = useState<'sale' | 'purchase'>('sale');
  const [activeBill, setActiveBill] = useState<BillRecord | null>(null);
  const [activeBillKey, setActiveBillKey] = useState(0);
  const [previewSale, setPreviewSale] = useState<BillRecord | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [partyPreset, setPartyPreset] = useState<{ name: string; phone: string }>({
    name: '',
    phone: '',
  });
  const [partyReturnTo, setPartyReturnTo] = useState<'bill' | 'parties'>('parties');
  const [supplierReturnTo, setSupplierReturnTo] = useState<'bill' | 'purchaseList'>('purchaseList');
  const [statementParty, setStatementParty] = useState('');
  const [genMode, setGenMode] = useState<'pr' | 'pl'>('pl');
  const [gstName, setGstName] = useState<GstReportName>('GSTR-1');
  const [scanModal, setScanModal] = useState<{
    open: boolean;
    defaultMode: 'auto' | 'sale' | 'purchase';
  }>({ open: false, defaultMode: 'auto' });
  const [paymentModal, setPaymentModal] = useState<{
    open: boolean;
    bill: BillRecord | null;
    editing: CustomerPayment | null;
  }>({ open: false, bill: null, editing: null });
  const [receiptModal, setReceiptModal] = useState<{
    open: boolean;
    payment: CustomerPayment | null;
    bill: BillRecord | null;
  }>({ open: false, payment: null, bill: null });
  const [paymentHistoryConfig, setPaymentHistoryConfig] = useState<{
    title?: string;
    initialStatusFilter?: 'all' | 'confirmed' | 'pending' | 'bounced';
    initialBillId?: string;
    readOnly?: boolean;
  }>({});

  useEffect(() => {
    activeBillRef.current = activeBill;
  }, [activeBill]);

  useEffect(() => {
    previewSaleRef.current = previewSale;
  }, [previewSale]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3000);
  }, []);

  const openSheet = useCallback((next: { title: string; actions: SheetAction[] }) => {
    lastBackPressRef.current = 0;
    const wasOpen = sheetRef.current !== null;
    sheetRef.current = next;
    setSheet(next);
    const cur = window.history.state as Partial<NavHistoryState> | null;
    if (!wasOpen && !cur?.sheetOpen) {
      const curDepth =
        cur?.__xotific && typeof cur.depth === 'number' ? cur.depth : navDepthRef.current;
      const nextDepth = Math.max(1, curDepth) + 1;
      const entry: NavHistoryState = {
        __xotific: true,
        depth: nextDepth,
        screen: screenRef.current,
        homeTab: homeTabRef.current,
        sheetOpen: true,
      };
      window.history.pushState(entry, '', window.location.href);
      navDepthRef.current = nextDepth;
    }
  }, []);

  const closeSheet = useCallback(() => {
    if (!sheetRef.current) return;
    lastBackPressRef.current = 0;
    sheetRef.current = null;
    setSheet(null);
    const cur = window.history.state as Partial<NavHistoryState> | null;
    if (cur?.__xotific && cur.sheetOpen) {
      window.history.back();
    }
  }, []);

  const goScreen = useCallback((s: ScreenId, opts?: { replace?: boolean; homeTab?: HomeTab }) => {
    lastBackPressRef.current = 0;
    const cur = window.history.state as Partial<NavHistoryState> | null;
    const wasSheetOpen = Boolean(cur?.__xotific && cur.sheetOpen);
    sheetRef.current = null;
    setSheet(null);

    const nextTab = opts?.homeTab ?? homeTabRef.current;
    const samePlace = s === screenRef.current && nextTab === homeTabRef.current && !wasSheetOpen;

    screenRef.current = s;
    homeTabRef.current = nextTab;
    setScreen(s);
    if (opts?.homeTab) setHomeTab(opts.homeTab);

    if (!samePlace) {
      const curDepth =
        cur?.__xotific && typeof cur.depth === 'number' ? cur.depth : navDepthRef.current;
      if ((opts?.replace && curDepth >= 1) || wasSheetOpen) {
        const safeDepth = Math.max(1, curDepth);
        const entry: NavHistoryState = {
          __xotific: true,
          depth: safeDepth,
          screen: s,
          homeTab: nextTab,
        };
        window.history.replaceState(entry, '', window.location.href);
        navDepthRef.current = safeDepth;
      } else {
        const nextDepth = Math.max(0, curDepth) + 1;
        const entry: NavHistoryState = {
          __xotific: true,
          depth: nextDepth,
          screen: s,
          homeTab: nextTab,
        };
        window.history.pushState(entry, '', window.location.href);
        navDepthRef.current = nextDepth;
      }
    }

    window.scrollTo(0, 0);
  }, []);

  const changeHomeTab = useCallback((tab: HomeTab) => {
    if (tab === homeTabRef.current && screenRef.current === 'home') return;
    lastBackPressRef.current = 0;
    homeTabRef.current = tab;
    setHomeTab(tab);
    if (screenRef.current !== 'home') return;

    const cur = window.history.state as Partial<NavHistoryState> | null;
    const curDepth =
      cur?.__xotific && typeof cur.depth === 'number' ? cur.depth : navDepthRef.current;
    const nextDepth = Math.max(1, curDepth) + 1;
    const entry: NavHistoryState = {
      __xotific: true,
      depth: nextDepth,
      screen: 'home',
      homeTab: tab,
    };
    window.history.pushState(entry, '', window.location.href);
    navDepthRef.current = nextDepth;
  }, []);

  const goBack = useCallback(
    (fallbackScreen: ScreenId = 'home', fallbackTab?: HomeTab) => {
      if (sheetRef.current) {
        closeSheet();
        return;
      }
      const cur = window.history.state as Partial<NavHistoryState> | null;
      if (cur?.__xotific && typeof cur.depth === 'number' && cur.depth > 1) {
        window.history.back();
        return;
      }
      goScreen(fallbackScreen, { replace: true, homeTab: fallbackTab });
    },
    [closeSheet, goScreen],
  );

  // Anchor exit-guard at depth 0, active screen at depth >= 1, and handle
  // back button / swipe-back with double-back-to-exit at the root screen.
  useEffect(() => {
    const existing = window.history.state as Partial<NavHistoryState> | null;
    if (!existing || !existing.__xotific) {
      const guard: NavHistoryState = {
        __xotific: true,
        depth: 0,
        screen: 'home',
        homeTab: 'tx',
        exitGuard: true,
      };
      const root: NavHistoryState = {
        __xotific: true,
        depth: 1,
        screen: 'home',
        homeTab: 'tx',
      };
      window.history.replaceState(guard, '', window.location.href);
      window.history.pushState(root, '', window.location.href);
      navDepthRef.current = 1;
    } else if (existing.exitGuard || existing.depth === 0) {
      const root: NavHistoryState = {
        __xotific: true,
        depth: 1,
        screen: 'home',
        homeTab: 'tx',
      };
      window.history.pushState(root, '', window.location.href);
      navDepthRef.current = 1;
    } else {
      navDepthRef.current = typeof existing.depth === 'number' ? existing.depth : 1;
    }

    const onPopState = (e: PopStateEvent) => {
      const state = e.state as Partial<NavHistoryState> | null;

      if (sheetRef.current) {
        lastBackPressRef.current = 0;
        sheetRef.current = null;
        setSheet(null);
      }

      if (state?.__xotific && (state.exitGuard || state.depth === 0)) {
        const now = Date.now();
        if (now - lastBackPressRef.current < 2200) {
          lastBackPressRef.current = 0;
          window.history.back();
          return;
        }
        lastBackPressRef.current = now;
        showToast('Press back again to exit');
        const root: NavHistoryState = {
          __xotific: true,
          depth: 1,
          screen: 'home',
          homeTab: 'tx',
        };
        window.history.pushState(root, '', window.location.href);
        navDepthRef.current = 1;
        screenRef.current = 'home';
        homeTabRef.current = 'tx';
        setScreen('home');
        setHomeTab('tx');
        return;
      }

      lastBackPressRef.current = 0;

      if (!state || !state.__xotific) {
        const guard: NavHistoryState = {
          __xotific: true,
          depth: 0,
          screen: 'home',
          homeTab: 'tx',
          exitGuard: true,
        };
        const root: NavHistoryState = {
          __xotific: true,
          depth: 1,
          screen: 'home',
          homeTab: 'tx',
        };
        window.history.replaceState(guard, '', window.location.href);
        window.history.pushState(root, '', window.location.href);
        navDepthRef.current = 1;
        screenRef.current = 'home';
        homeTabRef.current = 'tx';
        setScreen('home');
        setHomeTab('tx');
        return;
      }

      navDepthRef.current = typeof state.depth === 'number' ? Math.max(1, state.depth) : 1;

      let nextScreen: ScreenId = state.screen || 'home';
      const nextTab: HomeTab = state.homeTab || 'tx';

      if (nextScreen === 'bill' && !activeBillRef.current) {
        nextScreen = 'home';
        window.history.replaceState(
          { __xotific: true, depth: navDepthRef.current, screen: 'home', homeTab: nextTab },
          '',
          window.location.href,
        );
      } else if (nextScreen === 'inv' && !previewSaleRef.current) {
        nextScreen = 'home';
        window.history.replaceState(
          { __xotific: true, depth: navDepthRef.current, screen: 'home', homeTab: nextTab },
          '',
          window.location.href,
        );
      }

      screenRef.current = nextScreen;
      homeTabRef.current = nextTab;
      setScreen(nextScreen);
      setHomeTab(nextTab);
      window.scrollTo(0, 0);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [showToast]);

  const refreshData = useCallback(async (uid: string, firmId: string) => {
    const snap = await loadAllBillingData(uid, firmId);
    lastSyncRef.current = Date.now();
    setData(snap);
    applyTheme(snap.settings.dark);
    writeCachedSnapshot(uid, firmId, snap);
    return snap;
  }, []);

  // Keep local read-through cache synced after every local mutation
  useEffect(() => {
    if (!user || !cacheReadyRef.current) return;
    writeCachedSnapshot(user.uid, activeFirmId, data);
  }, [user, activeFirmId, data]);

  useEffect(() => {
    if (!user || !cacheReadyRef.current) return;
    writeCachedFirms(user.uid, firms);
  }, [user, firms]);

  const handleManualSync = useCallback(async (silent = false) => {
    if (!user || syncing) return;
    setSyncing(true);
    try {
      const [, loadedFirms] = await Promise.all([
        refreshData(user.uid, activeFirmId),
        loadFirms(user.uid),
      ]);
      if (loadedFirms.length) setFirms(loadedFirms);
      if (!silent) showToast('Synced with your Google account');
    } catch (err) {
      if (!silent) {
        showToast(
          isFirestoreOfflineError(err)
            ? 'Offline — showing saved data. Tap Sync once online.'
            : 'Could not sync. Check your connection.',
        );
      }
    } finally {
      setSyncing(false);
    }
  }, [user, syncing, activeFirmId, refreshData, showToast]);

  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncRef.current < 20000) return;
      void handleManualSync(true);
    };
    const onOnline = () => {
      void handleManualSync(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [user, handleManualSync]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        cacheReadyRef.current = false;
        setData(EMPTY_SNAPSHOT);
        setFirms([]);
        setActiveFirmId(DEFAULT_FIRM_ID);
        goScreen('home', { replace: true, homeTab: 'tx' });
        return;
      }

      // 1. Instant paint from local cache (zero waiting on network)
      const cachedFirms = readCachedFirms(u.uid) || [];
      const storedId = readStoredFirmId(u.uid);
      const initialFirmId =
        storedId && (storedId === DEFAULT_FIRM_ID || cachedFirms.some((f) => f.id === storedId))
          ? storedId
          : cachedFirms[0]?.id || DEFAULT_FIRM_ID;
      const cachedSnap = readCachedSnapshot(u.uid, initialFirmId);

      if (cachedSnap) {
        setFirms(cachedFirms);
        setActiveFirmId(initialFirmId);
        setData(cachedSnap);
        applyTheme(cachedSnap.settings.dark);
        cacheReadyRef.current = true;
        goScreen(cachedSnap.profile.name ? 'home' : 'profileForm', { replace: true });
        setLoadingData(false);
        setSyncing(true);
      } else {
        setLoadingData(true);
      }

      // 2. Fetch fresh data from Firestore in parallel in the background
      try {
        const accountPromise = ensureUserAccount(u);
        const [firmsResult, initialSnap] = await Promise.all([
          loadFirms(u.uid),
          loadAllBillingData(u.uid, initialFirmId),
          accountPromise,
        ]);

        let loadedFirms = firmsResult;
        const resolvedFirmId =
          storedId && (storedId === DEFAULT_FIRM_ID || loadedFirms.some((f) => f.id === storedId))
            ? storedId
            : loadedFirms[0]?.id || DEFAULT_FIRM_ID;

        const snap =
          resolvedFirmId === initialFirmId
            ? initialSnap
            : await loadAllBillingData(u.uid, resolvedFirmId);

        // Auto-register existing single-firm profile as the default firm entry.
        if (
          resolvedFirmId === DEFAULT_FIRM_ID &&
          snap.profile.name &&
          !loadedFirms.some((f) => f.id === DEFAULT_FIRM_ID)
        ) {
          const defaultSummary = await saveFirmSummary(u.uid, {
            id: DEFAULT_FIRM_ID,
            name: snap.profile.name,
            phone: snap.profile.phone,
            gstin: snap.profile.gstin,
            logo: snap.profile.logo,
          });
          loadedFirms = [defaultSummary, ...loadedFirms];
        }

        lastSyncRef.current = Date.now();
        setFirms(loadedFirms);
        setActiveFirmId(resolvedFirmId);
        writeStoredFirmId(u.uid, resolvedFirmId);
        setData(snap);
        applyTheme(snap.settings.dark);
        cacheReadyRef.current = true;
        writeCachedFirms(u.uid, loadedFirms);
        writeCachedSnapshot(u.uid, resolvedFirmId, snap);

        if (!cachedSnap) {
          goScreen(snap.profile.name ? 'home' : 'profileForm', { replace: true });
        }
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          if (!cachedSnap) {
            showToast('Cloud sync is temporarily offline. Showing local view until reconnected.');
          }
        } else {
          console.error(err);
          if (!cachedSnap) {
            showToast('Could not load your saved data. Try reloading.');
          }
        }
      } finally {
        setLoadingData(false);
        setSyncing(false);
      }
    });
    return unsub;
  }, [showToast, goScreen]);

  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      const code = (err as { code?: string })?.code;
      if (!code || code === 'auth/popup-closed-by-user') return;
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
        );
        return;
      }
      setAuthError(`Google sign-in could not be completed (${code}). Please try again.`);
    });
  }, []);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          const rCode = (redirectErr as { code?: string })?.code;
          setAuthError(
            `Google sign-in could not be completed${rCode ? ` (${rCode})` : ''}. Please try again.`,
          );
          return;
        }
      }
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
        );
        return;
      }
      setAuthError(
        `Google sign-in could not be completed${code ? ` (${code})` : ''}. Please try again.`,
      );
    }
  };

  const handleSignOut = async () => {
    if (user) clearUserCache(user.uid);
    cacheReadyRef.current = false;
    await signOut(auth);
    goScreen('home', { replace: true, homeTab: 'tx' });
    showToast('Signed out');
  };

  const createBlankBill = (isPurchase: boolean): BillRecord => {
    const last = [...data.sales].sort((a, b) => N(b.no) - N(a.no))[0];
    return {
      id: safeId(isPurchase ? 'p' : 's'),
      pre: isPurchase ? '' : data.settings.pre || last?.pre || 'GST/2026-27/',
      no: isPurchase ? '' : String((N(last?.no) || 0) + 1),
      date: todayIso(),
      cust: '',
      cph: '',
      gstin: isPurchase ? '' : undefined,
      eway: '',
      ship: '',
      items: [],
      tot: '',
      total: 0,
      rc: false,
      rv: '',
      prev: '',
      due: 0,
      pay: 'Cash',
      state: 'Select state',
      note: '',
      pic: '',
      file: null,
      tt: isPurchase ? 'Terms and conditions' : 'Sale invoice',
      terms: isPurchase ? '' : data.settings.terms ?? 'Thank you for doing business with us.',
      cash: false,
    };
  };

  const openSaleEditor = (s?: BillRecord) => {
    const next = s ? structuredClone(s) : createBlankBill(false);
    setBillMode('sale');
    activeBillRef.current = next;
    setActiveBill(next);
    setActiveBillKey((k) => k + 1);
    goScreen('bill');
  };

  const openPurchaseEditor = (b?: BillRecord) => {
    const next = b ? structuredClone(b) : createBlankBill(true);
    setBillMode('purchase');
    activeBillRef.current = next;
    setActiveBill(next);
    setActiveBillKey((k) => k + 1);
    goScreen('bill');
  };

  const handleApplyScannedBill = (
    mode: 'sale' | 'purchase',
    scanned: ScannedBillData,
    attachPic: string,
  ) => {
    const next = buildBillRecordFromScan(scanned, mode, data.settings, data.sales, attachPic);
    setBillMode(mode);
    activeBillRef.current = next;
    setActiveBill(next);
    setActiveBillKey((k) => k + 1);
    setScanModal((m) => ({ ...m, open: false }));
    goScreen('bill');
    showToast(`Detected ${mode} bill — review and save`);
  };

  const downloadSaleFromList = async (sale: BillRecord) => {
    const offscreen = document.createElement('canvas');
    await renderSaleInvoiceCanvas(
      offscreen,
      sale,
      data.profile,
      data.customers,
      data.bank,
      '#0b6e5f',
      data.sales,
      data.customerPayments,
    );
    const save = (type: 'png' | 'pdf') => {
      closeSheet();
      if (type === 'pdf') {
        const filename = `Invoice-${sale.no}.pdf`;
        downloadBlob(filename, canvasToPdfBlob(offscreen));
        showToast(`Downloaded ${filename}`);
      } else {
        const filename = `Invoice-${sale.no}.png`;
        const bin = atob(offscreen.toDataURL('image/png').split(',')[1]);
        const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], {
          type: 'image/png',
        });
        downloadBlob(filename, blob);
        showToast(`Downloaded ${filename}`);
      }
    };
    openSheet({
      title: 'Download invoice',
      actions: [
        { label: 'Download as PDF', onClick: () => save('pdf') },
        { label: 'Download as image', onClick: () => save('png') },
        {
          label: 'Preview invoice',
          onClick: () => {
            previewSaleRef.current = sale;
            setPreviewSale(sale);
            goScreen('inv');
          },
        },
      ],
    });
  };

  const shareSaleFromList = async (sale: BillRecord) => {
    const offscreen = document.createElement('canvas');
    await renderSaleInvoiceCanvas(
      offscreen,
      sale,
      data.profile,
      data.customers,
      data.bank,
      '#0b6e5f',
      data.sales,
      data.customerPayments,
    );
    const send = async (type: 'png' | 'pdf') => {
      closeSheet();
      if (type === 'pdf') {
        await shareOrDownload(canvasToPdfBlob(offscreen), `Invoice-${sale.no}.pdf`, showToast);
      } else {
        const bin = atob(offscreen.toDataURL('image/png').split(',')[1]);
        const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], {
          type: 'image/png',
        });
        await shareOrDownload(blob, `Invoice-${sale.no}.png`, showToast);
      }
    };
    openSheet({
      title: 'Share invoice',
      actions: [
        { label: 'Share as image', onClick: () => send('png') },
        { label: 'Share as PDF', onClick: () => send('pdf') },
      ],
    });
  };

  const openSaleMoreSheet = (sale: BillRecord) => {
    const sum = computeBillPaymentSummary(sale, data.customerPayments);
    const actions: SheetAction[] = [
      { label: 'Edit', onClick: () => openSaleEditor(sale) },
      {
        label: 'Preview invoice',
        onClick: () => {
          previewSaleRef.current = sale;
          setPreviewSale(sale);
          goScreen('inv');
        },
      },
    ];
    if (sum.balance > 0) {
      actions.push({
        label: 'Record payment',
        onClick: () => {
          closeSheet();
          setPaymentModal({ open: true, bill: sale, editing: null });
        },
      });
    }
    actions.push({
      label: 'Delete',
      confirmLabel: 'Tap again to delete this sale',
      danger: true,
      onClick: async () => {
        if (!user) return;
        const linkedPayments = data.customerPayments.filter((p) => p.billId === sale.id);
        await deleteSale(user.uid, sale.id, activeFirmId);
        if (linkedPayments.length > 0) {
          await Promise.all(
            linkedPayments.map((p) => deleteCustomerPayment(user.uid, p.id, activeFirmId)),
          );
        }
        setData((d) => ({
          ...d,
          sales: d.sales.filter((x) => x.id !== sale.id),
          customerPayments: d.customerPayments.filter((p) => p.billId !== sale.id),
        }));
        closeSheet();
        showToast('Sale deleted');
      },
    });
    openSheet({
      title: `${sale.cust} • ${sale.pre}${sale.no}`,
      actions,
    });
  };

  const handleSaveProfile = async (profile: BusinessProfile) => {
    if (!user) return;
    const summary = await saveProfile(user.uid, profile, activeFirmId);
    setData((d) => ({ ...d, profile }));
    setFirms((prev) => {
      const idx = prev.findIndex((f) => f.id === summary.id);
      return idx < 0 ? [...prev, summary] : prev.map((f, i) => (i === idx ? summary : f));
    });
    goScreen('home', { replace: true, homeTab: 'tx' });
  };

  const handleSwitchFirm = async (firmId: string) => {
    if (!user) return;
    const cachedSnap = readCachedSnapshot(user.uid, firmId);
    if (cachedSnap) {
      setActiveFirmId(firmId);
      writeStoredFirmId(user.uid, firmId);
      setData(cachedSnap);
      applyTheme(cachedSnap.settings.dark);
      activeBillRef.current = null;
      previewSaleRef.current = null;
      setActiveBill(null);
      setPreviewSale(null);
      setEditingCustomer(null);
      goScreen(cachedSnap.profile.name ? 'home' : 'profileForm', { replace: true, homeTab: 'tx' });
      showToast(`Switched to ${cachedSnap.profile.name || 'firm'}`);
      setSyncing(true);
      try {
        await refreshData(user.uid, firmId);
      } catch {
        // Keep cached view; user can tap Sync when back online
      } finally {
        setSyncing(false);
      }
      return;
    }

    setLoadingData(true);
    try {
      const snap = await refreshData(user.uid, firmId);
      setActiveFirmId(firmId);
      writeStoredFirmId(user.uid, firmId);
      activeBillRef.current = null;
      previewSaleRef.current = null;
      setActiveBill(null);
      setPreviewSale(null);
      setEditingCustomer(null);
      goScreen(snap.profile.name ? 'home' : 'profileForm', { replace: true, homeTab: 'tx' });
      showToast(`Switched to ${snap.profile.name || 'firm'}`);
    } catch {
      showToast('Could not switch firm. Check your connection.');
    } finally {
      setLoadingData(false);
    }
  };

  const handleCreateFirm = async (profile: BusinessProfile) => {
    if (!user) return;
    const summary = await createNewFirm(user.uid, profile);
    setFirms((prev) => [...prev, summary]);
    setActiveFirmId(summary.id);
    writeStoredFirmId(user.uid, summary.id);
    activeBillRef.current = null;
    previewSaleRef.current = null;
    setActiveBill(null);
    setPreviewSale(null);
    setEditingCustomer(null);
    const freshSnap: BillingSnapshot = {
      profile,
      settings: { ...DEFAULT_SETTINGS },
      bank: { ...EMPTY_BANK },
      payments: [],
      customerPayments: [],
      pnl: {},
      customers: [],
      suppliers: [],
      items: [],
      sales: [],
      purchases: [],
    };
    setData(freshSnap);
    writeCachedSnapshot(user.uid, summary.id, freshSnap);
    applyTheme(freshSnap.settings.dark);
    lastSyncRef.current = Date.now();
    goScreen('home', { replace: true, homeTab: 'tx' });
  };

  const handleDeleteFirm = async (firmId: string) => {
    if (!user || firmId === DEFAULT_FIRM_ID) return;
    try {
      await deleteFirm(user.uid, firmId);
      removeCachedFirmSnapshot(user.uid, firmId);
      const remaining = firms.filter((f) => f.id !== firmId);
      setFirms(remaining);
      showToast('Firm deleted');
      if (activeFirmId === firmId) {
        const fallbackId = remaining[0]?.id || DEFAULT_FIRM_ID;
        setActiveFirmId(fallbackId);
        writeStoredFirmId(user.uid, fallbackId);
        const fallbackCached = readCachedSnapshot(user.uid, fallbackId);
        if (fallbackCached) {
          setData(fallbackCached);
          applyTheme(fallbackCached.settings.dark);
        }
        await refreshData(user.uid, fallbackId);
        goScreen('home', { replace: true, homeTab: 'tx' });
      }
    } catch {
      showToast('Could not delete firm. Check your connection.');
    }
  };

  const handleSaveSettings = async (settings: AppSettings) => {
    if (!user) return;
    applyTheme(settings.dark);
    await saveSettings(user.uid, settings, activeFirmId);
    setData((d) => ({ ...d, settings }));
  };

  const handleSaveBank = async (bank: BankDetails) => {
    if (!user) return;
    await saveBank(user.uid, bank, activeFirmId);
    setData((d) => ({ ...d, bank }));
  };

  const handleSavePnl = async (periodKey: string, val: PnlAmounts) => {
    if (!user) return;
    await savePnlPeriod(user.uid, periodKey, val, activeFirmId);
    setData((d) => ({ ...d, pnl: { ...d.pnl, [periodKey]: val } }));
  };

  const handleAddPaymentType = async (name: string) => {
    if (!user) return;
    const next = [...new Set([...data.payments, name])];
    await savePayments(user.uid, next, activeFirmId);
    setData((d) => ({ ...d, payments: next }));
  };

  const handleQuickSaveProduct = async (partial: Partial<ProductItem> & { name: string }) => {
    if (!user) return;
    const existing = data.items.find(
      (p) => p.name.toLowerCase() === partial.name.trim().toLowerCase(),
    );
    const merged: ProductItem = {
      id: existing?.id || safeId('it'),
      name: partial.name.trim(),
      hsn: partial.hsn || existing?.hsn || '',
      u: partial.u || existing?.u || 'Pcs',
      r: billMode === 'purchase' && existing ? existing.r : partial.r ?? existing?.r ?? '',
      wt: partial.wt || existing?.wt || '1',
      tx: partial.tx ?? existing?.tx ?? 0,
      mu: partial.mu || existing?.mu || '',
      iu: partial.iu || existing?.iu || '',
      per: partial.per || existing?.per || 0,
      su: existing?.su || '',
      oq: existing?.oq || '',
      cp: existing?.cp || '',
      min: existing?.min || '',
      cat: existing?.cat || '',
      off: existing?.off || false,
    };
    const savedItem = await saveItem(user.uid, merged, activeFirmId);
    setData((d) => {
      const idx = d.items.findIndex((p) => p.id === savedItem.id);
      const next = idx < 0 ? [...d.items, savedItem] : d.items.map((p, i) => (i === idx ? savedItem : p));
      return { ...d, items: next };
    });
  };

  const findCustomerIdByName = (name: string): string =>
    data.customers.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())?.id || '';

  const applySyncedBillLocally = (syncedBill: BillRecord, nextPayments: CustomerPayment[]) => {
    setData((d) => ({
      ...d,
      customerPayments: sortPaymentsNewestFirst(nextPayments),
      sales: d.sales.map((s) => (s.id === syncedBill.id ? syncedBill : s)),
    }));
    if (previewSaleRef.current?.id === syncedBill.id) {
      previewSaleRef.current = syncedBill;
      setPreviewSale(syncedBill);
    }
    if (activeBillRef.current?.id === syncedBill.id) {
      activeBillRef.current = syncedBill;
      setActiveBill(syncedBill);
    }
  };

  const handleSaveCustomerPayment = async (payment: CustomerPayment, isExisting: boolean) => {
    if (!user) return;
    const bill = data.sales.find((s) => s.id === payment.billId);
    if (!bill) {
      showToast('Linked invoice not found.');
      return;
    }

    let workingPayments = [...data.customerPayments];

    // If this is a legacy bill that had a recorded received amount without individual records,
    // materialize that previous payment first so history is never lost.
    if (!isExisting) {
      const existingForBill = workingPayments.filter((p) => p.billId === bill.id);
      const legacyAmt = legacyPaidAmount(bill);
      if (existingForBill.length === 0 && legacyAmt > 0) {
        const legacyMethod = normalizePaymentMethod(bill.pay);
        const legacyRec: CustomerPayment = {
          id: safeId('pay'),
          billId: bill.id,
          billNo: `${bill.pre}${bill.no}`,
          customerId: payment.customerId || findCustomerIdByName(bill.cust),
          customerName: bill.cust,
          amount: legacyAmt,
          method: legacyMethod,
          date: bill.date || todayIso(),
          recordedDate: bill.date || todayIso(),
          referenceId: '',
          remarks: 'Previously recorded payment',
          chequeNumber: '',
          chequeBank: '',
          chequeDate: '',
          chequeStatus: legacyMethod === 'Cheque' ? 'cleared' : '',
        };
        const savedLegacy = await saveCustomerPayment(user.uid, legacyRec, false, activeFirmId);
        workingPayments = [savedLegacy, ...workingPayments];
      }
    }

    const prevPayment = isExisting
      ? data.customerPayments.find((p) => p.id === payment.id)
      : undefined;
    const justCleared =
      payment.method === 'Cheque' &&
      payment.chequeStatus === 'cleared' &&
      (!isExisting || prevPayment?.chequeStatus !== 'cleared');

    const normalizedPayment: CustomerPayment = {
      ...payment,
      clearedDate:
        payment.method === 'Cheque' && payment.chequeStatus === 'cleared'
          ? payment.clearedDate || todayIso()
          : payment.method === 'Cheque'
            ? ''
            : payment.clearedDate || '',
    };

    const targetSummaryBefore = computeBillPaymentSummary(bill, workingPayments);
    const shouldTryMultiAllocation =
      (!isExisting || justCleared) &&
      isConfirmedPayment(normalizedPayment) &&
      normalizedPayment.amount > targetSummaryBefore.balance + 0.001;

    if (shouldTryMultiAllocation) {
      const alloc = computePaymentAllocation(
        bill,
        normalizedPayment.amount,
        data.sales,
        workingPayments,
      );
      if (
        alloc.allocations.length > 0 &&
        (alloc.openingCleared > 0 || alloc.priorCleared > 0)
      ) {
        const primaryIdx = Math.max(
          0,
          alloc.allocations.findIndex((a) => a.kind === 'current'),
        );
        const affectedBills = new Map<string, BillRecord>();
        let nextPayments = [...workingPayments];
        let primarySavedPayment: CustomerPayment | null = null;
        const sourceBillLabel = `${bill.pre}${bill.no}`;
        const userNote = normalizedPayment.remarks.trim();

        for (let i = 0; i < alloc.allocations.length; i += 1) {
          const entry = alloc.allocations[i];
          const entryBill = affectedBills.get(entry.bill.id) || entry.bill;

          // Materialize legacy paid amount on any prior bill before adding its first record
          const existingForEntry = nextPayments.filter((p) => p.billId === entryBill.id);
          const entryLegacyAmt = legacyPaidAmount(entryBill);
          if (existingForEntry.length === 0 && entryLegacyAmt > 0 && entryBill.id !== bill.id) {
            const legacyMethod = normalizePaymentMethod(entryBill.pay);
            const legacyRec: CustomerPayment = {
              id: safeId('pay'),
              billId: entryBill.id,
              billNo: `${entryBill.pre}${entryBill.no}`,
              customerId: normalizedPayment.customerId || findCustomerIdByName(entryBill.cust),
              customerName: entryBill.cust,
              amount: entryLegacyAmt,
              method: legacyMethod,
              date: entryBill.date || todayIso(),
              recordedDate: entryBill.date || todayIso(),
              referenceId: '',
              remarks: 'Previously recorded payment',
              chequeNumber: '',
              chequeBank: '',
              chequeDate: '',
              chequeStatus: legacyMethod === 'Cheque' ? 'cleared' : '',
            };
            const savedLegacy = await saveCustomerPayment(user.uid, legacyRec, false, activeFirmId);
            nextPayments = [savedLegacy, ...nextPayments];
          }

          const isPrimary = i === primaryIdx;
          const autoRemark =
            entry.kind === 'opening'
              ? `Against manual opening / previous due (paid with ${sourceBillLabel})`
              : entry.kind === 'prior'
                ? `Previous bill payment (paid with ${sourceBillLabel})`
                : `Part of ₹${alloc.totalAllocated.toFixed(2)} combined payment`;
          const combinedRemark = userNote ? `${userNote} · ${autoRemark}` : autoRemark;

          const payDoc: CustomerPayment = {
            ...normalizedPayment,
            id: isPrimary ? normalizedPayment.id : safeId('pay'),
            billId: entryBill.id,
            billNo: `${entryBill.pre}${entryBill.no}`,
            amount: R(entry.amount),
            remarks: combinedRemark,
          };
          const savedPay = await saveCustomerPayment(
            user.uid,
            payDoc,
            isPrimary && isExisting,
            activeFirmId,
          );
          const payIdx = nextPayments.findIndex((p) => p.id === savedPay.id);
          nextPayments =
            payIdx < 0
              ? [savedPay, ...nextPayments]
              : nextPayments.map((p, idx) => (idx === payIdx ? savedPay : p));
          if (isPrimary) primarySavedPayment = savedPay;

          let updatedEntryBill = entryBill;
          if (entry.kind === 'opening') {
            const nextPrev = R(Math.max(0, N(entryBill.prev) - entry.amount));
            updatedEntryBill = { ...entryBill, prev: nextPrev > 0 ? nextPrev.toFixed(2) : '' };
          }
          affectedBills.set(updatedEntryBill.id, updatedEntryBill);
        }

        const syncedBillsMap = new Map<string, BillRecord>();
        for (const [bId, bRec] of affectedBills.entries()) {
          const payForB = nextPayments.filter((p) => p.billId === bId);
          const synced = await saveSale(
            user.uid,
            syncBillWithPayments(bRec, payForB),
            true,
            activeFirmId,
          );
          syncedBillsMap.set(bId, synced);
        }

        setData((d) => ({
          ...d,
          customerPayments: sortPaymentsNewestFirst(nextPayments),
          sales: d.sales.map((s) => syncedBillsMap.get(s.id) || s),
        }));
        if (previewSaleRef.current) {
          const updatedPreview = syncedBillsMap.get(previewSaleRef.current.id);
          if (updatedPreview) {
            previewSaleRef.current = updatedPreview;
            setPreviewSale(updatedPreview);
          }
        }
        if (activeBillRef.current) {
          const updatedActive = syncedBillsMap.get(activeBillRef.current.id);
          if (updatedActive) {
            activeBillRef.current = updatedActive;
            setActiveBill(updatedActive);
          }
        }

        if (justCleared && primarySavedPayment) {
          const receiptBill = syncedBillsMap.get(primarySavedPayment.billId) || bill;
          setReceiptModal({ open: true, payment: primarySavedPayment, bill: receiptBill });
          showToast(
            `Cheque cleared (₹${alloc.totalAllocated.toFixed(2)}) across previous due & this bill`,
          );
        } else {
          showToast(
            `Payment of ₹${alloc.totalAllocated.toFixed(2)} applied across previous due & this bill`,
          );
        }
        return;
      }
    }

    const savedPayment = await saveCustomerPayment(
      user.uid,
      normalizedPayment,
      isExisting,
      activeFirmId,
    );
    const existsIdx = workingPayments.findIndex((p) => p.id === savedPayment.id);
    const nextPayments =
      existsIdx < 0
        ? [savedPayment, ...workingPayments]
        : workingPayments.map((p, i) => (i === existsIdx ? savedPayment : p));

    const paymentsForBill = nextPayments.filter((p) => p.billId === bill.id);
    const syncedBill = await saveSale(
      user.uid,
      syncBillWithPayments(bill, paymentsForBill),
      true,
      activeFirmId,
    );

    applySyncedBillLocally(syncedBill, nextPayments);
    if (justCleared) {
      setReceiptModal({ open: true, payment: savedPayment, bill: syncedBill });
      showToast('Cheque cleared — receipt generated');
    } else {
      showToast(isExisting ? 'Payment updated' : 'Payment recorded');
    }
  };

  const handleDeleteCustomerPayment = async (payment: CustomerPayment) => {
    if (!user) return;
    await deleteCustomerPayment(user.uid, payment.id, activeFirmId);
    const nextPayments = data.customerPayments.filter((p) => p.id !== payment.id);
    const bill = data.sales.find((s) => s.id === payment.billId);

    if (bill) {
      const remainingForBill = nextPayments.filter((p) => p.billId === bill.id);
      const updatedBill =
        remainingForBill.length === 0
          ? {
              ...bill,
              rc: false,
              rv: '',
              due: R(Math.max(0, bill.total)),
              cash: false,
            }
          : syncBillWithPayments(bill, remainingForBill);
      const syncedBill = await saveSale(user.uid, updatedBill, true, activeFirmId);
      applySyncedBillLocally(syncedBill, nextPayments);
    } else {
      setData((d) => ({ ...d, customerPayments: sortPaymentsNewestFirst(nextPayments) }));
    }
    showToast('Payment deleted');
  };

  const handleUpdateChequeStatus = async (payment: CustomerPayment, status: ChequeStatus) => {
    if (!user || payment.method !== 'Cheque') return;
    const bill = data.sales.find((s) => s.id === payment.billId);
    if (bill && status === 'cleared' && payment.chequeStatus !== 'cleared') {
      const summary = computeBillPaymentSummary(bill, data.customerPayments);
      const prevBal = computePreviousBalanceForBill(bill, data.sales, data.customerPayments);
      const maxClearable = R(summary.balance + prevBal);
      if (payment.amount > maxClearable + 0.001) {
        showToast(
          `Cannot clear cheque: amount exceeds total balance due (₹${maxClearable.toFixed(2)}).`,
        );
        return;
      }
    }
    await handleSaveCustomerPayment(
      {
        ...payment,
        chequeStatus: status,
        clearedDate: status === 'cleared' ? todayIso() : '',
      },
      true,
    );
  };

  const handleSaveBill = async (
    bill: BillRecord,
    addMore: boolean,
    initialPayment?: InitialPaymentDraft | null,
    manualOpeningDue?: string | null,
  ) => {
    if (!user) return;
    if (billMode === 'sale') {
      const exists = data.sales.some((s) => s.id === bill.id);
      const savedBill = await saveSale(user.uid, bill, exists, activeFirmId);

      // Persist manual opening/previous due on the customer's chronologically earliest bill
      // (avoiding double-counting across subsequent bills).
      let updatedEarliestBill: BillRecord | null = null;
      if (manualOpeningDue !== undefined && manualOpeningDue !== null) {
        const priorPool = data.sales.filter((s) => s.id !== savedBill.id);
        const nameLower = savedBill.cust.trim().toLowerCase();
        const earliest = priorPool
          .filter((s) => s.cust.trim().toLowerCase() === nameLower)
          .sort(
            (a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no) || a.id.localeCompare(b.id),
          )[0];
        const parsedOpening = Math.max(0, N(manualOpeningDue));
        const nextOpeningStr = parsedOpening > 0 ? R(parsedOpening).toFixed(2) : '';
        if (earliest && (earliest.prev || '') !== nextOpeningStr) {
          updatedEarliestBill = await saveSale(
            user.uid,
            { ...earliest, prev: nextOpeningStr },
            true,
            activeFirmId,
          );
        }
      }

      setData((d) => {
        const idx = d.sales.findIndex((s) => s.id === savedBill.id);
        let nextSales =
          idx < 0 ? [...d.sales, savedBill] : d.sales.map((s, i) => (i === idx ? savedBill : s));
        if (updatedEarliestBill) {
          const earliest = updatedEarliestBill;
          nextSales = nextSales.map((s) => (s.id === earliest.id ? earliest : s));
        }
        return { ...d, sales: nextSales };
      });
      // Ensure customer exists in directory
      let custId = findCustomerIdByName(bill.cust);
      const existingCust = data.customers.find(
        (c) => c.name.toLowerCase() === bill.cust.toLowerCase(),
      );
      if (!existingCust || (bill.cph && existingCust.phone !== bill.cph)) {
        const updatedCust = await saveCustomer(
          user.uid,
          {
            id: existingCust?.id || safeId('c'),
            name: bill.cust,
            phone: bill.cph || existingCust?.phone || '',
            gstin: existingCust?.gstin || '',
            addr: existingCust?.addr || '',
            ship: existingCust?.ship || '',
            email: existingCust?.email || '',
          },
          activeFirmId,
        );
        custId = updatedCust.id;
        setData((d) => {
          const idx = d.customers.findIndex((c) => c.id === updatedCust.id);
          const next =
            idx < 0
              ? [...d.customers, updatedCust]
              : d.customers.map((c, i) => (i === idx ? updatedCust : c));
          return { ...d, customers: next };
        });
      }

      // Create independent payment record if an initial payment was recorded on save
      let finalBill = savedBill;
      let clearedInitialPay: CustomerPayment | null = null;
      const existingPayForBill = data.customerPayments.some((p) => p.billId === savedBill.id);
      if (!existingPayForBill && initialPayment && initialPayment.amount > 0) {
        const isClearedCheque =
          initialPayment.method === 'Cheque' && initialPayment.chequeStatus === 'cleared';
        const newPay: CustomerPayment = {
          id: safeId('pay'),
          billId: savedBill.id,
          billNo: `${savedBill.pre}${savedBill.no}`,
          customerId: custId,
          customerName: savedBill.cust,
          amount: R(initialPayment.amount),
          method: initialPayment.method,
          date: initialPayment.date || savedBill.date,
          recordedDate: todayIso(),
          referenceId: initialPayment.referenceId,
          remarks: initialPayment.remarks,
          chequeNumber: initialPayment.chequeNumber,
          chequeBank: initialPayment.chequeBank,
          chequeDate: initialPayment.chequeDate,
          chequeStatus: initialPayment.chequeStatus,
          clearedDate: isClearedCheque ? todayIso() : '',
        };
        const savedPay = await saveCustomerPayment(user.uid, newPay, false, activeFirmId);
        const nextPayments = sortPaymentsNewestFirst([savedPay, ...data.customerPayments]);
        finalBill = await saveSale(
          user.uid,
          syncBillWithPayments(savedBill, [savedPay]),
          true,
          activeFirmId,
        );
        applySyncedBillLocally(finalBill, nextPayments);
        if (isClearedCheque) {
          clearedInitialPay = savedPay;
        }
      }

      showToast(clearedInitialPay ? 'Sale saved — cheque receipt generated' : 'Sale saved');
      if (addMore) {
        const blank = createBlankBill(false);
        activeBillRef.current = blank;
        setActiveBill(blank);
        setActiveBillKey((k) => k + 1);
      } else {
        previewSaleRef.current = finalBill;
        setPreviewSale(finalBill);
        goScreen('inv', { replace: true });
        if (clearedInitialPay) {
          setReceiptModal({ open: true, payment: clearedInitialPay, bill: finalBill });
        }
      }
    } else {
      const exists = data.purchases.some((p) => p.id === bill.id);
      const savedBill = await savePurchase(user.uid, bill, exists, activeFirmId);
      setData((d) => {
        const idx = d.purchases.findIndex((p) => p.id === savedBill.id);
        const nextPurchases =
          idx < 0
            ? [...d.purchases, savedBill]
            : d.purchases.map((p, i) => (i === idx ? savedBill : p));
        return { ...d, purchases: nextPurchases };
      });
      const existingSup = data.suppliers.find(
        (v) => v.name.toLowerCase() === bill.cust.toLowerCase(),
      );
      if (!existingSup || (bill.gstin && existingSup.gstin !== bill.gstin)) {
        const updatedSup = await saveSupplier(
          user.uid,
          {
            id: existingSup?.id || safeId('v'),
            name: bill.cust,
            gstin: bill.gstin || existingSup?.gstin || '',
            phone: bill.cph || existingSup?.phone || '',
            ob: existingSup?.ob || '',
            asof: existingSup?.asof || todayIso(),
            dir: existingSup?.dir || 'pay',
            addr: existingSup?.addr || '',
            email: existingSup?.email || '',
          },
          activeFirmId,
        );
        setData((d) => {
          const idx = d.suppliers.findIndex((v) => v.id === updatedSup.id);
          const next =
            idx < 0
              ? [...d.suppliers, updatedSup]
              : d.suppliers.map((v, i) => (i === idx ? updatedSup : v));
          return { ...d, suppliers: next };
        });
      }
      showToast('Purchase saved');
      if (addMore) {
        const blank = createBlankBill(true);
        activeBillRef.current = blank;
        setActiveBill(blank);
        setActiveBillKey((k) => k + 1);
      } else {
        goBack('purchaseList');
      }
    }
  };

  const handleSaveCustomer = async (c: Customer, addMore: boolean) => {
    if (!user) return;
    const saved = await saveCustomer(user.uid, c, activeFirmId);
    setData((d) => {
      const idx = d.customers.findIndex((x) => x.id === saved.id);
      const next =
        idx < 0 ? [...d.customers, saved] : d.customers.map((x, i) => (i === idx ? saved : x));
      return { ...d, customers: next };
    });
    showToast('Customer saved');
    if (addMore) return;
    if (partyReturnTo === 'bill' && activeBill) {
      const updated = {
        ...activeBill,
        cust: saved.name,
        cph: saved.phone || activeBill.cph,
        ship: saved.ship || saved.addr || activeBill.ship,
      };
      activeBillRef.current = updated;
      setActiveBill(updated);
      setActiveBillKey((k) => k + 1);
      goBack('bill');
    } else {
      goBack('home', 'parties');
    }
  };

  const handleSaveSupplier = async (s: Supplier) => {
    if (!user) return;
    const saved = await saveSupplier(user.uid, s, activeFirmId);
    setData((d) => {
      const idx = d.suppliers.findIndex((x) => x.id === saved.id);
      const next =
        idx < 0 ? [...d.suppliers, saved] : d.suppliers.map((x, i) => (i === idx ? saved : x));
      return { ...d, suppliers: next };
    });
    setEditingSupplier(null);
    showToast('Party saved');
    if (supplierReturnTo === 'bill' && activeBill) {
      const updated = {
        ...activeBill,
        cust: saved.name,
        cph: saved.phone || activeBill.cph,
        gstin: saved.gstin || activeBill.gstin,
      };
      activeBillRef.current = updated;
      setActiveBill(updated);
      setActiveBillKey((k) => k + 1);
      goBack('bill');
    } else {
      goBack('purchaseList');
    }
  };

  const handleDeleteCustomers = async (ids: string[]) => {
    if (!user || ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => deleteCustomer(user.uid, id, activeFirmId)));
      const idSet = new Set(ids);
      setData((d) => ({ ...d, customers: d.customers.filter((c) => !idSet.has(c.id)) }));
      showToast(ids.length === 1 ? 'Customer deleted' : `${ids.length} customers deleted`);
    } catch {
      showToast('Could not delete customer(s). Check your connection.');
    }
  };

  const handleDeleteSuppliers = async (ids: string[]) => {
    if (!user || ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => deleteSupplier(user.uid, id, activeFirmId)));
      const idSet = new Set(ids);
      setData((d) => ({ ...d, suppliers: d.suppliers.filter((s) => !idSet.has(s.id)) }));
      showToast(ids.length === 1 ? 'Party deleted' : `${ids.length} parties deleted`);
    } catch {
      showToast('Could not delete party(ies). Check your connection.');
    }
  };

  const handleDeletePurchases = async (ids: string[]) => {
    if (!user || ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => deletePurchase(user.uid, id, activeFirmId)));
      const idSet = new Set(ids);
      setData((d) => ({ ...d, purchases: d.purchases.filter((p) => !idSet.has(p.id)) }));
      showToast(ids.length === 1 ? 'Purchase deleted' : `${ids.length} purchases deleted`);
    } catch {
      showToast('Could not delete purchase(s). Check your connection.');
    }
  };

  const handleDownloadFullBackup = () => {
    const payload: BackupPayload = {
      app: 'billing-backup',
      profile: data.profile,
      customers: data.customers,
      items: data.items,
      payments: data.payments,
      bank: data.bank,
      settings: data.settings,
      sales: data.sales,
      suppliers: data.suppliers,
      purchases: data.purchases,
      pnl: data.pnl,
      customerPayments: data.customerPayments,
    };
    downloadBlob(`billing-backup-${todayIso()}.json`, JSON.stringify(payload));
    showToast('Backup saved');
  };

  const handleRestoreFromProfile = async (file: File) => {
    if (!user) return;
    const parsed = validateBackupJson(await file.text());
    if (!parsed) {
      showToast('This backup file could not be read.');
      return;
    }
    setLoadingData(true);
    try {
      await restoreBackupToCloud(user.uid, parsed, data, showToast, activeFirmId);
      const snap = await refreshData(user.uid, activeFirmId);
      setFirms((prev) =>
        prev.map((f) =>
          f.id === activeFirmId
            ? {
                ...f,
                name: snap.profile.name || f.name,
                phone: snap.profile.phone,
                gstin: snap.profile.gstin,
                logo: snap.profile.logo,
              }
            : f,
        ),
      );
      goScreen('home', { replace: true });
      showToast('All your data is restored');
    } catch {
      showToast('Restore stopped partway. Try again.');
    } finally {
      setLoadingData(false);
    }
  };

  const handleRestoreBackup = async (
    payload: BackupPayload,
    onProgress: (msg: string) => void,
  ) => {
    if (!user) return;
    await restoreBackupToCloud(user.uid, payload, data, onProgress, activeFirmId);
    const snap = await refreshData(user.uid, activeFirmId);
    setFirms((prev) =>
      prev.map((f) =>
        f.id === activeFirmId
          ? {
              ...f,
              name: snap.profile.name || f.name,
              phone: snap.profile.phone,
              gstin: snap.profile.gstin,
              logo: snap.profile.logo,
            }
          : f,
      ),
    );
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/icon.svg"
            alt="Xotific Billing"
            className="w-12 h-12 rounded-2xl shadow-sm"
          />
          <div className="text-sm font-bold tracking-tight">Xotific Billing</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate onSignIn={handleSignIn} errorMsg={authError} />;
  }

  if (loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="glass-card rounded-3xl px-6 py-5 text-center">
          <div className="font-bold text-base mb-1">Syncing your billing book…</div>
          <div className="text-xs text-[var(--mut)]">{user.email}</div>
        </div>
      </div>
    );
  }

  return (
      <main className="max-w-[480px] mx-auto px-4 pt-4">
      <OfflineBanner />
      {screen === 'home' && (
        <HomeView
          profile={data.profile}
          sales={data.sales}
          customers={data.customers}
          customerPayments={data.customerPayments}
          homeTab={homeTab}
          firmsCount={firms.length}
          syncing={syncing}
          onSync={() => void handleManualSync(false)}
          onSetHomeTab={changeHomeTab}
          onOpenProfile={() => goScreen('profileView')}
          onOpenFirms={() => goScreen('firms')}
          onNewSale={() => openSaleEditor()}
          onScanBill={() => setScanModal({ open: true, defaultMode: 'auto' })}
          onEditSale={(s) => openSaleEditor(s)}
          onRecordPayment={(s) => setPaymentModal({ open: true, bill: s, editing: null })}
          onOpenSalePayments={(s, mode) => {
            setPaymentHistoryConfig({
              title:
                mode === 'pending'
                  ? `Pending · ${s.pre}${s.no}`
                  : `Paid history · ${s.pre}${s.no}`,
              initialStatusFilter: mode === 'pending' ? 'pending' : 'all',
              initialBillId: s.id,
              readOnly: true,
            });
            goScreen('paymentHistory');
          }}
          onOpenPaymentHistory={() => {
            setPaymentHistoryConfig({});
            goScreen('paymentHistory');
          }}
          onOpenPendingHistory={() => {
            setPaymentHistoryConfig({
              title: 'Pending cheque history',
              initialStatusFilter: 'pending',
              readOnly: true,
            });
            goScreen('paymentHistory');
          }}
          onDownloadSale={(s) => void downloadSaleFromList(s)}
          onShareSale={(s) => void shareSaleFromList(s)}
          onMoreSale={openSaleMoreSheet}
          onOpenSaleReport={() => goScreen('saleReport')}
          onOpenStatement={(name) => {
            setStatementParty(name || '');
            goScreen('statement');
          }}
          onAddParty={() => {
            setEditingCustomer(null);
            setPartyPreset({ name: '', phone: '' });
            setPartyReturnTo('parties');
            goScreen('partyForm');
          }}
          onEditParty={(c) => {
            setEditingCustomer(c);
            setPartyPreset({ name: '', phone: '' });
            setPartyReturnTo('parties');
            goScreen('partyForm');
          }}
          onDeleteParties={handleDeleteCustomers}
          onOpenPurchases={() => goScreen('purchaseList')}
          onOpenGenReport={(m) => {
            setGenMode(m);
            goScreen('genReport');
          }}
          onOpenGstReport={(name) => {
            setGstName(name);
            goScreen('gstReport');
          }}
          onOpenStock={() => goScreen('stockSummary')}
          onOpenSettings={() => goScreen('settings')}
          onOpenBackup={() => goScreen('backup')}
          onToast={showToast}
        />
      )}

      {screen === 'firms' && (
        <FirmsView
          firms={firms}
          activeFirmId={activeFirmId}
          onSelectFirm={handleSwitchFirm}
          onAddFirm={() => goScreen('newFirmForm')}
          onEditActiveFirm={() => goScreen('profileForm')}
          onDeleteFirm={handleDeleteFirm}
          onBack={() => goBack('home')}
        />
      )}

      {(screen === 'profileView' || screen === 'profileForm') && (
        <ProfileView
          key={`${activeFirmId}-${screen}`}
          mode={screen === 'profileView' ? 'view' : 'form'}
          profile={data.profile}
          user={user}
          onSave={handleSaveProfile}
          onEdit={() => goScreen('profileForm')}
          onCancel={() => goBack('profileView')}
          onBackHome={() => goBack('home')}
          onSignOut={handleSignOut}
          onDownloadBackup={handleDownloadFullBackup}
          onRestoreFile={(f) => void handleRestoreFromProfile(f)}
          onToast={showToast}
        />
      )}

      {screen === 'newFirmForm' && (
        <ProfileView
          key="new-firm-form"
          mode="form"
          isNewFirm
          profile={EMPTY_PROFILE}
          user={user}
          onSave={handleCreateFirm}
          onEdit={() => undefined}
          onCancel={() => goBack('firms')}
          onBackHome={() => goBack('firms')}
          onSignOut={handleSignOut}
          onDownloadBackup={handleDownloadFullBackup}
          onRestoreFile={(f) => void handleRestoreFromProfile(f)}
          onToast={showToast}
        />
      )}

      {screen === 'bill' && activeBill && (
        <BillEditorView
          key={activeBillKey}
          mode={billMode}
          initial={activeBill}
          customers={data.customers}
          suppliers={data.suppliers}
          products={data.items}
          sales={data.sales}
          purchases={data.purchases}
          customerPayments={data.customerPayments}
          customPayments={data.payments}
          onSaveBill={handleSaveBill}
          onManagePayments={(b) => {
            previewSaleRef.current = b;
            setPreviewSale(b);
            goScreen('inv');
          }}
          onAddPaymentType={handleAddPaymentType}
          onQuickSaveProduct={handleQuickSaveProduct}
          onOpenPartyEditor={(existing, presetName, presetPhone) => {
            setEditingCustomer(existing);
            setPartyPreset({ name: presetName, phone: presetPhone });
            setPartyReturnTo('bill');
            goScreen('partyForm');
          }}
          onOpenSupplierEditor={(presetName, presetPhone) => {
            setEditingSupplier(null);
            setPartyPreset({ name: presetName, phone: presetPhone });
            setSupplierReturnTo('bill');
            goScreen('supplierForm');
          }}
          onScanBill={() => setScanModal({ open: true, defaultMode: billMode })}
          onBack={() => goBack(billMode === 'purchase' ? 'purchaseList' : 'home')}
          onToast={showToast}
        />
      )}

      {screen === 'inv' && previewSale && (
        <InvoicePreviewView
          sale={previewSale}
          sales={data.sales}
          profile={data.profile}
          customers={data.customers}
          customerPayments={data.customerPayments}
          bank={data.bank}
          onSaveBank={handleSaveBank}
          onEdit={() => openSaleEditor(previewSale)}
          onRecordPayment={() =>
            setPaymentModal({ open: true, bill: previewSale, editing: null })
          }
          onEditPayment={(payment) =>
            setPaymentModal({ open: true, bill: previewSale, editing: payment })
          }
          onDeletePayment={handleDeleteCustomerPayment}
          onUpdateChequeStatus={handleUpdateChequeStatus}
          onViewReceipt={(payment) =>
            setReceiptModal({ open: true, payment, bill: previewSale })
          }
          onClose={() => goBack('home')}
          onOpenSheet={(title, actions) => openSheet({ title, actions })}
          onCloseSheet={closeSheet}
          onToast={showToast}
        />
      )}

      {screen === 'partyForm' && (
        <CustomerEditorView
          existing={editingCustomer}
          presetName={partyPreset.name}
          presetPhone={partyPreset.phone}
          allCustomers={data.customers}
          hideSaveNew={partyReturnTo === 'bill'}
          onSave={handleSaveCustomer}
          onDelete={
            editingCustomer
              ? async () => {
                  await handleDeleteCustomers([editingCustomer.id]);
                  setEditingCustomer(null);
                  goBack(
                    partyReturnTo === 'bill' ? 'bill' : 'home',
                    partyReturnTo === 'bill' ? undefined : 'parties',
                  );
                }
              : undefined
          }
          onBack={() =>
            goBack(
              partyReturnTo === 'bill' ? 'bill' : 'home',
              partyReturnTo === 'bill' ? undefined : 'parties',
            )
          }
          onToast={showToast}
        />
      )}

      {screen === 'supplierForm' && (
        <SupplierEditorView
          key={editingSupplier?.id || 'new-supplier'}
          existing={editingSupplier}
          presetName={partyPreset.name}
          presetPhone={partyPreset.phone}
          allSuppliers={data.suppliers}
          onSave={handleSaveSupplier}
          onDelete={
            editingSupplier
              ? async () => {
                  await handleDeleteSuppliers([editingSupplier.id]);
                  setEditingSupplier(null);
                  goBack(supplierReturnTo);
                }
              : undefined
          }
          onBack={() => goBack(supplierReturnTo)}
          onToast={showToast}
        />
      )}

      {screen === 'statement' && (
        <PartyStatementView
          profile={data.profile}
          customers={data.customers}
          sales={data.sales}
          customerPayments={data.customerPayments}
          initialParty={statementParty}
          onOpenBill={(bill) => {
            previewSaleRef.current = bill;
            setPreviewSale(bill);
            goScreen('inv');
          }}
          onRecordPayment={(bill) => setPaymentModal({ open: true, bill, editing: null })}
          onEditPayment={(payment, bill) =>
            setPaymentModal({ open: true, bill, editing: payment })
          }
          onDeletePayment={handleDeleteCustomerPayment}
          onUpdateChequeStatus={handleUpdateChequeStatus}
          onViewReceipt={(payment, bill) =>
            setReceiptModal({ open: true, payment, bill })
          }
          onBack={() => goBack('home', 'parties')}
          onToast={showToast}
        />
      )}

      {screen === 'paymentHistory' && (
        <PaymentHistoryView
          key={`${paymentHistoryConfig.initialBillId || 'all'}-${paymentHistoryConfig.initialStatusFilter || 'all'}-${paymentHistoryConfig.readOnly ? 'ro' : 'rw'}`}
          sales={data.sales}
          customerPayments={data.customerPayments}
          title={paymentHistoryConfig.title}
          initialStatusFilter={paymentHistoryConfig.initialStatusFilter}
          initialBillId={paymentHistoryConfig.initialBillId}
          readOnly={paymentHistoryConfig.readOnly}
          onEditPayment={(payment, bill) =>
            setPaymentModal({ open: true, bill, editing: payment })
          }
          onDeletePayment={handleDeleteCustomerPayment}
          onUpdateChequeStatus={handleUpdateChequeStatus}
          onViewReceipt={(payment, bill) =>
            setReceiptModal({ open: true, payment, bill })
          }
          onOpenBill={(bill) => {
            previewSaleRef.current = bill;
            setPreviewSale(bill);
            goScreen('inv');
          }}
          onBack={() => goBack('home', 'tx')}
          onToast={showToast}
        />
      )}

      {screen === 'saleReport' && (
        <SaleReportView
          profile={data.profile}
          sales={data.sales}
          onEditSale={(s) => openSaleEditor(s)}
          onBack={() => goBack('home', 'tx')}
          onToast={showToast}
        />
      )}

      {screen === 'purchaseList' && (
        <PurchaseListView
          profile={data.profile}
          purchases={data.purchases}
          suppliers={data.suppliers}
          onAddPurchase={() => openPurchaseEditor()}
          onScanBill={() => setScanModal({ open: true, defaultMode: 'purchase' })}
          onEditPurchase={(b) => openPurchaseEditor(b)}
          onDeletePurchase={async (id) => {
            await handleDeletePurchases([id]);
          }}
          onDeletePurchases={handleDeletePurchases}
          onAddSupplier={() => {
            setEditingSupplier(null);
            setPartyPreset({ name: '', phone: '' });
            setSupplierReturnTo('purchaseList');
            goScreen('supplierForm');
          }}
          onEditSupplier={(s) => {
            setEditingSupplier(s);
            setPartyPreset({ name: '', phone: '' });
            setSupplierReturnTo('purchaseList');
            goScreen('supplierForm');
          }}
          onDeleteSuppliers={handleDeleteSuppliers}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {screen === 'genReport' && (
        <GeneralReportsView
          mode={genMode}
          profile={data.profile}
          products={data.items}
          sales={data.sales}
          purchases={data.purchases}
          pnl={data.pnl}
          onSavePnl={handleSavePnl}
          onEditPurchase={(b) => openPurchaseEditor(b)}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {screen === 'gstReport' && (
        <GstReportsView
          reportName={gstName}
          profile={data.profile}
          sales={data.sales}
          purchases={data.purchases}
          customers={data.customers}
          suppliers={data.suppliers}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {screen === 'stockSummary' && (
        <StockSummaryView
          profile={data.profile}
          products={data.items}
          sales={data.sales}
          purchases={data.purchases}
          onSaveItem={async (item) => {
            const saved = await saveItem(user.uid, item, activeFirmId);
            setData((d) => ({
              ...d,
              items: d.items.map((p) => (p.id === saved.id ? saved : p)),
            }));
          }}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {screen === 'settings' && (
        <SettingsView
          settings={data.settings}
          user={user}
          syncing={syncing}
          onSync={() => void handleManualSync(false)}
          onSaveSettings={handleSaveSettings}
          onOpenProfile={() => goScreen('profileView')}
          onOpenFirms={() => goScreen('firms')}
          onSignOut={handleSignOut}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {screen === 'backup' && (
        <BackupView
          snapshot={data}
          onRestore={handleRestoreBackup}
          onBack={() => goBack('home', 'menu')}
          onToast={showToast}
        />
      )}

      {scanModal.open && (
        <ScanBillModal
          defaultMode={scanModal.defaultMode}
          businessName={data.profile.name}
          businessGstin={data.profile.gstin}
          onApply={handleApplyScannedBill}
          onClose={() => setScanModal((m) => ({ ...m, open: false }))}
        />
      )}

      {paymentModal.open && paymentModal.bill && (
        <PaymentModal
          bill={paymentModal.bill}
          customerId={findCustomerIdByName(paymentModal.bill.cust)}
          allSales={data.sales}
          allPayments={data.customerPayments}
          editingPayment={paymentModal.editing}
          onSave={handleSaveCustomerPayment}
          onDelete={paymentModal.editing ? handleDeleteCustomerPayment : undefined}
          onClose={() => setPaymentModal({ open: false, bill: null, editing: null })}
          onToast={showToast}
        />
      )}

      {receiptModal.open && receiptModal.payment && receiptModal.bill && (
        <PaymentReceiptModal
          payment={receiptModal.payment}
          bill={receiptModal.bill}
          profile={data.profile}
          customers={data.customers}
          allSales={data.sales}
          allPayments={data.customerPayments}
          onClose={() => setReceiptModal({ open: false, payment: null, bill: null })}
          onToast={showToast}
        />
      )}

      {sheet && (
        <SheetModal
          title={sheet.title}
          actions={sheet.actions}
          onClose={closeSheet}
        />
      )}

      <Toast message={toastMsg} />
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BillingApp />
    </ErrorBoundary>
  );
}
