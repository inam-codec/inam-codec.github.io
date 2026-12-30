import { ArrowLeft, CheckCircle2, FileText, Pencil, Plus, Trash2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  BillRecord,
  BusinessProfile,
  ChequeStatus,
  Customer,
  CustomerPayment,
} from '../types/billing';
import {
  chequeStatusBadgeClass,
  chequeStatusLabel,
  computeBillPaymentSummary,
  computeCustomerCreditSummary,
  groupPaymentsByDate,
  isConfirmedPayment,
  paymentMethodBadgeClass,
  paymentStatusBadgeClass,
  paymentStatusLabel,
} from '../lib/creditHelpers';
import {
  buildCsvBlob,
  canvasToPdfBlob,
  computeDateRange,
  downloadBlob,
  M,
  N,
  nice,
  R,
} from '../lib/format';

interface PartyStatementViewProps {
  profile: BusinessProfile;
  customers: Customer[];
  sales: BillRecord[];
  customerPayments: CustomerPayment[];
  initialParty?: string;
  onOpenBill: (bill: BillRecord) => void;
  onRecordPayment: (bill: BillRecord) => void;
  onEditPayment: (payment: CustomerPayment, bill: BillRecord) => void;
  onDeletePayment: (payment: CustomerPayment) => Promise<void>;
  onUpdateChequeStatus: (payment: CustomerPayment, status: ChequeStatus) => Promise<void>;
  onViewReceipt: (payment: CustomerPayment, bill: BillRecord) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function PartyStatementView({
  profile,
  customers,
  sales,
  customerPayments,
  initialParty = '',
  onOpenBill,
  onRecordPayment,
  onEditPayment,
  onDeletePayment,
  onUpdateChequeStatus,
  onViewReceipt,
  onBack,
  onToast,
}: PartyStatementViewProps) {
  const [period, setPeriod] = useState('m');
  const [initFrom, initTo] = computeDateRange('m');
  const [from, setFrom] = useState(initFrom);
  const [to, setTo] = useState(initTo);
  const [party, setParty] = useState(initialParty);
  const [showSug, setShowSug] = useState(false);
  const [sectionTab, setSectionTab] = useState<'credit' | 'statement'>('credit');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const handlePeriod = (k: string) => {
    setPeriod(k);
    if (k !== 'c') {
      const [a, b] = computeDateRange(k);
      setFrom(a);
      setTo(b);
    }
  };

  const suggestions = useMemo(() => {
    if (!showSug) return [];
    const q = party.toLowerCase();
    return customers.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 5);
  }, [customers, party, showSug]);

  const matchedCustomer = useMemo(() => {
    const target = party.trim().toLowerCase();
    if (!target) return null;
    const fromDirectory = customers.find((x) => x.name.toLowerCase() === target);
    if (fromDirectory) return fromDirectory;
    const fromSales = sales.find((s) => s.cust.toLowerCase() === target);
    if (fromSales) {
      return {
        id: '',
        name: fromSales.cust,
        phone: fromSales.cph || '',
        gstin: '',
        addr: '',
        ship: '',
        email: '',
      };
    }
    return null;
  }, [customers, sales, party]);

  const billById = useMemo(() => {
    const map = new Map<string, BillRecord>();
    for (const s of sales) map.set(s.id, s);
    return map;
  }, [sales]);

  const credit = useMemo(() => {
    if (!matchedCustomer) return null;
    return computeCustomerCreditSummary(matchedCustomer, sales, customerPayments);
  }, [matchedCustomer, sales, customerPayments]);

  const dailyGroups = useMemo(
    () => (credit ? groupPaymentsByDate(credit.payments) : []),
    [credit],
  );

  const data = useMemo(() => {
    if (!matchedCustomer) return null;
    const list = sales
      .filter((s) => s.cust.toLowerCase() === matchedCustomer.name.toLowerCase())
      .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no));

