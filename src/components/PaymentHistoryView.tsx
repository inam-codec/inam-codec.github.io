import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  Pencil,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  PAYMENT_METHODS,
  type BillRecord,
  type ChequeStatus,
  type CustomerPayment,
  type PaymentMethod,
} from '../types/billing';
import {
  chequeStatusBadgeClass,
  chequeStatusLabel,
  groupPaymentsByDate,
  isConfirmedPayment,
  paymentMethodBadgeClass,
  sortPaymentsNewestFirst,
} from '../lib/creditHelpers';
import { buildCsvBlob, downloadBlob, M, nice, R } from '../lib/format';

interface PaymentHistoryViewProps {
  sales: BillRecord[];
  customerPayments: CustomerPayment[];
  title?: string;
  initialStatusFilter?: 'all' | 'confirmed' | 'pending' | 'bounced';
  initialBillId?: string;
  readOnly?: boolean;
  onEditPayment: (payment: CustomerPayment, bill: BillRecord) => void;
  onDeletePayment: (payment: CustomerPayment) => Promise<void>;
  onUpdateChequeStatus: (payment: CustomerPayment, status: ChequeStatus) => Promise<void>;
  onViewReceipt: (payment: CustomerPayment, bill: BillRecord) => void;
  onOpenBill: (bill: BillRecord) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function PaymentHistoryView({
  sales,
  customerPayments,
  title = 'Payment history',
  initialStatusFilter = 'all',
  initialBillId,
  readOnly = false,
  onEditPayment,
  onDeletePayment,
  onUpdateChequeStatus,
  onViewReceipt,
  onOpenBill,
  onBack,
  onToast,
}: PaymentHistoryViewProps) {
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'daily' | 'list'>('daily');
  const [methodFilter, setMethodFilter] = useState<'All' | PaymentMethod>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'bounced'>(
    initialStatusFilter,
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const billById = useMemo(() => {
    const map = new Map<string, BillRecord>();
    for (const s of sales) map.set(s.id, s);
    return map;
  }, [sales]);

  const activeFilterCount =
    (methodFilter !== 'All' ? 1 : 0) +
    (statusFilter !== initialStatusFilter ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortPaymentsNewestFirst(customerPayments).filter((p) => {
      if (initialBillId && p.billId !== initialBillId) return false;
      if (methodFilter !== 'All' && p.method !== methodFilter) return false;
      if (statusFilter === 'confirmed' && !isConfirmedPayment(p)) return false;
      if (statusFilter === 'pending' && !(p.method === 'Cheque' && p.chequeStatus === 'pending')) {
        return false;
      }
      if (statusFilter === 'bounced' && !(p.method === 'Cheque' && p.chequeStatus === 'bounced')) {
        return false;
      }
      if (fromDate && p.date < fromDate) return false;
      if (toDate && p.date > toDate) return false;
      if (q) {
        const hay = `${p.customerName} ${p.billNo} ${p.referenceId} ${p.chequeNumber} ${p.chequeBank} ${p.remarks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [customerPayments, initialBillId, query, methodFilter, statusFilter, fromDate, toDate]);

  const totals = useMemo(() => {
    let confirmed = 0;
    let pending = 0;
    for (const p of filtered) {
      if (isConfirmedPayment(p)) confirmed += p.amount;
      else if (p.method === 'Cheque' && p.chequeStatus === 'pending') pending += p.amount;
    }
    return { confirmed: R(confirmed), pending: R(pending) };
  }, [filtered]);

  const dailyGroups = useMemo(() => groupPaymentsByDate(filtered), [filtered]);

  const exportCsv = () => {
    if (filtered.length === 0) return onToast('No payments to export.');
    const blob = buildCsvBlob([
      [
        'Date',
        'Customer',
        'Bill No',
        'Method',
        'Amount',
        'Status',
        'Reference ID',
        'Cheque No',
        'Cheque Bank',
        'Cheque Date',
        'Remarks',
      ],
      ...filtered.map((p) => [
        p.date,
        p.customerName,
        p.billNo,
        p.method,
        p.amount,
        p.method === 'Cheque' ? chequeStatusLabel(p.chequeStatus) : 'Confirmed',
        p.referenceId,
        p.chequeNumber,
        p.chequeBank,
        p.chequeDate,
        p.remarks,
      ]),
    ]);
    downloadBlob('customer-payments.csv', blob);
    onToast('Payment history exported');
  };

  return (
    <section className="pb-16 anim-rise">
      <div className="flex items-center gap-3 mb-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-10 h-10 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold truncate leading-tight">{title}</h2>
          {readOnly && (
            <div className="text-[11px] font-medium text-[var(--mut)]">View-only history</div>
          )}
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="px-3 py-1.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer flex items-center gap-1.5 shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          CSV
        </button>
      </div>

      {/* Summary strip */}
      {readOnly && initialStatusFilter === 'pending' ? (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="glass-card rounded-[18px] p-3">
            <div className="text-[11px] font-medium text-[var(--mut)]">Pending amount</div>
            <div className="text-lg font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
              {M(totals.pending)}
            </div>
          </div>
          <div className="glass-card rounded-[18px] p-3">
            <div className="text-[11px] font-medium text-[var(--mut)]">Pending entries</div>
            <div className="text-lg font-bold mt-0.5">{filtered.length}</div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="glass-card rounded-[18px] p-3">
            <div className="text-[11px] font-medium text-[var(--mut)]">Confirmed collected</div>
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
              {M(totals.confirmed)}
            </div>
            <div className="text-[10px] text-[var(--mut)]">{filtered.length} entries</div>
          </div>
          <div className="glass-card rounded-[18px] p-3">
            <div className="text-[11px] font-medium text-[var(--mut)]">Pending cheques</div>
            <div className="text-lg font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
              {M(totals.pending)}
            </div>
            <div className="text-[10px] text-[var(--mut)]">Excluded until cleared</div>
          </div>
        </div>
      )}

      {/* Compact Search & Collapsible Filters */}
      <div className="space-y-2 mb-3">
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer, bill no., UTR or cheque"
            aria-label="Search payments"
            className="field-input flex-1"
          />
          {!readOnly && (
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              aria-expanded={filtersOpen}
              className={`px-3 py-2.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 shrink-0 cursor-pointer transition ${
                filtersOpen || activeFilterCount > 0
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'glass-card text-[var(--ink)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
          )}
        </div>

        {!readOnly && filtersOpen && (
          <div className="glass-card rounded-[20px] p-3.5 space-y-2.5 anim-rise">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--mut)] mb-1.5">
                Method
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['All', ...PAYMENT_METHODS] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethodFilter(m)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      methodFilter === m
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'bg-[var(--bg)] text-[var(--mut)] border-[var(--line)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--mut)] mb-1.5">
                Status
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['confirmed', 'Confirmed'],
                    ['pending', 'Pending cheque'],
                    ['bounced', 'Bounced'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStatusFilter(k)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      statusFilter === k
                        ? 'bg-[var(--acc)] text-[var(--on)] border-[var(--acc)]'
                        : 'bg-[var(--bg)] text-[var(--mut)] border-[var(--line)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--mut)] mb-1">
                  From
                </span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="field-input text-xs py-2"
                />
              </label>
              <label>
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--mut)] mb-1">
                  To
                </span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="field-input text-xs py-2"
                />
              </label>
            </div>

            {(fromDate ||
              toDate ||
              query ||
              methodFilter !== 'All' ||
              statusFilter !== initialStatusFilter) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setMethodFilter('All');
                  setStatusFilter(initialStatusFilter);
                  setFromDate('');
                  setToDate('');
                }}
                className="text-xs font-semibold text-[var(--acc)] cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* View Toggle: Day-by-Day vs All Entries */}
      <div className="flex gap-1.5 mb-3">
        <button
          type="button"
          onClick={() => setViewMode('daily')}
          className={`flex-1 py-2 rounded-full text-xs font-semibold border cursor-pointer flex items-center justify-center gap-1.5 ${
            viewMode === 'daily'
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'glass-card text-[var(--mut)]'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          Day-by-day ({dailyGroups.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('list')}
          className={`flex-1 py-2 rounded-full text-xs font-semibold border cursor-pointer ${
            viewMode === 'list'
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'glass-card text-[var(--mut)]'
          }`}
        >
          All entries ({filtered.length})
        </button>
      </div>

      {/* Payment List */}
      {(() => {
        const renderPaymentCard = (p: CustomerPayment) => {
          const bill = billById.get(p.billId);
          const armed = confirmDeleteId === p.id;
          const isBusy = busyId === p.id;
          const confirmed = isConfirmedPayment(p);
          const showReceiptBtn = Boolean(bill && confirmed);
          const showManageBtns = !readOnly;
          return (
            <div key={p.id} className="glass-card rounded-[20px] p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">{p.customerName}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {bill && !readOnly ? (
                      <button
                        type="button"
                        onClick={() => onOpenBill(bill)}
                        className="text-[11px] font-semibold text-[var(--acc)] underline cursor-pointer"
                      >
                        {p.billNo || 'Bill'}
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-[var(--mut)]">
                        {p.billNo}
                      </span>
                    )}
                    <span className="text-[11px] text-[var(--mut)]">· {nice(p.date)}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${paymentMethodBadgeClass(
                        p.method,
                      )}`}
                    >
                      {p.method}
                    </span>
                    {p.method === 'Cheque' && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${chequeStatusBadgeClass(
                          p.chequeStatus,
                        )}`}
                      >
                        {chequeStatusLabel(p.chequeStatus)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="font-bold text-base shrink-0">{M(p.amount)}</div>
              </div>

              {(p.referenceId || p.chequeNumber || p.chequeBank || p.clearedDate || p.remarks) && (
                <div className="text-xs text-[var(--mut)] space-y-0.5 bg-[var(--bg)] rounded-xl px-2.5 py-2 border border-[var(--line)]">
                  {p.referenceId && <div>Ref ID: {p.referenceId}</div>}
                  {p.method === 'Cheque' && (
                    <div>
                      Cheque #{p.chequeNumber || '—'} · {p.chequeBank || '—'}
                      {p.chequeDate ? ` · Date: ${nice(p.chequeDate)}` : ''}
                      {p.clearedDate ? ` · Cleared: ${nice(p.clearedDate)}` : ''}
                    </div>
                  )}
                  {p.remarks && <div>{p.remarks}</div>}
                </div>
              )}

              {(showReceiptBtn || showManageBtns) && (
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {showReceiptBtn && bill && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onViewReceipt(p, bill)}
                      className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--sky)]/60 text-[var(--ink)] border border-[var(--line)] flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Receipt
                    </button>
                  )}
                  {showManageBtns && p.method === 'Cheque' && p.chequeStatus === 'pending' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(p.id);
                          try {
                            await onUpdateChequeStatus(p, 'cleared');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark cleared
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(p.id);
                          try {
                            await onUpdateChequeStatus(p, 'bounced');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Bounced
                      </button>
                    </>
                  )}
                  {showManageBtns && bill && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onEditPayment(p, bill)}
                      className="text-xs font-semibold px-2.5 py-1 rounded-full border border-[var(--line)] bg-[var(--card)] flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit
                    </button>
                  )}
                  {showManageBtns && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        if (!armed) {
                          setConfirmDeleteId(p.id);
                          return;
                        }
                        setBusyId(p.id);
                        try {
                          setConfirmDeleteId(null);
                          await onDeletePayment(p);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className={`text-xs font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                        armed
                          ? 'border-[var(--err)] bg-[var(--err)] text-white'
                          : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      {armed ? 'Confirm' : 'Delete'}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        };

        if (filtered.length === 0) {
          return (
            <p className="text-sm text-[var(--mut)] text-center py-8">
              No matching payment records found.
            </p>
          );
        }

        if (viewMode === 'daily') {
          return (
            <div className="space-y-3">
              {dailyGroups.map((group) => (
                <details
                  key={group.date}
                  open
                  className="glass-card rounded-[22px] p-3.5 space-y-2.5"
                >
                  <summary className="flex items-center justify-between gap-2 cursor-pointer list-none">
                    <div>
                      <div className="font-bold text-sm">{nice(group.date)}</div>
                      <div className="text-[11px] text-[var(--mut)]">
                        {group.count} payment{group.count === 1 ? '' : 's'}
                        {group.cumulativeConfirmed > 0
                          ? ` · Running total ${M(group.cumulativeConfirmed)}`
                          : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-sm text-emerald-700 dark:text-emerald-300">
                        {M(group.confirmedTotal)}
                      </div>
                      {group.pendingChequeTotal > 0 && (
                        <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                          +{M(group.pendingChequeTotal)} pending
                        </div>
                      )}
                    </div>
                  </summary>
                  <div className="space-y-2 pt-1 border-t border-[var(--line)]">
                    {group.entries.map(renderPaymentCard)}
                  </div>
                </details>
              ))}
            </div>
          );
        }

        return <div className="space-y-2.5">{filtered.map(renderPaymentCard)}</div>;
      })()}
    </section>
  );
}
