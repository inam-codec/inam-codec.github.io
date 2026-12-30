import { CheckCircle2, FileText, Pencil, Plus, Trash2, X, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  INVOICE_THEME_COLORS,
  type BankDetails,
  type BillRecord,
  type BusinessProfile,
  type ChequeStatus,
  type Customer,
  type CustomerPayment,
} from '../types/billing';
import {
  chequeStatusBadgeClass,
  chequeStatusLabel,
  computeBillPaymentSummary,
  computePreviousBalanceForBill,
  groupPaymentsByDate,
  isConfirmedPayment,
  paymentMethodBadgeClass,
  paymentStatusBadgeClass,
  paymentStatusLabel,
} from '../lib/creditHelpers';
import { canvasToPdfBlob, downloadBlob, M, nice, R, shareOrDownload } from '../lib/format';
import { renderSaleInvoiceCanvas } from '../lib/pdfRenderer';
import type { SheetAction } from './SheetModal';

interface InvoicePreviewViewProps {
  sale: BillRecord;
  sales: BillRecord[];
  profile: BusinessProfile;
  customers: Customer[];
  customerPayments: CustomerPayment[];
  bank: BankDetails;
  onSaveBank: (b: BankDetails) => Promise<void>;
  onEdit: () => void;
  onRecordPayment: () => void;
  onEditPayment: (payment: CustomerPayment) => void;
  onDeletePayment: (payment: CustomerPayment) => Promise<void>;
  onUpdateChequeStatus: (payment: CustomerPayment, status: ChequeStatus) => Promise<void>;
  onViewReceipt: (payment: CustomerPayment) => void;
  onClose: () => void;
  onOpenSheet: (title: string, actions: SheetAction[]) => void;
  onCloseSheet: () => void;
  onToast: (msg: string) => void;
}

