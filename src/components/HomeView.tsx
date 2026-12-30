import {
  ChevronDown,
  ChevronRight,
  Download,
  Home,
  Menu,
  MoreVertical,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  GST_REPORT_NAMES,
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type CustomerPayment,
  type GstReportName,
} from '../types/billing';
import {
  chequeStatusBadgeClass,
  chequeStatusLabel,
  computeBillPaymentSummary,
  computeCustomerCreditSummary,
  computeDashboardFinancials,
  computePreviousBalanceForBill,
  paymentMethodBadgeClass,
  paymentStatusBadgeClass,
  paymentStatusLabel,
} from '../lib/creditHelpers';
import { iso, M, N, nice, R, rs, todayIso } from '../lib/format';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeViewProps {
  profile: BusinessProfile;
  sales: BillRecord[];
  customers: Customer[];
  customerPayments: CustomerPayment[];
  homeTab: 'tx' | 'parties' | 'menu';
  firmsCount?: number;
  syncing?: boolean;
  onSync?: () => void;
  onSetHomeTab: (tab: 'tx' | 'parties' | 'menu') => void;
  onOpenProfile: () => void;
  onOpenFirms: () => void;
  onNewSale: () => void;
  onScanBill?: () => void;
  onEditSale: (s: BillRecord) => void;
  onOpenSalePayments: (s: BillRecord, mode?: 'all' | 'pending') => void;
  onRecordPayment: (s: BillRecord) => void;
  onOpenPaymentHistory: () => void;
  onOpenPendingHistory: () => void;
  onDownloadSale: (s: BillRecord) => void;
  onShareSale: (s: BillRecord) => void;
  onMoreSale: (s: BillRecord) => void;
  onOpenSaleReport: () => void;
  onOpenStatement: (customerName?: string) => void;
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
    customerPayments,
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
    onOpenSalePayments,
    onRecordPayment,
    onOpenPaymentHistory,
    onOpenPendingHistory,
    onDownloadSale,
    onShareSale,
    onMoreSale,
    onOpenSaleReport,
    onOpenStatement,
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
  const [homeDrawer, setHomeDrawer] = useState<'none' | 'due' | 'recent'>('none');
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

  const financials = useMemo(
    () => computeDashboardFinancials(sales, customers, customerPayments, todayIso()),
    [sales, customers, customerPayments],
  );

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

  const filteredSales = useMemo(() => {
    const q = txQuery.toLowerCase();
    return [...sales]
      .sort((a, b) => b.date.localeCompare(a.date) || N(b.no) - N(a.no))
      .filter((s) => `${s.cust}${s.pre}${s.no}`.toLowerCase().includes(q));
  }, [sales, txQuery]);

  const filteredParties = useMemo(() => {
    const q = partyQuery.toLowerCase();
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, partyQuery]);

  const soon = (label: string) => () => onToast(`${label} is coming later.`);

  return (
    <section className="pb-32 anim-rise">
      {/* Header */}
      <div className="flex items-center gap-2.5 pb-2.5 mb-2.5 border-b border-[var(--line)]">
        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="Open business profile"
          className="w-[46px] h-[46px] rounded-full flex-none font-bold text-base bg-[var(--ink)] text-[var(--bg)] bg-cover bg-center border border-[var(--line)] cursor-pointer active:scale-95 transition overflow-hidden"
          style={profile.logo ? { backgroundImage: `url("${profile.logo}")` } : undefined}
        >
          {profile.logo ? '' : (profile.name || 'B').charAt(0).toUpperCase()}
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

      {/* Financial Overview (Transactions tab only) */}
      {homeTab === 'tx' && (
        <div className="space-y-1.5 mb-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onOpenSaleReport}
              className="stat-hero col-span-2 text-left rounded-[18px] px-3.5 py-2.5 cursor-pointer active:scale-[0.99] transition"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--mut)] truncate">
                  Sales this month{stats.change}
                </span>
                <span className="text-[10px] font-semibold text-[var(--mut)] shrink-0">
                  {stats.curCount} bills
                </span>
              </div>
              <span className="block text-2xl font-bold tracking-tight mt-0.5 break-words">
                {rs(stats.curTotal)}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenPaymentHistory}
              className="glass-card text-left rounded-[16px] px-3 py-2 cursor-pointer active:scale-[0.99] transition"
            >
              <span className="block text-[10px] font-medium text-[var(--mut)] leading-tight">
                Total Customer Payments
              </span>
              <span className="block text-base font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 break-words">
                {rs(financials.totalCustomerPayments)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSetHomeTab('parties')}
              className="glass-card text-left rounded-[16px] px-3 py-2 cursor-pointer active:scale-[0.99] transition"
            >
              <span className="block text-[10px] font-medium text-[var(--mut)] leading-tight">
                Total Outstanding Balance
              </span>
              <span className="block text-base font-bold text-rose-700 dark:text-rose-300 mt-0.5 break-words">
                {rs(financials.totalOutstandingBalance)}
              </span>
            </button>

            <div className="glass-card col-span-2 rounded-[16px] px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-medium text-[var(--mut)] leading-tight">
                  Total Credit Sales
                </span>
                <span className="block text-base font-bold text-amber-700 dark:text-amber-300 mt-0.5 break-words">
                  {rs(financials.totalCreditSales)}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenPaymentHistory}
                className="text-right text-[10px] leading-snug shrink-0 cursor-pointer"
              >
                <div className="text-[var(--mut)]">
                  Today:{' '}
                  <span className="font-bold text-emerald-700 dark:text-emerald-300 underline">
                    {rs(financials.todayCollections)}
                  </span>
                </div>
                <div className="text-[var(--mut)]">
                  This month:{' '}
                  <span className="font-bold text-[var(--ink)] underline">
                    {rs(financials.monthCollections)}
                  </span>
                </div>
              </button>
            </div>
          </div>

          {financials.totalPendingCheques > 0 && (
            <button
              type="button"
              onClick={onOpenPendingHistory}
              className="w-full glass-card rounded-[14px] px-3 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer border-indigo-500/30"
            >
              <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                {financials.pendingChequeCount} pending cheque
                {financials.pendingChequeCount === 1 ? '' : 's'} · View history
              </span>
              <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                {rs(financials.totalPendingCheques)}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Single-line navigation bar (Home only) */}
      {homeTab !== 'menu' && (
        <div className="flex items-center gap-1 mb-2.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => onSetHomeTab('tx')}
            className={`flex-auto whitespace-nowrap py-2 px-2 rounded-full text-[11px] font-semibold tracking-tight border cursor-pointer transition ${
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
            className={`flex-auto whitespace-nowrap py-2 px-2 rounded-full text-[11px] font-semibold tracking-tight border cursor-pointer transition ${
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
            className="glass-card flex-auto whitespace-nowrap py-2 px-2 rounded-full text-[11px] font-semibold tracking-tight text-[var(--ink)] cursor-pointer active:scale-[0.99] transition"
          >
            Sale report
          </button>
          <button
            type="button"
            onClick={onOpenPaymentHistory}
            className="glass-card flex-auto whitespace-nowrap py-2 px-2 rounded-full text-[11px] font-semibold tracking-tight text-[var(--ink)] cursor-pointer active:scale-[0.99] transition"
          >
            Payment history
          </button>
        </div>
      )}

      {/* Transactions Tab */}
      {homeTab === 'tx' && (
        <div className="anim-rise space-y-2">
          <input
            type="search"
            value={txQuery}
            onChange={(e) => setTxQuery(e.target.value)}
            placeholder="Search transactions"
            aria-label="Search transactions"
            className="field-input"
          />

          {/* Compact single-row quick summary toggle */}
          {(financials.customersWithBalance.length > 0 || financials.recentPayments.length > 0) && (
            <div className="space-y-1.5">
              <div className="flex gap-1.5">
                {financials.customersWithBalance.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHomeDrawer((d) => (d === 'due' ? 'none' : 'due'))}
                    className={`flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-semibold border flex items-center justify-between gap-1 cursor-pointer transition ${
                      homeDrawer === 'due'
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'glass-card text-[var(--mut)]'
                    }`}
                  >
                    <span className="truncate">
                      Due parties ({financials.customersWithBalance.length})
                    </span>
                    <span
                      className={`shrink-0 font-bold ${
                        homeDrawer === 'due'
                          ? 'text-[var(--bg)]'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {homeDrawer === 'due' ? '−' : rs(financials.totalOutstandingBalance)}
                    </span>
                  </button>
                )}
                {financials.recentPayments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHomeDrawer((d) => (d === 'recent' ? 'none' : 'recent'))}
                    className={`flex-1 py-1.5 px-2.5 rounded-full text-[11px] font-semibold border flex items-center justify-between gap-1 cursor-pointer transition ${
                      homeDrawer === 'recent'
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'glass-card text-[var(--mut)]'
                    }`}
                  >
                    <span className="truncate">Recent payments</span>
                    <span
                      className={`shrink-0 font-bold ${
                        homeDrawer === 'recent' ? 'text-[var(--bg)]' : 'text-[var(--acc)]'
                      }`}
                    >
                      {homeDrawer === 'recent' ? '−' : financials.recentPayments.length}
                    </span>
                  </button>
                )}
              </div>

              {homeDrawer === 'due' && financials.customersWithBalance.length > 0 && (
                <div className="glass-card rounded-[18px] p-2.5 space-y-1.5 anim-rise">
                  {financials.customersWithBalance.slice(0, 6).map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => onOpenStatement(c.name)}
                      className="w-full text-left rounded-xl bg-[var(--bg)] border border-[var(--line)] px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{c.name}</div>
                        <div className="text-[10px] text-[var(--mut)]">
                          {c.unpaidCount > 0 ? `${c.unpaidCount} unpaid` : ''}
                          {c.unpaidCount > 0 && c.partialCount > 0 ? ' · ' : ''}
                          {c.partialCount > 0 ? `${c.partialCount} partial` : ''}
                        </div>
                      </div>
                      <span className="text-xs font-bold text-rose-700 dark:text-rose-300 shrink-0">
                        {M(c.outstanding)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {homeDrawer === 'recent' && financials.recentPayments.length > 0 && (
                <div className="glass-card rounded-[18px] p-2.5 space-y-1.5 anim-rise">
                  {financials.recentPayments.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--line)] px-3 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{p.customerName}</div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="text-[10px] text-[var(--mut)]">
                            {nice(p.date)} · {p.billNo}
                          </span>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${paymentMethodBadgeClass(
                              p.method,
                            )}`}
                          >
                            {p.method}
                          </span>
                          {p.method === 'Cheque' && (
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${chequeStatusBadgeClass(
                                p.chequeStatus,
                              )}`}
                            >
                              {chequeStatusLabel(p.chequeStatus)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-xs font-bold shrink-0">{M(p.amount)}</span>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={onOpenPaymentHistory}
                    className="w-full py-1 text-xs font-bold text-[var(--acc)] cursor-pointer"
                  >
                    View all payments
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            {filteredSales.map((s) => {
              const summary = computeBillPaymentSummary(s, customerPayments);
              const prevBal = computePreviousBalanceForBill(s, sales, customerPayments);
              const combinedPending = R(summary.balance + prevBal);
              return (
                <div
                  key={s.id}
                  onClick={() => onEditSale(s)}
                  className="glass-card rounded-[20px] p-3.5 cursor-pointer active:scale-[0.99] transition"
                >
                  <div className="flex justify-between items-start gap-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-base leading-tight truncate">{s.cust}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${paymentStatusBadgeClass(
                            summary.status,
                          )}`}
                        >
                          {paymentStatusLabel(summary.status)}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--mut)] mt-0.5">
                        {s.pre}
                        {s.no}, {s.date}
                      </div>
                      <div className="text-sm font-bold text-[var(--ink)] mt-0.5">
                        Total {M(summary.total)}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSalePayments(s, 'all');
                          }}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 underline cursor-pointer"
                        >
                          Paid {M(summary.confirmedPaid)}
                        </button>
                      </div>
                      <div
                        className={`text-xs font-semibold ${
                          combinedPending > 0
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-[var(--mut)]'
                        }`}
                      >
                        Balance {M(combinedPending)}
                      </div>
                      {prevBal > 0 && (
                        <div className="text-[10px] font-medium text-[var(--mut)]">
                          Bill {M(summary.balance)} + Prev {M(prevBal)}
                        </div>
                      )}
                      {summary.pendingCheque > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSalePayments(s, 'pending');
                            }}
                            className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold underline cursor-pointer"
                          >
                            Chq pending {M(summary.pendingCheque)}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end items-center gap-1.5 mt-2">
                    {combinedPending > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRecordPayment(s);
                        }}
                        className="px-3 py-1.5 rounded-full text-xs font-bold bg-[var(--acc)] text-[var(--on)] flex items-center gap-1 cursor-pointer mr-auto"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Pay
                      </button>
                    )}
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
              );
            })}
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
              const credit = computeCustomerCreditSummary(c, sales, customerPayments);
              const bal = credit.outstanding;
              const lastBillDate = credit.bills[0]?.bill.date;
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
                  className={`glass-card rounded-[22px] p-4 flex justify-between items-center gap-3 cursor-pointer transition ${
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
                      {credit.bills.length > 0 && (
                        <div className="text-[10px] font-semibold text-[var(--mut)] mt-0.5">
                          {credit.unpaidCount > 0 ? `${credit.unpaidCount} unpaid · ` : ''}
                          {credit.partialCount > 0 ? `${credit.partialCount} partial · ` : ''}
                          {credit.paidCount} paid
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end gap-1.5 shrink-0">
                    <div className={`font-bold text-base ${bal > 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>
                      {M(bal)}
                    </div>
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
        <div className="glass-card rounded-[22px] px-4 py-1.5 anim-rise">
          {/* Sale */}
          <MenuGroup
            label="Sale"
            isOpen={openMenu === 'Sale'}
            onToggle={() => setOpenMenu(openMenu === 'Sale' ? null : 'Sale')}
          >
            <MenuItem label="Sale invoice" onClick={onOpenSaleReport} />
            <MenuItem label="Payment history (Payment-In)" onClick={onOpenPaymentHistory} />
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
              <MenuItem nested label="Payment history" onClick={onOpenPaymentHistory} />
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
      )}

      {/* Floating Bottom Dock */}
      <div className="no-print fixed left-0 right-0 bottom-0 pb-4 pt-2 px-3 z-20 pointer-events-none">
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
          <nav className="dock-pill pointer-events-auto flex gap-1 p-1.5 rounded-full w-[240px]">
            <button
              type="button"
              onClick={() => onSetHomeTab('tx')}
              className={`flex-1 py-2 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                homeTab !== 'menu' ? 'bg-white text-[#16161c]' : 'text-[#bbbcc8]'
              }`}
            >
              <Home className="w-4 h-4" />
              Home
            </button>
            <button
              type="button"
              onClick={() => onSetHomeTab('menu')}
              className={`flex-1 py-2 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                homeTab === 'menu' ? 'bg-white text-[#16161c]' : 'text-[#bbbcc8]'
              }`}
            >
              <Menu className="w-4 h-4" />
              Menu
            </button>
          </nav>
        </div>
      </div>
    </section>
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
