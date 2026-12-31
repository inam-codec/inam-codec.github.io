import {
  ChevronDown,
  ChevronRight,
  Download,
  Home,
  Menu,
  MoreVertical,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  GST_REPORT_NAMES,
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type GstReportName,
  type LedgerPaymentEntry,
} from '../types/billing';
import { iso, M, N, nice, R, rs } from '../lib/format';
import { PaymentsTabView } from './PaymentsTabView';
import { PWAInstallButton } from './PWAInstallButton';
import invoxLogoUrl from '../assets/invox-logo.webp';

interface HomeViewProps {
  profile: BusinessProfile;
  sales: BillRecord[];
  customers: Customer[];
  ledgerPayments: LedgerPaymentEntry[];
  homeTab: 'tx' | 'parties' | 'payments' | 'menu';
  firmsCount?: number;
  syncing?: boolean;
  onSync?: () => void;
  onSetHomeTab: (tab: 'tx' | 'parties' | 'payments' | 'menu') => void;
  onOpenProfile: () => void;
  onOpenFirms: () => void;
  onNewSale: () => void;
  onScanBill?: () => void;
  onEditSale: (s: BillRecord) => void;
  onDownloadSale: (s: BillRecord) => void;
  onShareSale: (s: BillRecord) => void;
  onMoreSale: (s: BillRecord) => void;
  onOpenSaleReport: () => void;
  onOpenStatement: (customerName?: string) => void;
  onOpenPartyLedger: (customerName: string) => void;
  onAddParty: () => void;
  onEditParty: (c: Customer) => void;
  onDeleteParties: (ids: string[]) => Promise<void>;
  onOpenPurchases: () => void;
  onOpenGenReport: (mode: 'pr' | 'pl') => void;
  onOpenGstReport: (name: GstReportName) => void;
  onOpenStock: () => void;
  onOpenSettings: () => void;
  onOpenBackup: () => void;
  onToast: (msg: string) => void;
}