export function InvoicePreviewView({
  sale,
  sales,
  profile,
  customers,
  customerPayments,
  bank,
  onSaveBank,
  onEdit,
  onRecordPayment,
  onEditPayment,
  onDeletePayment,
  onUpdateChequeStatus,
  onViewReceipt,
  onClose,
  onOpenSheet,
  onCloseSheet,
  onToast,
}: InvoicePreviewViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState(INVOICE_THEME_COLORS[0]);
  const [bankDraft, setBankDraft] = useState<BankDetails>({ ...bank });
  const [savingBank, setSavingBank] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const paymentSummary = useMemo(
    () => computeBillPaymentSummary(sale, customerPayments),
    [sale, customerPayments],
  );
  const livePrev = useMemo(
    () => computePreviousBalanceForBill(sale, sales, customerPayments),
    [sale, sales, customerPayments],
  );
  const dailyGroups = useMemo(
    () => groupPaymentsByDate(paymentSummary.payments),
    [paymentSummary.payments],
  );

  useEffect(() => {
    setBankDraft({ ...bank });
  }, [bank]);

  useEffect(() => {
    if (!canvasRef.current) return;
    void renderSaleInvoiceCanvas(
      canvasRef.current,
      sale,
      profile,
      customers,
      bank,
      color,
      sales,
      customerPayments,
    );
  }, [sale, sales, profile, customers, customerPayments, bank, color]);

  const sendFile = async (type: 'png' | 'pdf') => {
    const cv = canvasRef.current;
    if (!cv) return;
    const baseName = `Invoice-${sale.no}`;
    if (type === 'pdf') {
      const blob = canvasToPdfBlob(cv);
      await shareOrDownload(blob, `${baseName}.pdf`, onToast);
      return;
    }
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    await shareOrDownload(blob, `${baseName}.png`, onToast);
  };

  const downloadFile = (type: 'png' | 'pdf') => {
    const cv = canvasRef.current;
    if (!cv) return;
    const baseName = `Invoice-${sale.no}`;
    if (type === 'pdf') {
      const filename = `${baseName}.pdf`;
      downloadBlob(filename, canvasToPdfBlob(cv));
      onToast(`Downloaded ${filename}`);
      return;
    }
    const filename = `${baseName}.png`;
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    downloadBlob(filename, blob);
    onToast(`Downloaded ${filename}`);
  };

  const openDownloadSheet = () => {
    onOpenSheet('Download invoice', [
      {
        label: 'Download as PDF',
        onClick: () => {
          onCloseSheet();
          downloadFile('pdf');
        },
      },
      {
        label: 'Download as image',
        onClick: () => {
          onCloseSheet();
          downloadFile('png');
        },
      },
    ]);
  };

  const openShareSheet = () => {
    onOpenSheet('Share invoice', [
      {
        label: 'Share as image',
        onClick: () => {
          onCloseSheet();
          return sendFile('png');
        },
      },
      {
        label: 'Share as PDF',
        onClick: () => {
          onCloseSheet();
          return sendFile('pdf');
        },
      },
    ]);
  };

  const handleSaveBank = async () => {
    setSavingBank(true);
    try {
      await onSaveBank({
        bn: bankDraft.bn.trim(),
        ac: bankDraft.ac.trim(),
        ifsc: bankDraft.ifsc.trim().toUpperCase(),
        hold: bankDraft.hold.trim(),
      });
      onToast('Bank details saved');
    } finally {
      setSavingBank(false);
    }
  };

  return (
    <section className="pb-24 anim-rise">
      <div className="no-print flex items-center gap-3 mb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold flex-1">Preview</h2>
      </div>

      {/* Theme color swatches */}
      <div className="no-print flex gap-2 mb-3">
        {INVOICE_THEME_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Theme ${c}`}
            onClick={() => setColor(c)}
            className={`flex-1 h-9 rounded-full cursor-pointer transition ${
              color === c ? 'ring-2 ring-offset-2 ring-[var(--ink)]' : ''
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      <canvas
        ref={canvasRef}
        className="print-canvas w-full rounded-xl border border-[var(--line)] bg-white"
      />

      {/* Payment History & Credit Controls */}
      <div className="no-print glass-card rounded-[22px] p-4 mt-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm">Payment history</h3>
            <p className="text-[11px] text-[var(--mut)]">
              Original bill: {M(paymentSummary.total)}
            </p>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${paymentStatusBadgeClass(
              paymentSummary.status,
            )}`}
          >
            {paymentStatusLabel(paymentSummary.status)}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-2.5 text-center">
          <div>
            <div className="text-[10px] font-medium text-[var(--mut)]">Total bill</div>
            <div className="text-xs font-bold">{M(paymentSummary.total)}</div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-[var(--mut)]">Total paid</div>
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {M(paymentSummary.confirmedPaid)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-[var(--mut)]">Balance due</div>
            <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
              {M(paymentSummary.balance)}
            </div>
          </div>
        </div>

        {livePrev > 0 && (
          <div className="flex items-center justify-between gap-2 text-xs rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2">
            <span className="font-medium text-rose-700 dark:text-rose-300">
              Previous balance: {M(livePrev)}
            </span>
            <span className="font-bold text-rose-700 dark:text-rose-300">
              Total pending (incl. prev): {M(R(paymentSummary.balance + livePrev))}
            </span>
          </div>
        )}

        {paymentSummary.pendingCheque > 0 && (
          <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border border-indigo-500/25 rounded-xl px-3 py-2">
            Pending cheque(s): {M(paymentSummary.pendingCheque)} (not counted as collected until cleared)
          </div>
        )}

        {R(paymentSummary.balance + livePrev) > 0 && (
          <button
            type="button"
            onClick={onRecordPayment}
            className="w-full py-2.5 rounded-full text-sm font-bold bg-[var(--acc)] text-[var(--on)] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record payment
          </button>
        )}

        {paymentSummary.payments.length > 0 ? (
          <div className="space-y-2.5">
            {dailyGroups.map((group) => (
              <div
                key={group.date}
                className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--line)]">
                  <div>
                    <div className="text-xs font-bold">{nice(group.date)}</div>
                    <div className="text-[10px] text-[var(--mut)]">
                      Running paid: {M(group.cumulativeConfirmed)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      Day paid: {M(group.confirmedTotal)}
                    </div>
                    {group.pendingChequeTotal > 0 && (
                      <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                        Pending: {M(group.pendingChequeTotal)}
                      </div>
                    )}
                  </div>
                </div>

                {group.entries.map((p) => {
                  const armed = confirmDeleteId === p.id;
                  const isBusy = busyPaymentId === p.id;
                  const confirmed = isConfirmedPayment(p);
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[var(--card)] border border-[var(--line)] p-2.5 space-y-1.5"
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
                          {p.referenceId && (
                            <div className="text-[11px] text-[var(--mut)] mt-0.5">
                              Ref: {p.referenceId}
                            </div>
                          )}
                          {p.method === 'Cheque' && (
                            <div className="text-[11px] text-[var(--mut)] mt-0.5">
                              Chq #{p.chequeNumber || '—'} · {p.chequeBank || '—'}
                              {p.chequeDate ? ` · ${nice(p.chequeDate)}` : ''}
                              {p.clearedDate ? ` · Cleared: ${nice(p.clearedDate)}` : ''}
                            </div>
                          )}
                          {p.remarks && (
                            <div className="text-[11px] text-[var(--mut)] mt-0.5">{p.remarks}</div>
                          )}
                        </div>
                        <div className="text-sm font-bold shrink-0">{M(p.amount)}</div>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                        {confirmed && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onViewReceipt(p)}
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
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onEditPayment(p)}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-[var(--line)] bg-[var(--card)] flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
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
            ))}
          </div>
        ) : paymentSummary.isLegacyPaid ? (
          <p className="text-xs text-[var(--mut)]">
            Recorded amount paid: {M(paymentSummary.confirmedPaid)} ({sale.pay || 'Cash'}). Adding a new payment will preserve this payment in history.
          </p>
        ) : (
          <p className="text-xs text-[var(--mut)]">No payments recorded for this invoice yet.</p>
        )}
      </div>

      <details className="no-print glass-card rounded-[22px] p-4 mt-3">
        <summary className="font-bold text-sm cursor-pointer">Settings: bank details</summary>
        <div className="space-y-2.5 mt-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Bank name</span>
            <input
              value={bankDraft.bn}
              onChange={(e) => setBankDraft((d) => ({ ...d, bn: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Account number
            </span>
            <input
              value={bankDraft.ac}
              onChange={(e) => setBankDraft((d) => ({ ...d, ac: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">IFSC code</span>
            <input
              value={bankDraft.ifsc}
              onChange={(e) => setBankDraft((d) => ({ ...d, ifsc: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Account holder
            </span>
            <input
              value={bankDraft.hold}
              onChange={(e) => setBankDraft((d) => ({ ...d, hold: e.target.value }))}
              className="field-input"
            />
          </label>
          <button
            type="button"
            disabled={savingBank}
            onClick={() => void handleSaveBank()}
            className="w-full py-2.5 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
          >
            {savingBank ? 'Saving…' : 'Save bank details'}
          </button>
        </div>
      </details>

      <div className="no-print fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto flex gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={openDownloadSheet}
            className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Download
          </button>
          <button
            type="button"
            onClick={openShareSheet}
            className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
          >
            Share
          </button>
        </div>
      </div>
    </section>
  );
}
