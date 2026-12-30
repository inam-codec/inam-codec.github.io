import { AlertTriangle, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  PAYMENT_METHODS,
  type BillRecord,
  type ChequeStatus,
  type CustomerPayment,
  type PaymentMethod,
} from '../types/billing';
import {
  computeBillPaymentSummary,
  computePaymentAllocation,
  computePreviousBalanceForBill,
  getCustomerOpeningBalance,
  isConfirmedPayment,
  paymentStatusBadgeClass,
  paymentStatusLabel,
} from '../lib/creditHelpers';
import { M, N, R, safeId, todayIso } from '../lib/format';

interface PaymentModalProps {
  bill: BillRecord;
  customerId: string;
  allSales?: BillRecord[];
  allPayments: CustomerPayment[];
  editingPayment?: CustomerPayment | null;
  onSave: (payment: CustomerPayment, isExisting: boolean) => Promise<void>;
  onDelete?: (payment: CustomerPayment) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PaymentModal({
  bill,
  customerId,
  allSales = [],
  allPayments,
  editingPayment = null,
  onSave,
  onDelete,
  onClose,
  onToast,
}: PaymentModalProps) {
  const isEditing = Boolean(editingPayment);
  const summary = useMemo(
    () => computeBillPaymentSummary(bill, allPayments),
    [bill, allPayments],
  );

  const prevBal = useMemo(
    () => (allSales.length > 0 ? computePreviousBalanceForBill(bill, allSales, allPayments) : 0),
    [bill, allSales, allPayments],
  );
  const openingDue = useMemo(
    () => (allSales.length > 0 ? getCustomerOpeningBalance(bill.cust, allSales) : 0),
    [bill.cust, allSales],
  );
  const totalDue = R(summary.balance + prevBal);

  // If editing a previously confirmed payment, its old amount is freed up when checking overpayment.
  const prevConfirmedContribution =
    editingPayment && isConfirmedPayment(editingPayment) ? R(N(editingPayment.amount)) : 0;
  // New payments can pay previous due + this bill's due together.
  // Editing an existing single payment record stays scoped to its linked bill.
  const maxForConfirmed = isEditing
    ? R(summary.balance + prevConfirmedContribution)
    : totalDue;
  const defaultAmt = editingPayment
    ? editingPayment.amount.toFixed(2)
    : maxForConfirmed > 0
      ? maxForConfirmed.toFixed(2)
      : '';

  const [method, setMethod] = useState<PaymentMethod>(editingPayment?.method || 'Cash');
  const [amountStr, setAmountStr] = useState<string>(defaultAmt);
  const [date, setDate] = useState<string>(editingPayment?.date || todayIso());
  const [recordedDate, setRecordedDate] = useState<string>(
    editingPayment?.recordedDate || todayIso(),
  );
  const [referenceId, setReferenceId] = useState<string>(editingPayment?.referenceId || '');
  const [remarks, setRemarks] = useState<string>(editingPayment?.remarks || '');
  const [chequeNumber, setChequeNumber] = useState<string>(editingPayment?.chequeNumber || '');
  const [chequeBank, setChequeBank] = useState<string>(editingPayment?.chequeBank || '');
  const [chequeDate, setChequeDate] = useState<string>(editingPayment?.chequeDate || todayIso());
  const [chequeStatus, setChequeStatus] = useState<ChequeStatus>(
    editingPayment?.method === 'Cheque' ? editingPayment.chequeStatus || 'pending' : 'pending',
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);

  const amountNum = R(N(amountStr));
  const countsAsConfirmed = method !== 'Cheque' || chequeStatus === 'cleared';
  const maxAllowed =
    method === 'Cheque' && chequeStatus === 'pending'
      ? R(Math.max(summary.total, maxForConfirmed))
      : maxForConfirmed;

  const allocationPreview = useMemo(() => {
    if (isEditing || prevBal <= 0 || !countsAsConfirmed || amountNum <= 0) return null;
    if (amountNum <= summary.balance + 0.001 || amountNum > maxForConfirmed + 0.001) return null;
    return computePaymentAllocation(bill, amountNum, allSales, allPayments);
  }, [isEditing, prevBal, countsAsConfirmed, amountNum, summary.balance, maxForConfirmed, bill, allSales, allPayments]);

  const isDuplicateLikely = useMemo(() => {
    if (amountNum <= 0) return false;
    return allPayments.some((p) => {
      if (editingPayment && p.id === editingPayment.id) return false;
      if (p.billId !== bill.id) return false;
      if (R(N(p.amount)) !== amountNum || p.date !== date || p.method !== method) return false;
      if (method === 'Cheque' && chequeNumber.trim()) {
        return p.chequeNumber.trim().toLowerCase() === chequeNumber.trim().toLowerCase();
      }
      if ((method === 'UPI' || method === 'Bank Transfer') && referenceId.trim()) {
        return p.referenceId.trim().toLowerCase() === referenceId.trim().toLowerCase();
      }
      return true;
    });
  }, [allPayments, editingPayment, bill.id, amountNum, date, method, chequeNumber, referenceId]);

  const resetConfirms = () => {
    setError('');
    setConfirmUpdate(false);
    setConfirmDuplicate(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError('Enter a valid payment amount greater than ₹0.');
      return;
    }

    if (countsAsConfirmed && amountNum > maxForConfirmed + 0.001) {
      setError(
        `Amount cannot exceed ${!isEditing && prevBal > 0 ? 'total balance due' : 'remaining balance'} (${M(maxForConfirmed)}).`,
      );
      return;
    }

    if (method === 'Cheque' && chequeStatus === 'pending' && amountNum > maxForConfirmed + 0.001) {
      setError(
        `Cheque amount cannot exceed ${!isEditing && prevBal > 0 ? 'total balance due' : 'remaining balance'} (${M(maxForConfirmed)}).`,
      );
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Select a valid payment date.');
      return;
    }

    if (method === 'Cheque' && !chequeNumber.trim()) {
      setError('Enter the cheque number.');
      return;
    }

    if (method === 'Cheque' && !chequeBank.trim()) {
      setError('Enter the bank name for this cheque.');
      return;
    }

    if (method === 'Cheque' && chequeDate && !/^\d{4}-\d{2}-\d{2}$/.test(chequeDate)) {
      setError('Select a valid cheque date.');
      return;
    }

    if (isDuplicateLikely && !confirmDuplicate) {
      setConfirmDuplicate(true);
      return;
    }

    if (isEditing && !confirmUpdate) {
      setConfirmUpdate(true);
      return;
    }

    setBusy(true);
    try {
      const payload: CustomerPayment = {
        id: editingPayment?.id || safeId('pay'),
        billId: bill.id,
        billNo: `${bill.pre}${bill.no}`,
        customerId: editingPayment?.customerId || customerId,
        customerName: bill.cust,
        amount: amountNum,
        method,
        date,
        recordedDate: method === 'Cheque' ? recordedDate || todayIso() : date,
        referenceId: method === 'UPI' || method === 'Bank Transfer' || method === 'Other'
          ? referenceId.trim()
          : '',
        remarks: remarks.trim(),
        chequeNumber: method === 'Cheque' ? chequeNumber.trim() : '',
        chequeBank: method === 'Cheque' ? chequeBank.trim() : '',
        chequeDate: method === 'Cheque' ? chequeDate : '',
        chequeStatus: method === 'Cheque' ? chequeStatus || 'pending' : '',
        createdAt: editingPayment?.createdAt,
        updatedAt: editingPayment?.updatedAt,
      };
      await onSave(payload, isEditing);
      onClose();
    } catch {
      setError('Could not save payment. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!editingPayment || !onDelete || busy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await onDelete(editingPayment);
      onClose();
    } catch {
      setError('Could not delete payment. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const projectedConfirmed = R(
    summary.confirmedPaid - prevConfirmedContribution + (countsAsConfirmed && amountNum > 0 ? amountNum : 0),
  );
  const projectedBalance = isEditing
    ? R(Math.max(0, summary.total - projectedConfirmed))
    : R(Math.max(0, totalDue - (countsAsConfirmed && amountNum > 0 ? amountNum : 0)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[92vh] overflow-y-auto rounded-t-[26px] sm:rounded-[26px] bg-[var(--card)] border border-[var(--line)] shadow-2xl p-4 pb-6 anim-sheet"
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold truncate">
              {isEditing ? 'Edit payment' : 'Record payment'}
            </h3>
            <p className="text-xs text-[var(--mut)] truncate">
              {bill.cust} · {bill.pre}
              {bill.no}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="w-9 h-9 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--bg)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bill Summary Strip */}
        <div className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-3 mb-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[var(--mut)]">Invoice status</span>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${paymentStatusBadgeClass(
                summary.status,
              )}`}
            >
              {paymentStatusLabel(summary.status)}
            </span>
          </div>
          {!isEditing && prevBal > 0 ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[11px] text-[var(--mut)]">This bill due</div>
                  <div className="text-sm font-bold">{M(summary.balance)}</div>
                  <div className="text-[10px] text-[var(--mut)]">Bill {M(summary.total)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--mut)]">Previous due</div>
                  <div className="text-sm font-bold text-amber-700 dark:text-amber-300">
                    {M(prevBal)}
                  </div>
                  <div className="text-[10px] text-[var(--mut)]">
                    {openingDue > 0 ? `Incl. opening ${M(openingDue)}` : 'Earlier bills'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--mut)]">Total balance due</div>
                  <div className="text-sm font-bold text-rose-700 dark:text-rose-300">
                    {M(totalDue)}
                  </div>
                  <div className="text-[10px] text-[var(--mut)]">Bill + Prev</div>
                </div>
              </div>
              {summary.confirmedPaid > 0 && (
                <div className="text-[11px] text-[var(--mut)] text-center pt-1.5 border-t border-[var(--line)]">
                  Paid on this bill: <span className="font-semibold text-emerald-700 dark:text-emerald-300">{M(summary.confirmedPaid)}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[11px] text-[var(--mut)]">Total bill</div>
                <div className="text-sm font-bold">{M(summary.total)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--mut)]">Confirmed paid</div>
                <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  {M(summary.confirmedPaid)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--mut)]">Balance due</div>
                <div className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  {M(summary.balance)}
                </div>
              </div>
            </div>
          )}
          {summary.pendingCheque > 0 && (
            <div className="mt-2 pt-2 border-t border-[var(--line)] text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 text-center">
              Pending cheques (not yet cleared): {M(summary.pendingCheque)}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          {/* Payment Method */}
          <div>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1.5">
              Payment method
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMethod(m);
                    if (m === 'Cheque' && !chequeStatus) setChequeStatus('pending');
                    resetConfirms();
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${
                    method === m
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                      : 'bg-[var(--bg)] text-[var(--mut)] border-[var(--line)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Amount */}
          <label className="block">
            <span className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-[var(--mut)] mb-1">
              <span>{method === 'Cheque' ? 'Cheque amount ₹' : 'Payment amount ₹'}</span>
              <span className="flex items-center gap-2">
                {!isEditing && prevBal > 0 && summary.balance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountStr(summary.balance.toFixed(2));
                      resetConfirms();
                    }}
                    className="text-[var(--mut)] font-semibold underline cursor-pointer"
                  >
                    This bill ({M(summary.balance)})
                  </button>
                )}
                {maxForConfirmed > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountStr(maxForConfirmed.toFixed(2));
                      resetConfirms();
                    }}
                    className="text-[var(--acc)] font-semibold cursor-pointer"
                  >
                    Fill balance ({M(maxForConfirmed)})
                  </button>
                )}
              </span>
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                resetConfirms();
              }}
              placeholder="0.00"
              className="field-input text-lg font-bold"
              required
            />
          </label>

          {/* Payment Date */}
          <div className={method === 'Cheque' ? 'grid grid-cols-2 gap-2' : ''}>
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                {method === 'Cheque' ? 'Recording date' : 'Payment date'}
              </span>
              <input
                type="date"
                value={method === 'Cheque' ? recordedDate : date}
                onChange={(e) => {
                  if (method === 'Cheque') {
                    setRecordedDate(e.target.value);
                    setDate(e.target.value);
                  } else {
                    setDate(e.target.value);
                  }
                  resetConfirms();
                }}
                className="field-input"
                required
              />
            </label>
            {method === 'Cheque' && (
              <label className="block">
                <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                  Cheque date
                </span>
                <input
                  type="date"
                  value={chequeDate}
                  onChange={(e) => {
                    setChequeDate(e.target.value);
                    resetConfirms();
                  }}
                  className="field-input"
                  required
                />
              </label>
            )}
          </div>

          {/* Conditional UPI / Bank Transfer / Other reference */}
          {(method === 'UPI' || method === 'Bank Transfer' || method === 'Other') && (
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                {method === 'UPI'
                  ? 'UPI transaction / UTR ID'
                  : method === 'Bank Transfer'
                    ? 'Transaction / Reference ID'
                    : 'Reference / Details (optional)'}
              </span>
              <input
                value={referenceId}
                onChange={(e) => {
                  setReferenceId(e.target.value);
                  resetConfirms();
                }}
                placeholder={
                  method === 'UPI'
                    ? 'e.g. 432198765432'
                    : method === 'Bank Transfer'
                      ? 'e.g. NEFT/RTGS/IMPS ref no.'
                      : 'Optional reference'
                }
                maxLength={120}
                className="field-input"
              />
            </label>
          )}

          {/* Conditional Cheque fields */}
          {method === 'Cheque' && (
            <div className="space-y-2.5 rounded-2xl border border-indigo-500/25 bg-indigo-500/5 p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                    Cheque number *
                  </span>
                  <input
                    value={chequeNumber}
                    onChange={(e) => {
                      setChequeNumber(e.target.value);
                      resetConfirms();
                    }}
                    placeholder="e.g. 004128"
                    maxLength={60}
                    className="field-input"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                    Bank name *
                  </span>
                  <input
                    value={chequeBank}
                    onChange={(e) => {
                      setChequeBank(e.target.value);
                      resetConfirms();
                    }}
                    placeholder="e.g. HDFC Bank"
                    maxLength={120}
                    className="field-input"
                  />
                </label>
              </div>
              <div>
                <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                  Cheque status
                </span>
                <div className="flex gap-1.5">
                  {(
                    [
                      ['pending', 'Pending'],
                      ['cleared', 'Cleared'],
                      ['bounced', 'Bounced'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setChequeStatus(val);
                        resetConfirms();
                      }}
                      className={`flex-1 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        chequeStatus === val
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-[var(--card)] text-[var(--mut)] border-[var(--line)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-[var(--mut)] mt-1.5">
                  {chequeStatus === 'cleared'
                    ? 'Cleared cheques count toward confirmed received payments.'
                    : chequeStatus === 'bounced'
                      ? 'Bounced cheques are kept for history and do not reduce the balance.'
                      : 'Pending cheques are tracked separately and do not reduce balance until cleared.'}
                </p>
              </div>
            </div>
          )}

          {/* Remarks */}
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              {method === 'Cheque' ? 'Cheque remarks / details' : 'Remarks (optional)'}
            </span>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                resetConfirms();
              }}
              maxLength={500}
              placeholder="Add note about this payment"
              className="field-input"
            />
          </label>

          {/* Live Projected Balance */}
          {amountNum > 0 && amountNum <= maxAllowed + 0.001 && (
            <div className="px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[var(--mut)]">
                  {countsAsConfirmed
                    ? !isEditing && prevBal > 0
                      ? 'Total balance due after payment'
                      : 'Balance after this payment'
                    : 'Balance remains until cleared'}
                </span>
                <span className="font-bold">{M(projectedBalance)}</span>
              </div>
              {allocationPreview && (
                <div className="text-[10px] font-medium text-[var(--mut)]">
                  Clears:{' '}
                  {[
                    allocationPreview.openingCleared > 0
                      ? `${M(allocationPreview.openingCleared)} opening due`
                      : '',
                    allocationPreview.priorCleared > 0
                      ? `${M(allocationPreview.priorCleared)} earlier bill(s)`
                      : '',
                    allocationPreview.currentApplied > 0
                      ? `${M(allocationPreview.currentApplied)} this bill`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="text-xs font-semibold text-[var(--err)] bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          {confirmDuplicate && (
            <div className="flex items-start gap-2 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded-xl px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                A similar payment ({M(amountNum)} via {method} on {date}) already exists for this
                bill. Tap again only if this is a separate payment.
              </span>
            </div>
          )}

          {confirmUpdate && !confirmDuplicate && (
            <div className="text-xs font-semibold text-[var(--acc)] bg-[var(--sky)]/50 border border-[var(--line)] rounded-xl px-3 py-2">
              Confirm updating this payment record? Balances and dashboard totals will recalculate.
            </div>
          )}

          <div className="flex gap-2 pt-1">
            {isEditing && onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete()}
                className="px-4 py-3 rounded-full text-xs font-bold border border-[var(--err)] text-[var(--err)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
              >
                {confirmDelete ? 'Tap to delete' : 'Delete'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              onClick={() => {
                if (!busy && maxForConfirmed <= 0 && !isEditing && countsAsConfirmed) {
                  onToast('No balance due on this account.');
                }
              }}
              className="flex-1 py-3 rounded-full text-sm font-bold bg-[var(--acc)] text-[var(--on)] cursor-pointer disabled:opacity-60"
            >
              {busy
                ? 'Saving…'
                : confirmDuplicate
                  ? 'Save anyway'
                  : confirmUpdate
                    ? 'Confirm update'
                    : isEditing
                      ? 'Save changes'
                      : 'Record payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