export function HomeView(props: HomeViewProps) {
  const {
    profile,
    sales,
    customers,
    ledgerPayments,
    homeTab,
    firmsCount = 1,
    syncing,
    onSync,
    onSetHomeTab,
    onOpenProfile,
    onOpenFirms,
    onNewSale,
    onScanBill,
    onEditSale,
    onDownloadSale,
    onShareSale,
    onMoreSale,
    onOpenSaleReport,
    onOpenStatement,
    onOpenPartyLedger,
    onAddParty,
    onEditParty,
    onDeleteParties,
    onOpenPurchases,
    onOpenGenReport,
    onOpenGstReport,
    onOpenStock,
    onOpenSettings,
    onOpenBackup,
    onToast,
  } = props;

  const [txQuery, setTxQuery] = useState('');
  const [partyQuery, setPartyQuery] = useState('');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openSubMenu, setOpenSubMenu] = useState<string | null>(null);
  const [partySelectMode, setPartySelectMode] = useState(false);
  const [selectedPartyIds, setSelectedPartyIds] = useState<string[]>([]);
  const [confirmDeletePartyId, setConfirmDeletePartyId] = useState<string | null>(null);
  const [confirmBulkDeleteParties, setConfirmBulkDeleteParties] = useState(false);
  const [deletingParties, setDeletingParties] = useState(false);

  useEffect(() => {
    if (homeTab !== 'parties') {
      setPartySelectMode(false);
      setSelectedPartyIds([]);
      setConfirmDeletePartyId(null);
      setConfirmBulkDeleteParties(false);
    }
  }, [homeTab]);

  const togglePartySelection = (id: string) => {
    setConfirmBulkDeleteParties(false);
    setSelectedPartyIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning,' : h < 17 ? 'Good afternoon,' : 'Good evening,';
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const curKey = iso(new Date(now.getFullYear(), now.getMonth(), 1)).slice(0, 7);
    const prevKey = iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
    const curBills = sales.filter((s) => s.date.startsWith(curKey));
    const prevBills = sales.filter((s) => s.date.startsWith(prevKey));
    const curTotal = curBills.reduce((a, s) => a + s.total, 0);
    const prevTotal = prevBills.reduce((a, s) => a + s.total, 0);
    const change = prevTotal
      ? `, ${curTotal >= prevTotal ? 'up' : 'down'} ${Math.abs(Math.round(((curTotal - prevTotal) / prevTotal) * 100))}% on last month`
      : '';
    return { curTotal, curCount: curBills.length, change };
  }, [sales]);

  const deferredTxQuery = useDeferredValue(txQuery);
  const deferredPartyQuery = useDeferredValue(partyQuery);

  const sortedSales = useMemo(
    () => [...sales].sort((a, b) => b.date.localeCompare(a.date) || N(b.no) - N(a.no)),
    [sales],
  );

  const filteredSales = useMemo(() => {
    const q = deferredTxQuery.trim().toLowerCase();
    if (!q) return sortedSales;
    return sortedSales.filter((s) => `${s.cust}${s.pre}${s.no}`.toLowerCase().includes(q));
  }, [sortedSales, deferredTxQuery]);

  // O(N) precomputed party due balances and latest bill date (avoids filtering/sorting inside .map)
  const partyStatsMap = useMemo(() => {
    const salesByCust = new Map<string, BillRecord[]>();
    for (const s of sales) {
      const k = s.cust.trim().toLowerCase();
      if (!k) continue;
      const arr = salesByCust.get(k);
      if (arr) arr.push(s);
      else salesByCust.set(k, [s]);
    }
    const standaloneByCust = new Map<string, number>();
    for (const lp of ledgerPayments) {
      if (!lp.standalone) continue;
      const k = lp.customerName.trim().toLowerCase();
      if (!k) continue;
      standaloneByCust.set(k, R((standaloneByCust.get(k) || 0) + lp.amount));
    }
    const result = new Map<string, { bal: number; lastBillDate?: string }>();
    for (const [k, list] of salesByCust.entries()) {
      list.sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no));
      const billDue = R(list.reduce((a, s) => a + s.due, N(list[0]?.prev)));
      const paid = standaloneByCust.get(k) || 0;
      result.set(k, {
        bal: R(Math.max(0, billDue - paid)),
        lastBillDate: list[list.length - 1]?.date,
      });
    }
    return result;
  }, [sales, ledgerPayments]);

  const filteredParties = useMemo(() => {
    const q = deferredPartyQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, deferredPartyQuery]);

  const soon = (label: string) => () => onToast(`${label} is coming later.`);

  return (
    <>
    <section className="pb-32 anim-rise">
      {/* Header */}
      <div className="flex items-center gap-3 pb-3 mb-3 border-b border-[var(--line)]">
        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="Open business profile"
          className="w-[46px] h-[46px] rounded-[14px] flex-none bg-cover bg-center border border-[var(--line)] cursor-pointer active:scale-95 transition overflow-hidden bg-white shadow-sm"
          style={profile.logo ? { backgroundImage: `url("${profile.logo}")` } : undefined}
        >
          {profile.logo ? (
            ''
          ) : (
            <img
              src={invoxLogoUrl}
              alt="Aura Invox"
              decoding="sync"
              className="w-full h-full object-cover"
            />
          )}
        </button>
        <button
          type="button"
          onClick={onOpenFirms}
          aria-label="Switch or manage firms"
          className="min-w-0 flex-1 text-left cursor-pointer active:opacity-75 transition"
        >
          <div className="text-[11px] font-medium text-[var(--mut)] leading-tight">{greeting}</div>
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-lg font-bold tracking-tight truncate">{profile.name}</span>
            <ChevronDown className="w-4 h-4 text-[var(--mut)] shrink-0" />
          </div>
          {firmsCount > 1 && (
            <div className="text-[10px] font-medium text-[var(--mut)] leading-tight">
              {firmsCount} firms • Tap to switch
            </div>
          )}
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton compact />
          {onSync && (
            <button
              type="button"
              disabled={syncing}
              onClick={onSync}
              aria-label="Sync now"
              className="w-9 h-9 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer active:scale-95 transition disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Hero Stats (Transactions tab only) */}
      {homeTab === 'tx' && (
        <button
          type="button"
          onClick={onOpenSaleReport}
          className="stat-hero w-full text-left rounded-[22px] p-4 mb-3 cursor-pointer active:scale-[0.99] transition-transform duration-100"
        >
          <span className="block text-xs font-medium text-[var(--mut)]">
            Sales this month{stats.change}
          </span>
          <span className="block text-3xl font-bold tracking-tight mt-1 break-words">
            {rs(stats.curTotal)}
          </span>
          <span className="block text-xs font-medium text-[var(--mut)] mt-1">
            {stats.curCount} {stats.curCount === 1 ? 'bill' : 'bills'} this month
          </span>
        </button>
      )}

      {/* Segmented Home Navigation */}
      {(homeTab === 'tx' || homeTab === 'parties') && (
        <div className="flex items-center gap-1.5 mb-3">
          <button
            type="button"
            onClick={() => onSetHomeTab('tx')}
            className={`flex-1 py-2.5 px-3 rounded-full text-xs font-semibold border cursor-pointer transition ${
              homeTab === 'tx'
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'glass-card text-[var(--mut)]'
            }`}
          >
            Transactions
          </button>
          <button
            type="button"
            onClick={() => onSetHomeTab('parties')}
            className={`flex-1 py-2.5 px-3 rounded-full text-xs font-semibold border cursor-pointer transition ${
              homeTab === 'parties'
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'glass-card text-[var(--mut)]'
            }`}
          >
            Parties
          </button>
          <button
            type="button"
            onClick={onOpenSaleReport}
            className="glass-card flex-1 py-2.5 px-3 rounded-full text-xs font-semibold text-[var(--ink)] cursor-pointer active:scale-[0.99] transition"
          >
            Sale report
          </button>
        </div>
      )}

      {/* Transactions Tab */}
      {homeTab === 'tx' && (
        <div className="anim-rise space-y-2.5">
          <input
            type="search"
            value={txQuery}
            onChange={(e) => setTxQuery(e.target.value)}
            placeholder="Search transactions"
            aria-label="Search transactions"
            className="field-input"
          />

          <div className="flex flex-col gap-2.5">
            {filteredSales.map((s) => (
              <div
                key={s.id}
                onClick={() => onEditSale(s)}
                className="glass-card list-row-opt rounded-[22px] p-4 cursor-pointer active:scale-[0.99] transition-transform duration-100"
              >
                <div className="flex justify-between items-start gap-2.5">
                  <div className="min-w-0">
                    <div className="font-bold text-base leading-tight truncate">{s.cust}</div>
                    <div className="text-xs text-[var(--mut)] mt-0.5">
                      {s.pre}
                      {s.no}, {s.date}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-base">{M(s.total)}</div>
                    <div className="text-xs text-[var(--mut)]">Balance {M(s.due)}</div>
                  </div>
                </div>
                <div className="flex justify-end items-center gap-1.5 mt-2.5">
                  <button
                    type="button"
                    aria-label="Download"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadSale(s);
                    }}
                    className="p-1.5 px-2.5 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Share"
                    onClick={(e) => {
                      e.stopPropagation();
                      onShareSale(s);
                    }}
                    className="p-1.5 px-2.5 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="More"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoreSale(s);
                    }}
                    className="p-1.5 px-2.5 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {filteredSales.length === 0 && (
              <p className="text-sm text-[var(--mut)] text-center py-6">
                {txQuery ? 'No matching sales.' : 'No sales yet. Tap New sale.'}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Parties Tab */}
      {homeTab === 'parties' && (
        <div className="anim-rise">
          <button
            type="button"
            onClick={() => onOpenStatement()}
            className="glass-card w-full py-3 rounded-full text-sm font-semibold text-[var(--ink)] mb-3 cursor-pointer"
          >
            Party statement
          </button>
          <div className="flex items-center gap-2 mb-3">
            <input
              type="search"
              value={partyQuery}
              onChange={(e) => setPartyQuery(e.target.value)}
              placeholder="Search any party"
              aria-label="Search parties"
              className="field-input flex-1"
            />
            {filteredParties.length > 0 && !partySelectMode && (
              <button
                type="button"
                onClick={() => {
                  setPartySelectMode(true);
                  setSelectedPartyIds([]);
                  setConfirmDeletePartyId(null);
                  setConfirmBulkDeleteParties(false);
                }}
                className="px-3.5 py-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
              >
                Select
              </button>
            )}
          </div>

          {partySelectMode && (
            <div className="glass-card rounded-[18px] px-3.5 py-2.5 mb-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmBulkDeleteParties(false);
                  const allVisibleIds = filteredParties.map((c) => c.id);
                  const allSelected =
                    allVisibleIds.length > 0 &&
                    allVisibleIds.every((id) => selectedPartyIds.includes(id));
                  setSelectedPartyIds(allSelected ? [] : allVisibleIds);
                }}
                className="text-xs font-semibold text-[var(--acc)] cursor-pointer"
              >
                {filteredParties.length > 0 &&
                filteredParties.every((c) => selectedPartyIds.includes(c.id))
                  ? 'Deselect all'
                  : 'Select all'}
              </button>
              <span className="text-xs font-semibold text-[var(--mut)]">
                {selectedPartyIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => {
                  setPartySelectMode(false);
                  setSelectedPartyIds([]);
                  setConfirmBulkDeleteParties(false);
                }}
                className="text-xs font-semibold text-[var(--mut)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {filteredParties.map((c) => {
              const pStat = partyStatsMap.get(c.name.trim().toLowerCase());
              const bal = pStat?.bal || 0;
              const lastBillDate = pStat?.lastBillDate;
              const isSelected = selectedPartyIds.includes(c.id);
              const armed = confirmDeletePartyId === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    if (partySelectMode) {
                      togglePartySelection(c.id);
                    } else {
                      onOpenStatement(c.name);
                    }
                  }}
                  className={`glass-card list-row-opt rounded-[22px] p-4 flex justify-between items-center gap-3 cursor-pointer transition-transform duration-100 ${
                    isSelected ? 'ring-2 ring-[var(--err)]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {partySelectMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => togglePartySelection(c.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${c.name}`}
                        className="w-4 h-4 accent-[var(--err)] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-base truncate">{c.name}</div>
                      <div className="text-xs text-[var(--mut)]">
                        {lastBillDate ? nice(lastBillDate) : c.phone || 'No sales yet'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end gap-1.5 shrink-0">
                    <div className="font-bold text-base">{M(bal)}</div>
                    {bal > 0 && <div className="text-[11px] text-[var(--mut)]">You&apos;ll get</div>}
                    {!partySelectMode && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeletePartyId(null);
                            onEditParty(c);
                          }}
                          className="text-xs font-semibold px-3 py-1 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={deletingParties}
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!armed) {
                              setConfirmDeletePartyId(c.id);
                              return;
                            }
                            setDeletingParties(true);
                            try {
                              setConfirmDeletePartyId(null);
                              await onDeleteParties([c.id]);
                            } finally {
                              setDeletingParties(false);
                            }
                          }}
                          className={`text-xs font-semibold px-3 py-1 rounded-full border cursor-pointer disabled:opacity-60 ${
                            armed
                              ? 'border-[var(--err)] text-[var(--err)] bg-[var(--card)]'
                              : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                          }`}
                        >
                          {armed ? 'Confirm' : 'Delete'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredParties.length === 0 && (
              <p className="text-sm text-[var(--mut)] text-center py-6">No parties found.</p>
            )}
          </div>
        </div>
      )}

      {/* Menu Tab */}
      {homeTab === 'menu' && (
        <div className="space-y-3 anim-rise">
          <div className="glass-card rounded-[20px] px-4 py-3 flex items-center gap-3">
            <img
              src={invoxLogoUrl}
              alt="Aura Invox"
              decoding="sync"
              className="w-10 h-10 rounded-[12px] shrink-0 shadow-[0_6px_16px_rgba(91,33,182,0.18)]"
            />
            <div className="min-w-0 leading-tight">
              <div className="text-[19px] font-extrabold tracking-tight text-[#13022c] dark:text-white">
                Aura Invox
              </div>
              <div className="text-[11px] font-light tracking-[0.1em] text-[var(--mut)]">
                by Xotific
              </div>
            </div>
          </div>
          <div className="glass-card rounded-[22px] px-4 py-1.5">
          {/* Sale */}
          <MenuGroup
            label="Sale"
            isOpen={openMenu === 'Sale'}
            onToggle={() => setOpenMenu(openMenu === 'Sale' ? null : 'Sale')}
          >
            <MenuItem label="Sale invoice" onClick={onOpenSaleReport} />
            <MenuItem label="Payment-In" onClick={soon('Payment-In')} />
            <MenuItem label="Sale return (credit note)" onClick={soon('Sale return')} />
            <MenuItem label="Estimate / Quotation" onClick={soon('Estimate / Quotation')} />
            <MenuItem label="Sale order" onClick={soon('Sale order')} />
            <MenuItem label="Delivery challan" onClick={soon('Delivery challan')} />
            <MenuItem label="Mobile POS" onClick={soon('Mobile POS')} />
          </MenuGroup>

          {/* Purchase */}
          <MenuGroup
            label="Purchase"
            isOpen={openMenu === 'Purchase'}
            onToggle={() => setOpenMenu(openMenu === 'Purchase' ? null : 'Purchase')}
          >
            <MenuItem label="Purchase bills" onClick={onOpenPurchases} />
            <MenuItem label="Payment-Out" onClick={soon('Payment-Out')} />
            <MenuItem label="Purchase return (debit note)" onClick={soon('Purchase return')} />
            <MenuItem label="Purchase order" onClick={soon('Purchase order')} />
          </MenuGroup>

          {/* Reports */}
          <MenuGroup
            label="Reports"
            isOpen={openMenu === 'Reports'}
            onToggle={() => setOpenMenu(openMenu === 'Reports' ? null : 'Reports')}
          >
            <MenuSubGroup
              label="Transaction"
              isOpen={openSubMenu === 'Transaction'}
              onToggle={() =>
                setOpenSubMenu(openSubMenu === 'Transaction' ? null : 'Transaction')
              }
            >
              <MenuItem nested label="Sale report" onClick={onOpenSaleReport} />
              <MenuItem nested label="Purchase report" onClick={() => onOpenGenReport('pr')} />
              <MenuItem nested label="Profit and loss" onClick={() => onOpenGenReport('pl')} />
            </MenuSubGroup>
            <MenuSubGroup
              label="GST reports"
              isOpen={openSubMenu === 'GST'}
              onToggle={() => setOpenSubMenu(openSubMenu === 'GST' ? null : 'GST')}
            >
              {GST_REPORT_NAMES.map((name) => (
                <MenuItem
                  key={name}
                  nested
                  label={name}
                  onClick={() => onOpenGstReport(name)}
                />
              ))}
            </MenuSubGroup>
            <MenuSubGroup
              label="Item / stock reports"
              isOpen={openSubMenu === 'Stock'}
              onToggle={() => setOpenSubMenu(openSubMenu === 'Stock' ? null : 'Stock')}
            >
              <MenuItem nested label="Stock summary report" onClick={onOpenStock} />
            </MenuSubGroup>
          </MenuGroup>

          <button
            type="button"
            onClick={onOpenFirms}
            className="w-full flex items-center justify-between py-4 border-b border-[var(--line)] font-semibold text-base text-[var(--ink)] cursor-pointer"
          >
            <span>Multiple firms</span>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mut)]">
              {firmsCount > 1 ? `${firmsCount} firms` : ''}
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full flex items-center justify-between py-4 border-b border-[var(--line)] font-semibold text-base text-[var(--ink)] cursor-pointer"
          >
            <span>Settings</span>
            <ChevronRight className="w-4 h-4 text-[var(--mut)]" />
          </button>

          <button
            type="button"
            onClick={onOpenBackup}
            className="w-full flex items-center justify-between py-4 font-semibold text-base text-[var(--ink)] cursor-pointer"
          >
            <span>Backup and restore</span>
            <ChevronRight className="w-4 h-4 text-[var(--mut)]" />
          </button>
          </div>
        </div>
      )}

      {/* Payments Tab */}
      {homeTab === 'payments' && (
        <PaymentsTabView
          profile={profile}
          sales={sales}
          customers={customers}
          ledgerPayments={ledgerPayments}
          onOpenStatement={onOpenStatement}
          onOpenPartyLedger={onOpenPartyLedger}
          onToast={onToast}
        />
      )}
    </section>

      {/* Floating Bottom Dock */}
      <div className="no-print fixed left-0 right-0 bottom-0 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 px-3 z-20 pointer-events-none">
        <div className="max-w-[480px] mx-auto flex flex-col items-center gap-2.5">
          {homeTab === 'tx' && (
            <div className="pointer-events-auto flex items-center gap-2">
              {onScanBill && (
                <button
                  type="button"
                  onClick={onScanBill}
                  className="px-5 py-3 rounded-full bg-[var(--ink)] text-[var(--bg)] font-bold text-sm shadow-lg active:scale-95 transition cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  Scan bill
                </button>
              )}
              <button
                type="button"
                onClick={onNewSale}
                className="px-6 py-3 rounded-full bg-[var(--acc)] text-[var(--on)] font-bold text-sm shadow-lg active:scale-95 transition cursor-pointer"
              >
                + New sale
              </button>
            </div>
          )}
          {homeTab === 'parties' && !partySelectMode && (
            <button
              type="button"
              onClick={onAddParty}
              className="pointer-events-auto px-6 py-3 rounded-full bg-[var(--acc)] text-[var(--on)] font-bold text-sm shadow-lg active:scale-95 transition cursor-pointer"
            >
              + Add new party
            </button>
          )}
          {homeTab === 'parties' && partySelectMode && selectedPartyIds.length > 0 && (
            <button
              type="button"
              disabled={deletingParties}
              onClick={async () => {
                if (!confirmBulkDeleteParties) {
                  setConfirmBulkDeleteParties(true);
                  return;
                }
                setDeletingParties(true);
                try {
                  await onDeleteParties(selectedPartyIds);
                  setSelectedPartyIds([]);
                  setPartySelectMode(false);
                  setConfirmBulkDeleteParties(false);
                } finally {
                  setDeletingParties(false);
                }
              }}
              className="pointer-events-auto px-6 py-3 rounded-full bg-[var(--err)] text-white font-bold text-sm shadow-lg active:scale-95 transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
            >
              <Trash2 className="w-4 h-4" />
              {confirmBulkDeleteParties
                ? `Tap again to delete (${selectedPartyIds.length})`
                : `Delete selected (${selectedPartyIds.length})`}
            </button>
          )}
          <nav className="dock-pill pointer-events-auto flex gap-1 p-1.5 rounded-full w-full max-w-[332px]">
            <button
              type="button"
              onClick={() => onSetHomeTab('tx')}
              className={`flex-1 py-2 px-2 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                homeTab === 'tx' || homeTab === 'parties'
                  ? 'bg-white text-[#16161c]'
                  : 'text-[#bbbcc8]'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              Home
            </button>
            <button
              type="button"
              onClick={() => onSetHomeTab('payments')}
              className={`flex-1 py-2 px-2 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                homeTab === 'payments' ? 'bg-white text-[#16161c]' : 'text-[#bbbcc8]'
              }`}
            >
              <Wallet className="w-4 h-4 shrink-0" />
              Payments
            </button>
            <button
              type="button"
              onClick={() => onSetHomeTab('menu')}
              className={`flex-1 py-2 px-2 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                homeTab === 'menu' ? 'bg-white text-[#16161c]' : 'text-[#bbbcc8]'
              }`}
            >
              <Menu className="w-4 h-4 shrink-0" />
              Menu
            </button>
          </nav>
        </div>
      </div>
    </>
  );
}

function MenuGroup({
  label,
  isOpen,
  onToggle,
  children,
}: {
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-[var(--line)]">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="w-full flex items-center justify-between py-4 font-semibold text-base text-[var(--ink)] cursor-pointer"
      >
        <span>{label}</span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--mut)] transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>
      {isOpen && <div className="pb-2 pl-3 flex flex-col gap-0.5 anim-rise">{children}</div>}
    </div>
  );
}

function MenuSubGroup({
  label,
  isOpen,
  onToggle,
  children,
}: {
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="w-full flex items-center justify-between py-2.5 px-2 rounded-xl text-left text-sm font-semibold text-[var(--mut)] hover:text-[var(--ink)] cursor-pointer"
      >
        <span>{label}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && <div className="pl-4 flex flex-col gap-0.5">{children}</div>}
    </div>
  );
}

function MenuItem({
  label,
  onClick,
  nested,
}: {
  label: string;
  onClick: () => void;
  nested?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left py-2.5 px-2 rounded-xl text-sm font-medium text-[var(--mut)] hover:text-[var(--ink)] active:bg-[var(--bg)] cursor-pointer ${
        nested ? 'text-[13px]' : ''
      }`}
    >
      {label}
    </button>
  );
}