    const prevInit = Math.max(0, N(list[0]?.prev));
    let bal = R(
      list
        .filter((s) => s.date < from)
        .reduce((a, s) => a + computeBillPaymentSummary(s, customerPayments).balance, prevInit),
    );
    let total = 0;
    const rows: Array<[string, string, number | '', number]> = [['Opening balance', from, '', bal]];
    for (const s of list.filter((x) => x.date >= from && x.date <= to)) {
      const sum = computeBillPaymentSummary(s, customerPayments);
      bal = R(bal + sum.balance);
      total += sum.total;
      rows.push([
        `Sale ${s.pre}${s.no} (${paymentStatusLabel(sum.status)})`,
        s.date,
        sum.total,
        bal,
      ]);
    }
    return { name: matchedCustomer.name, rows, total: R(total), bal };
  }, [matchedCustomer, sales, customerPayments, from, to]);

  const exportCsv = () => {
    if (!data) return onToast('Select a party first.');
    const blob = buildCsvBlob([
      ['Party', data.name],
      ['Type', 'Date', 'Amount', 'Balance'],
      ...data.rows,
    ]);
    downloadBlob('statement.csv', blob);
    onToast('Statement saved');
  };

  const exportPdf = () => {
    if (!data) return onToast('Select a party first.');
    const scale = 2;
    const W = 1000;
    const H = Math.max(1414, 260 + data.rows.length * 34);
    const c = document.createElement('canvas');
    c.width = W * scale;
    c.height = H * scale;
    const x = c.getContext('2d')!;
    x.scale(scale, scale);
    x.fillStyle = '#fff';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#111';
    const T = (t: string, a: number, y: number, right?: boolean) => {
      x.textAlign = right ? 'right' : 'left';
      x.fillText(t, a, y);
    };
    x.font = 'bold 28px system-ui, sans-serif';
    T(profile.name, 40, 60);
    x.font = '20px system-ui, sans-serif';
    T(`Party statement: ${data.name}`, 40, 100);
    T(`${nice(from)} to ${nice(to)}`, 40, 130);
    let y = 180;
    const allRows: Array<[string, string, number | string, number | string]> = [
      ['Type', '', 'Amount', 'Balance'],
      ...data.rows,
    ];
    for (const [type, date, amt, bal] of allRows) {
      T(type, 40, y);
      T(date ? nice(date) : '', 480, y);
      T(amt === '' ? '' : typeof amt === 'number' ? M(amt) : amt, 780, y, true);
      T(typeof bal === 'number' ? M(bal) : bal, 960, y, true);
      y += 34;
    }
    x.font = 'bold 22px system-ui, sans-serif';
    T(`Closing balance: ${M(data.bal)}`, 960, y + 20, true);
    downloadBlob('statement.pdf', canvasToPdfBlob(c));
    onToast('Statement saved');
  };

  return (
    <section className="pb-14 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold flex-1 truncate">Customer credit &amp; statement</h2>
      </div>

      {/* Party selector */}
      <div className="glass-card rounded-[22px] p-4 mb-3">
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Select customer</span>
          <input
            value={party}
            placeholder="Search or select customer"
            autoComplete="off"
            onFocus={() => setShowSug(true)}
            onChange={(e) => {
              setParty(e.target.value);
              setShowSug(true);
            }}
            className="field-input"
          />
        </label>
        {suggestions.length > 0 && (
          <div className="flex flex-col gap-1 mt-2">
            {suggestions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setParty(c.name);
                  setShowSug(false);
                }}
                className="text-left px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--card)] text-sm font-medium cursor-pointer"
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {!credit || !data ? (
        <p className="text-sm text-[var(--mut)] text-center py-6">
          Select a customer to view Credit &amp; Payment History and statement.
        </p>
      ) : (
        <>
          {/* View Toggle */}
          <div className="flex gap-2 mb-3">
            <button
              type="button"
              onClick={() => setSectionTab('credit')}
              className={`flex-1 py-2 rounded-full text-xs font-semibold border cursor-pointer ${
                sectionTab === 'credit'
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'glass-card text-[var(--mut)]'
              }`}
            >
              Credit &amp; Payment History
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('statement')}
              className={`flex-1 py-2 rounded-full text-xs font-semibold border cursor-pointer ${
                sectionTab === 'statement'
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'glass-card text-[var(--mut)]'
              }`}
            >
              Date Statement
            </button>
          </div>

          {sectionTab === 'credit' && (
            <div className="space-y-3">
              {/* Credit & Payment History KPIs */}
              <div className="glass-card rounded-[22px] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-base">Credit &amp; Payment History</h3>
                  {matchedCustomer?.phone && (
                    <span className="text-xs text-[var(--mut)]">{matchedCustomer.phone}</span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-2.5">
                    <div className="text-[10px] font-medium text-[var(--mut)]">Total purchases</div>
                    <div className="text-sm font-bold mt-0.5 break-words">
                      {M(credit.totalPurchases)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-2.5">
                    <div className="text-[10px] font-medium text-[var(--mut)]">Total paid</div>
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 break-words">
                      {M(credit.totalPaid)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-2.5">
                    <div className="text-[10px] font-medium text-[var(--mut)]">Outstanding</div>
                    <div className="text-sm font-bold text-rose-700 dark:text-rose-300 mt-0.5 break-words">
                      {M(credit.outstanding)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 py-2 px-1">
                    <div className="text-base font-bold text-rose-700 dark:text-rose-300">
                      {credit.unpaidCount}
                    </div>
                    <div className="text-[10px] font-semibold text-rose-700/80 dark:text-rose-300/80">
                      Unpaid bills
                    </div>
                  </div>
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 py-2 px-1">
                    <div className="text-base font-bold text-amber-700 dark:text-amber-300">
                      {credit.partialCount}
                    </div>
                    <div className="text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80">
                      Partially paid
                    </div>
                  </div>
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 py-2 px-1">
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-300">
                      {credit.paidCount}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                      Fully paid
                    </div>
                  </div>
                </div>

                {credit.openingBalance > 0 && (
                  <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                    Incl. manual opening / previous due: {M(credit.openingBalance)}
                  </div>
                )}

                {credit.pendingCheques > 0 && (
                  <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border border-indigo-500/25 rounded-xl px-3 py-2">
                    Pending cheques: {M(credit.pendingCheques)} (not counted as paid until cleared)
                  </div>
                )}
              </div>

              {/* Customer Bills List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--mut)] px-1">
                  Customer bills ({credit.bills.length})
                </h4>
                {credit.bills.map(({ bill, summary }) => (
                  <div
                    key={bill.id}
                    onClick={() => onOpenBill(bill)}
                    className="glass-card rounded-[20px] p-3.5 cursor-pointer space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-sm">
                            {bill.pre}
                            {bill.no}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${paymentStatusBadgeClass(
                              summary.status,
                            )}`}
                          >
                            {paymentStatusLabel(summary.status)}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--mut)] mt-0.5">{nice(bill.date)}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-sm">{M(summary.total)}</div>
                        <div className="text-[11px] text-[var(--mut)]">
                          Paid {M(summary.confirmedPaid)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--line)]">
                      <span className="text-xs font-semibold">
                        {summary.balance > 0 ? (
                          <span className="text-rose-700 dark:text-rose-300">
                            Balance: {M(summary.balance)}
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300">
                            Fully settled
                          </span>
                        )}
                        {summary.pendingCheque > 0 && (
                          <span className="text-indigo-700 dark:text-indigo-300 ml-1.5">
                            · Pending {M(summary.pendingCheque)}
                          </span>
                        )}
                      </span>
                      {summary.balance > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRecordPayment(bill);
                          }}
                          className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--acc)] text-[var(--on)] flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          Record payment
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {credit.bills.length === 0 && (
                  <p className="text-xs text-[var(--mut)] text-center py-4">
                    No bills found for this customer.
                  </p>
                )}
              </div>

              {/* Day-by-Day Chronological Payment History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--mut)] px-1">
                  Day-by-day payment history ({credit.payments.length})
                </h4>
                {dailyGroups.map((group) => (
                  <details
                    key={group.date}
                    open
                    className="glass-card rounded-[20px] p-3.5 space-y-2"
                  >
                    <summary className="flex items-center justify-between gap-2 cursor-pointer list-none">
                      <div>
                        <div className="text-xs font-bold">{nice(group.date)}</div>
                        <div className="text-[10px] text-[var(--mut)]">
                          {group.count} payment{group.count === 1 ? '' : 's'} · Total paid till day{' '}
                          {M(group.cumulativeConfirmed)}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                          {M(group.confirmedTotal)}
                        </div>
                        {group.pendingChequeTotal > 0 && (
                          <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                            +{M(group.pendingChequeTotal)} pending
                          </div>
                        )}
                      </div>
                    </summary>

                    <div className="space-y-2 pt-2 border-t border-[var(--line)]">
                      {group.entries.map((p) => {
                        const bill = billById.get(p.billId);
                        const armed = confirmDeleteId === p.id;
                        const isBusy = busyPaymentId === p.id;
                        const confirmed = isConfirmedPayment(p);
                        return (
                          <div
                            key={p.id}
                            className="rounded-xl bg-[var(--bg)] border border-[var(--line)] p-2.5 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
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
                                <div className="text-[11px] text-[var(--mut)] mt-0.5">
                                  Bill: {p.billNo}
                                  {p.referenceId ? ` · Ref: ${p.referenceId}` : ''}
                                  {p.method === 'Cheque' && p.chequeNumber
                                    ? ` · Chq #${p.chequeNumber} (${p.chequeBank})`
                                    : ''}
                                  {p.clearedDate ? ` · Cleared: ${nice(p.clearedDate)}` : ''}
                                </div>
                                {p.remarks && (
                                  <div className="text-[11px] text-[var(--mut)] mt-0.5">
                                    {p.remarks}
                                  </div>
                                )}
                              </div>
                              <div className="font-bold text-sm shrink-0">{M(p.amount)}</div>
                            </div>
                            <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                              {bill && confirmed && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onViewReceipt(p, bill)}
                                  className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--sky)]/60 text-[var(--ink)] border border-[var(--line)] flex items-center gap-1 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3" />
                                  Receipt
                                </button>
                              )}
                              {p.method === 'Cheque' && p.chequeStatus === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyPaymentId(p.id);
                                      try {
                                        await onUpdateChequeStatus(p, 'cleared');
                                      } finally {
                                        setBusyPaymentId(null);
                                      }
                                    }}
                                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    Clear
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyPaymentId(p.id);
                                      try {
                                        await onUpdateChequeStatus(p, 'bounced');
                                      } finally {
                                        setBusyPaymentId(null);
                                      }
                                    }}
                                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    Bounced
                                  </button>
                                </>
                              )}
                              {bill && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => onEditPayment(p, bill)}
                                  className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[var(--line)] bg-[var(--card)] flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Edit
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  if (!armed) {
                                    setConfirmDeleteId(p.id);
                                    return;
                                  }
                                  setBusyPaymentId(p.id);
                                  try {
                                    setConfirmDeleteId(null);
                                    await onDeletePayment(p);
                                  } finally {
                                    setBusyPaymentId(null);
                                  }
                                }}
                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                                  armed
                                    ? 'border-[var(--err)] bg-[var(--err)] text-white'
                                    : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                                }`}
                              >
                                <Trash2 className="w-3 h-3" />
                                {armed ? 'Confirm' : 'Delete'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                ))}
                {credit.payments.length === 0 && (
                  <p className="text-xs text-[var(--mut)] text-center py-4">
                    No individual payment records yet. Open any bill to record a payment.
                  </p>
                )}
              </div>
            </div>
          )}

          {sectionTab === 'statement' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={exportPdf}
                  className="flex-1 py-2.5 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="flex-1 py-2.5 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                >
                  Excel (CSV)
                </button>
              </div>

              <div className="glass-card rounded-[22px] p-4 space-y-3">
                <label className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Period</span>
                  <select
                    value={period}
                    onChange={(e) => handlePeriod(e.target.value)}
                    className="field-input"
                  >
                    <option value="m">This month</option>
                    <option value="l">Last month</option>
                    <option value="y">This financial year</option>
                    <option value="c">Custom</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="block text-xs font-semibold text-[var(--mut)] mb-1">From</span>
                    <input
                      type="date"
                      value={from}
                      onChange={(e) => {
                        setFrom(e.target.value);
                        setPeriod('c');
                      }}
                      className="field-input"
                    />
                  </label>
                  <label>
                    <span className="block text-xs font-semibold text-[var(--mut)] mb-1">To</span>
                    <input
                      type="date"
                      value={to}
                      onChange={(e) => {
                        setTo(e.target.value);
                        setPeriod('c');
                      }}
                      className="field-input"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="glass-card rounded-[22px] p-3.5">
                  <div className="text-xs text-[var(--mut)]">Total amount</div>
                  <div className="font-bold text-lg">{M(data.total)}</div>
                </div>
                <div className="glass-card rounded-[22px] p-3.5">
                  <div className="text-xs text-[var(--mut)]">Closing balance</div>
                  <div className="font-bold text-lg">{M(data.bal)}</div>
                </div>
              </div>
              {data.rows.map(([type, date, amt, bal], i) => (
                <div
                  key={i}
                  className="glass-card rounded-[22px] p-3.5 flex justify-between items-center gap-2"
                >
                  <div>
                    <div className="font-bold text-sm">{type}</div>
                    <div className="text-xs text-[var(--mut)]">{date ? nice(date) : ''}</div>
                  </div>
                  <div className="text-right">
                    {amt !== '' && <div className="font-bold text-sm">{M(amt)}</div>}
                    <div className="text-xs text-[var(--mut)]">Balance {M(bal)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
