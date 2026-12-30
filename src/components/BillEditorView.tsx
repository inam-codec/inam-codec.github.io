import { ArrowLeft, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BASE_PAYMENT_TYPES,
  GSTIN_PATTERN,
  PAYMENT_METHODS,
  SUPPLY_STATES,
  TAX,
  type BillRecord,
  type ChequeStatus,
  type Customer,
  type CustomerPayment,
  type InitialPaymentDraft,
  type LineItem,
  type PaymentMethod,
  type ProductItem,
  type Supplier,
} from '../types/billing';
import {
  computeBillPaymentSummary,
  computePreviousBalanceForBill,
  getCustomerEarliestBill,
  normalizePaymentMethod,
  paymentStatusBadgeClass,
  paymentStatusLabel,
} from '../lib/creditHelpers';
import { compressImage, M, N, qtyText, R, todayIso } from '../lib/format';
import { GstinBadge } from './GstinBadge';
import { LineItemModal } from './LineItemModal';

interface BillEditorViewProps {
  mode: 'sale' | 'purchase';
  initial: BillRecord;
  customers: Customer[];
  suppliers: Supplier[];
  products: ProductItem[];
  sales: BillRecord[];
  purchases: BillRecord[];
  customerPayments?: CustomerPayment[];
  customPayments: string[];
  onSaveBill: (
    bill: BillRecord,
    addMore: boolean,
    initialPayment?: InitialPaymentDraft | null,
    manualOpeningDue?: string | null,
  ) => Promise<void>;
  onManagePayments?: (bill: BillRecord) => void;
  onAddPaymentType: (name: string) => Promise<void>;
  onQuickSaveProduct: (item: Partial<ProductItem> & { name: string }) => Promise<void>;
  onOpenPartyEditor: (existing: Customer | null, presetName: string, presetPhone: string) => void;
  onOpenSupplierEditor: (presetName: string, presetPhone: string) => void;
  onScanBill?: () => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function BillEditorView(props: BillEditorViewProps) {
  const {
    mode,
    initial,
    customers,
    suppliers,
    products,
    sales,
    purchases,
    customerPayments = [],
    customPayments,
    onSaveBill,
    onManagePayments,
    onAddPaymentType,
    onQuickSaveProduct,
    onOpenPartyEditor,
    onOpenSupplierEditor,
    onScanBill,
    onBack,
    onToast,
  } = props;

  const isPurchase = mode === 'purchase';
  const [bill, setBill] = useState<BillRecord>(() => structuredClone(initial));
  const [editingItemIdx, setEditingItemIdx] = useState<number | null>(null);
  const [showCustSug, setShowCustSug] = useState(false);
  const [newPayType, setNewPayType] = useState('');
  const [busy, setBusy] = useState(false);

  // Payment history lock for existing sales that already have independent payment transactions
  const existingPaymentSummary = useMemo(
    () => (!isPurchase ? computeBillPaymentSummary(initial, customerPayments) : null),
    [isPurchase, initial, customerPayments],
  );
  const hasTrackedPayments = Boolean(!isPurchase && existingPaymentSummary?.hasRecords);

  const [payMethod, setPayMethod] = useState<PaymentMethod>(() =>
    normalizePaymentMethod(initial.pay),
  );
  const [payDate, setPayDate] = useState<string>(initial.date || todayIso());
  const [payRef, setPayRef] = useState<string>('');
  const [payRemarks, setPayRemarks] = useState<string>('');
  const [chqNo, setChqNo] = useState<string>('');
  const [chqBank, setChqBank] = useState<string>('');
  const [chqDate, setChqDate] = useState<string>(initial.date || todayIso());
  const [chqStatus, setChqStatus] = useState<ChequeStatus>('pending');

  const itemsSum = useMemo(() => {
    const qty = bill.items.reduce((a, x) => a + N(x.q), 0);
    const disc = bill.items.reduce((a, x) => a + N(x.da), 0);
    const tax = bill.items.reduce((a, x) => a + N(x.ta), 0);
    const total = R(bill.items.reduce((a, x) => a + N(x.total), 0));
    return { qty, disc, tax, total };
  }, [bill.items]);

  const effectiveTotal = bill.items.length > 0 ? itemsSum.total : N(bill.tot);
  const enteredReceived = bill.cash ? effectiveTotal : bill.rc ? Math.max(0, N(bill.rv)) : 0;
  const countsImmediately = isPurchase || payMethod !== 'Cheque' || chqStatus === 'cleared';
  const confirmedReceived = hasTrackedPayments
    ? existingPaymentSummary?.confirmedPaid ?? 0
    : countsImmediately
      ? enteredReceived
      : 0;
  const hasPriorBills = useMemo(() => {
    if (isPurchase) return false;
    const nameLower = bill.cust.trim().toLowerCase();
    if (!nameLower) return false;
    const custBills = [...sales]
      .filter((s) => s.cust.trim().toLowerCase() === nameLower)
      .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no) || a.id.localeCompare(b.id));
    const targetIdx = custBills.findIndex((s) => s.id === bill.id);
    return targetIdx >= 0 ? targetIdx > 0 : custBills.length > 0;
  }, [isPurchase, bill.cust, bill.id, sales]);

  const earliestCustomerBill = useMemo(
    () => (isPurchase ? null : getCustomerEarliestBill(bill.cust, sales)),
    [isPurchase, bill.cust, sales],
  );
  const [manualOpeningInput, setManualOpeningInput] = useState<string>(
    () => (!isPurchase && earliestCustomerBill ? earliestCustomerBill.prev || '' : ''),
  );
  useEffect(() => {
    if (isPurchase) return;
    setManualOpeningInput(earliestCustomerBill?.prev || '');
  }, [isPurchase, earliestCustomerBill?.id, earliestCustomerBill?.prev]);

  const openingOverride = hasPriorBills
    ? manualOpeningInput.trim() === ''
      ? 0
      : Math.max(0, N(manualOpeningInput))
    : undefined;

  const livePrevAmount = useMemo(
    () =>
      isPurchase
        ? 0
        : computePreviousBalanceForBill(bill, sales, customerPayments, openingOverride),
    [isPurchase, bill, sales, customerPayments, openingOverride],
  );

  const billOnlyBalance = R(Math.max(0, effectiveTotal - confirmedReceived));
  const balanceDue = R(effectiveTotal + (isPurchase ? 0 : livePrevAmount) - confirmedReceived);
  const liveStatus =
    effectiveTotal <= 0 || billOnlyBalance <= 0
      ? 'paid'
      : confirmedReceived > 0
        ? 'partial'
        : 'unpaid';

  const paymentOptions = useMemo(
    () => [...new Set([...BASE_PAYMENT_TYPES, ...customPayments])],
    [customPayments],
  );

  const partySuggestions = useMemo(() => {
    if (!showCustSug) return [];
    const q = bill.cust.toLowerCase();
    const list = isPurchase ? suppliers : customers;
    return list.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 5);
  }, [bill.cust, customers, suppliers, isPurchase, showCustSug]);

  const matchedCustomer = useMemo(
    () =>
      !isPurchase
        ? customers.find((c) => c.name.toLowerCase() === bill.cust.trim().toLowerCase()) || null
        : null,
    [customers, bill.cust, isPurchase],
  );

  const customerPrevBalance = (name: string): string => {
    const bal = computePreviousBalanceForBill(
      { ...bill, cust: name },
      sales,
      customerPayments,
    );
    return bal ? String(bal) : '';
  };

  const handleSaveItem = (line: LineItem, addMore: boolean) => {
    setBill((prev) => {
      const nextItems = [...prev.items];
      if (editingItemIdx !== null && editingItemIdx >= 0) nextItems[editingItemIdx] = line;
      else nextItems.push(line);
      return { ...prev, items: nextItems };
    });
    void onQuickSaveProduct({
      name: line.name,
      hsn: line.hsn,
      u: line.u,
      r: isPurchase ? '' : line.r,
      wt: line.wt,
      tx: line.tx,
      mu: line.mu,
      iu: line.iu,
      per: line.per,
    });
    if (addMore) {
      setEditingItemIdx(-1);
      onToast('Item added');
    } else {
      setEditingItemIdx(null);
    }
  };

  const handlePic = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = await compressImage(file, 600, 0.6, 100000);
      setBill((b) => ({ ...b, pic: data }));
    } catch {
      onToast('Could not attach image.');
    }
  };

  const handleDoc = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 102400) {
      onToast('Document is over 100 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setBill((b) => ({ ...b, file: { name: file.name, data: String(reader.result || '') } }));
    };
    reader.readAsDataURL(file);
  };

  const handleAddPayment = async () => {
    const v = newPayType.trim();
    if (!v) return;
    await onAddPaymentType(v);
    setBill((b) => ({ ...b, pay: v }));
    setNewPayType('');
  };

  const handleSubmit = async (addMore: boolean) => {
    if (busy) return;
    const cleanedCust = bill.cust.trim();
    const cleanedNo = bill.no.trim();
    const cleanedGstin = (bill.gstin || '').trim().toUpperCase();
    const totNum = effectiveTotal;
    const rawRc = bill.cash ? true : bill.rc;
    const rawRv = bill.cash ? totNum : rawRc ? Math.max(0, N(bill.rv)) : 0;

    if (!isPurchase && !hasTrackedPayments && rawRc && rawRv > totNum + 0.001) {
      onToast(`Payment amount cannot exceed total bill (${M(totNum)}).`);
      return;
    }

    if (!isPurchase && !hasTrackedPayments && rawRc && rawRv > 0 && payMethod === 'Cheque') {
      if (!chqNo.trim() || !chqBank.trim()) {
        onToast('Enter cheque number and bank name for cheque payments.');
        return;
      }
    }

    const isPendingCheque = !isPurchase && !hasTrackedPayments && payMethod === 'Cheque' && chqStatus !== 'cleared';
    const rcFinal = hasTrackedPayments
      ? (existingPaymentSummary?.confirmedPaid ?? 0) > 0
      : isPendingCheque
        ? false
        : rawRc && rawRv > 0;
    const rvFinal = hasTrackedPayments
      ? (existingPaymentSummary?.confirmedPaid ?? 0) > 0
        ? (existingPaymentSummary?.confirmedPaid ?? 0).toFixed(2)
        : ''
      : rcFinal
        ? R(rawRv).toFixed(2)
        : '';
    const dueFinal = hasTrackedPayments
      ? R(Math.max(0, totNum - (existingPaymentSummary?.confirmedPaid ?? 0)))
      : R(Math.max(0, totNum - (rcFinal ? R(rawRv) : 0)));

    if (isPurchase) {
      if (cleanedGstin && !GSTIN_PATTERN.test(cleanedGstin)) {
        onToast('Check the party GSTIN, or leave it blank.');
        return;
      }
      if (!cleanedCust || !bill.date || totNum <= 0) {
        onToast('Enter party name, date and amount.');
        return;
      }
      if (
        cleanedNo &&
        purchases.some((p) => p.id !== bill.id && p.no === cleanedNo && p.cust === cleanedCust)
      ) {
        onToast('This bill number is already saved for this party.');
        return;
      }
    } else {
      if (!cleanedCust || !bill.date || !cleanedNo || totNum <= 0) {
        onToast('Enter invoice number, date, customer and amount.');
        return;
      }
      if (sales.some((s) => s.id !== bill.id && s.pre + s.no === bill.pre.trim() + cleanedNo)) {
        onToast('That invoice number is already used.');
        return;
      }
    }

    const initialPayment: InitialPaymentDraft | null =
      !isPurchase && !hasTrackedPayments && rawRc && rawRv > 0
        ? {
            amount: R(rawRv),
            method: payMethod,
            date: /^\d{4}-\d{2}-\d{2}$/.test(payDate) ? payDate : bill.date,
            referenceId: payRef.trim(),
            remarks: payRemarks.trim(),
            chequeNumber: payMethod === 'Cheque' ? chqNo.trim() : '',
            chequeBank: payMethod === 'Cheque' ? chqBank.trim() : '',
            chequeDate: payMethod === 'Cheque' ? chqDate || bill.date : '',
            chequeStatus: payMethod === 'Cheque' ? chqStatus || 'pending' : '',
          }
        : null;

    setBusy(true);
    try {
      await onSaveBill(
        {
          ...bill,
          pre: isPurchase ? '' : bill.pre.trim(),
          no: cleanedNo,
          cust: cleanedCust,
          cph: bill.cph.trim(),
          gstin: isPurchase ? cleanedGstin : undefined,
          eway: bill.eway.trim(),
          ship: isPurchase ? '' : bill.ship.trim(),
          prev: isPurchase
            ? ''
            : hasPriorBills
              ? livePrevAmount
                ? livePrevAmount.toFixed(2)
                : ''
              : bill.prev.trim(),
          tot: totNum.toFixed(2),
          total: totNum,
          rc: rcFinal,
          rv: rvFinal,
          due: dueFinal,
          pay: !isPurchase && !hasTrackedPayments && rawRc ? payMethod : bill.pay,
          note: bill.note.trim(),
          tt: bill.tt.trim(),
          terms: bill.terms.trim(),
          cash: bill.cash && !isPendingCheque && dueFinal <= 0,
        },
        addMore,
        initialPayment,
        !isPurchase && hasPriorBills ? manualOpeningInput.trim() : null,
      );
    } finally {
      setBusy(false);
    }
  };

  if (editingItemIdx !== null) {
    return (
      <LineItemModal
        key={editingItemIdx}
        initial={editingItemIdx >= 0 ? bill.items[editingItemIdx] : null}
        products={products}
        sales={sales}
        purchases={purchases}
        isPurchase={isPurchase}
        onSave={handleSaveItem}
        onQuickSaveProduct={onQuickSaveProduct}
        onBack={() => setEditingItemIdx(null)}
        onToast={onToast}
      />
    );
  }

  return (
    <section className="pb-24 anim-rise">
      {/* Top Bar */}
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold flex-1 truncate">{isPurchase ? 'Purchase' : 'Sale'}</h2>
        {onScanBill && (
          <button
            type="button"
            onClick={onScanBill}
            aria-label="Scan bill with AI"
            className="px-3 py-2 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer flex items-center gap-1 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--acc)]" />
            Scan
          </button>
        )}
        {!hasTrackedPayments && (
          <div className="flex gap-1 bg-[var(--card)] p-1 rounded-full border border-[var(--line)] shrink-0">
            <button
              type="button"
              onClick={() => setBill((b) => ({ ...b, cash: false, rc: false, rv: '' }))}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                !bill.cash ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--mut)]'
              }`}
            >
              Credit
            </button>
            <button
              type="button"
              onClick={() => setBill((b) => ({ ...b, cash: true, rc: true }))}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                bill.cash ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--mut)]'
              }`}
            >
              Cash
            </button>
          </div>
        )}
      </div>

      {/* Invoice / Bill Header */}
      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <div className={`grid gap-2 ${isPurchase ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {!isPurchase && (
            <label>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                Invoice prefix
              </span>
              <input
                value={bill.pre}
                onChange={(e) => setBill((b) => ({ ...b, pre: e.target.value }))}
                className="field-input"
              />
            </label>
          )}
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              {isPurchase ? 'Bill no.' : 'Number'}
            </span>
            <input
              value={bill.no}
              inputMode="numeric"
              onChange={(e) => setBill((b) => ({ ...b, no: e.target.value }))}
              className="field-input"
            />
          </label>
        </div>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Date</span>
          <input
            type="date"
            value={bill.date}
            onChange={(e) => setBill((b) => ({ ...b, date: e.target.value }))}
            className="field-input"
          />
        </label>
      </div>

      {/* Party & Line Items */}
      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <div className="flex gap-2 items-end">
          <label className="flex-1 min-w-0">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              {isPurchase ? 'Party name *' : 'Customer *'}
            </span>
            <input
              value={bill.cust}
              autoComplete="off"
              onFocus={() => setShowCustSug(true)}
              onChange={(e) => {
                setBill((b) => ({ ...b, cust: e.target.value }));
                setShowCustSug(true);
              }}
              className="field-input"
            />
          </label>
          <button
            type="button"
            aria-label="Add party"
            onClick={() =>
              isPurchase
                ? onOpenSupplierEditor(bill.cust.trim(), bill.cph)
                : onOpenPartyEditor(matchedCustomer, bill.cust.trim(), bill.cph)
            }
            className="h-[46px] px-4 rounded-full border border-[var(--line)] bg-[var(--card)] font-bold cursor-pointer shrink-0"
          >
            +
          </button>
        </div>

        {partySuggestions.length > 0 && (
          <div className="flex flex-col gap-1">
            {partySuggestions.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setBill((b) => ({
                    ...b,
                    cust: p.name,
                    cph: p.phone || '',
                    gstin: isPurchase ? p.gstin || '' : b.gstin,
                    ship: !isPurchase && 'ship' in p ? p.ship || p.addr || '' : b.ship,
                    prev: isPurchase ? '' : customerPrevBalance(p.name),
                  }));
                  setShowCustSug(false);
                }}
                className="text-left px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--card)] text-sm font-medium cursor-pointer"
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        {matchedCustomer && (
          <button
            type="button"
            onClick={() => onOpenPartyEditor(matchedCustomer, bill.cust, bill.cph)}
            className="w-full py-2.5 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Edit customer details
          </button>
        )}

        {isPurchase && (
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Party GSTIN (optional)
            </span>
            <input
              maxLength={15}
              value={bill.gstin || ''}
              autoCapitalize="characters"
              onChange={(e) =>
                setBill((b) => ({
                  ...b,
                  gstin: e.target.value.toUpperCase().replace(/\s/g, ''),
                }))
              }
              className="field-input"
            />
            <GstinBadge value={bill.gstin || ''} />
          </label>
        )}

        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Phone number</span>
          <input
            type="tel"
            value={bill.cph}
            onChange={(e) => setBill((b) => ({ ...b, cph: e.target.value }))}
            className="field-input"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">E-way bill no.</span>
          <input
            value={bill.eway}
            onChange={(e) => setBill((b) => ({ ...b, eway: e.target.value }))}
            className="field-input"
          />
        </label>

        {!isPurchase && (
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Shipping address
            </span>
            <textarea
              rows={2}
              value={bill.ship}
              onChange={(e) => setBill((b) => ({ ...b, ship: e.target.value }))}
              className="field-input"
            />
          </label>
        )}

        {/* Line items */}
        <div className="space-y-2 pt-1">
          {bill.items.map((x, idx) => (
            <div key={idx} className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3">
              <div className="flex justify-between font-bold text-sm">
                <span>
                  #{idx + 1} {x.name}
                </span>
                <span>{M(x.total)}</span>
              </div>
              <div className="text-xs text-[var(--mut)] mt-0.5">
                {qtyText(x)} × {x.base.toFixed(2)} = {M(x.sub)} · Incl. tax/unit:{' '}
                {M(R(x.base * (1 + (TAX[x.tx]?.[1] ?? 0) / 100)))}
              </div>
              <div className="text-xs text-[var(--mut)]">
                Discount {x.dp}%: {M(x.da)} · {TAX[x.tx]?.[0] || 'None'}: {M(x.ta)}
              </div>
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setEditingItemIdx(idx)}
                  className="flex-1 py-1.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBill((b) => ({ ...b, items: b.items.filter((_, i) => i !== idx) }))
                  }
                  className="flex-1 py-1.5 rounded-full text-xs font-semibold border border-[var(--line)] text-[var(--err)] bg-[var(--card)] cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {bill.items.length > 0 && (
            <p className="text-xs font-medium text-[var(--mut)]">
              Total qty {itemsSum.qty} · Discount {M(itemsSum.disc)} · Tax {M(itemsSum.tax)}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setEditingItemIdx(-1)}
          className="w-full py-3 rounded-full font-semibold border border-[var(--acc)] text-[var(--acc)] bg-[var(--card)] cursor-pointer"
        >
          + Add items
        </button>
      </div>

      {/* Totals & Payment Recording */}
      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--mut)]">Payment summary</span>
          {!isPurchase && (
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${paymentStatusBadgeClass(
                liveStatus,
              )}`}
            >
              {paymentStatusLabel(liveStatus)}
            </span>
          )}
        </div>

        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Total amount ₹</span>
          <input
            value={bill.items.length > 0 ? itemsSum.total.toFixed(2) : bill.tot}
            readOnly={bill.items.length > 0}
            inputMode="decimal"
            onChange={(e) => setBill((b) => ({ ...b, tot: e.target.value }))}
            className="field-input"
          />
        </label>

        {hasTrackedPayments && existingPaymentSummary ? (
          <div className="rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-[var(--mut)] block">Confirmed paid</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                  {M(existingPaymentSummary.confirmedPaid)}
                </span>
              </div>
              <div>
                <span className="text-[var(--mut)] block">Recorded entries</span>
                <span className="font-bold">{existingPaymentSummary.payments.length}</span>
              </div>
            </div>
            {existingPaymentSummary.pendingCheque > 0 && (
              <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                Pending cheques: {M(existingPaymentSummary.pendingCheque)}
              </div>
            )}
            <p className="text-[11px] text-[var(--mut)]">
              Previous payments are preserved separately and cannot be overwritten here.
            </p>
            {onManagePayments && (
              <button
                type="button"
                onClick={() => onManagePayments(initial)}
                className="w-full py-2 rounded-full text-xs font-bold border border-[var(--acc)] text-[var(--acc)] bg-[var(--card)] cursor-pointer"
              >
                Manage / add payments
              </button>
            )}
          </div>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={bill.cash || bill.rc}
                disabled={bill.cash}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setBill((b) => ({
                    ...b,
                    rc: checked,
                    rv: checked && !b.rv ? effectiveTotal.toFixed(2) : b.rv,
                  }));
                }}
                className="w-4 h-4 accent-[var(--acc)]"
              />
              {isPurchase ? 'Paid' : 'Amount paid / received'}
            </label>

            {(bill.cash || bill.rc) && (
              <div className="space-y-2.5">
                <input
                  value={bill.cash ? effectiveTotal.toFixed(2) : bill.rv}
                  readOnly={bill.cash}
                  inputMode="decimal"
                  aria-label="Received amount"
                  placeholder="Enter amount received"
                  onChange={(e) => setBill((b) => ({ ...b, rv: e.target.value }))}
                  className="field-input"
                />

                {!isPurchase && (
                  <div className="space-y-2.5 rounded-2xl bg-[var(--bg)] border border-[var(--line)] p-3">
                    <div>
                      <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1.5">
                        Payment method
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {PAYMENT_METHODS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setPayMethod(m);
                              setBill((b) => ({ ...b, pay: m }));
                            }}
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                              payMethod === m
                                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                                : 'bg-[var(--card)] text-[var(--mut)] border-[var(--line)]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={payMethod === 'Cheque' ? 'grid grid-cols-2 gap-2' : ''}>
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                          {payMethod === 'Cheque' ? 'Recording date' : 'Payment date'}
                        </span>
                        <input
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                          className="field-input text-xs py-2"
                        />
                      </label>
                      {payMethod === 'Cheque' && (
                        <label className="block">
                          <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                            Cheque date
                          </span>
                          <input
                            type="date"
                            value={chqDate}
                            onChange={(e) => setChqDate(e.target.value)}
                            className="field-input text-xs py-2"
                          />
                        </label>
                      )}
                    </div>

                    {(payMethod === 'UPI' || payMethod === 'Bank Transfer' || payMethod === 'Other') && (
                      <label className="block">
                        <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                          {payMethod === 'UPI'
                            ? 'UPI transaction / UTR ID'
                            : payMethod === 'Bank Transfer'
                              ? 'Transaction / Reference ID'
                              : 'Reference (optional)'}
                        </span>
                        <input
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                          placeholder="Optional reference number"
                          className="field-input text-xs py-2"
                        />
                      </label>
                    )}

                    {payMethod === 'Cheque' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Cheque no. *
                            </span>
                            <input
                              value={chqNo}
                              onChange={(e) => setChqNo(e.target.value)}
                              placeholder="Cheque number"
                              className="field-input text-xs py-2"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Bank name *
                            </span>
                            <input
                              value={chqBank}
                              onChange={(e) => setChqBank(e.target.value)}
                              placeholder="Bank name"
                              className="field-input text-xs py-2"
                            />
                          </label>
                        </div>
                        <div className="flex gap-1.5">
                          {(['pending', 'cleared'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setChqStatus(st)}
                              className={`flex-1 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                                chqStatus === st
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-[var(--card)] text-[var(--mut)] border-[var(--line)]'
                              }`}
                            >
                              {st === 'pending' ? 'Pending (uncleared)' : 'Cleared'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                        {payMethod === 'Cheque' ? 'Cheque remarks' : 'Payment remarks (optional)'}
                      </span>
                      <input
                        value={payRemarks}
                        onChange={(e) => setPayRemarks(e.target.value)}
                        placeholder="Add note"
                        className="field-input text-xs py-2"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {!isPurchase && (
          <div className="space-y-2.5">
            <label className="block">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-semibold text-[var(--mut)]">
                  {hasPriorBills ? 'Previous due ₹' : 'Opening / Previous due ₹'}
                </span>
                {hasPriorBills && (
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Auto-updated from previous bills
                  </span>
                )}
              </div>
              <input
                value={hasPriorBills ? (livePrevAmount ? String(livePrevAmount) : '0') : bill.prev}
                readOnly={hasPriorBills}
                inputMode="decimal"
                onChange={(e) => {
                  if (!hasPriorBills) {
                    setBill((b) => ({ ...b, prev: e.target.value }));
                  }
                }}
                className={`field-input ${hasPriorBills ? 'opacity-80 cursor-default' : ''}`}
              />
            </label>
            {hasPriorBills && (
              <label className="block">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-[var(--mut)]">
                    Manual opening / previous due ₹
                  </span>
                  <span className="text-[10px] font-medium text-[var(--mut)]">
                    Synced to all bills &amp; receipts
                  </span>
                </div>
                <input
                  value={manualOpeningInput}
                  inputMode="decimal"
                  placeholder="0"
                  onChange={(e) => setManualOpeningInput(e.target.value)}
                  className="field-input"
                />
              </label>
            )}
          </div>
        )}

        {!isPurchase && (
          <div className="flex justify-between text-xs font-semibold text-[var(--mut)] pt-1 border-t border-[var(--line)]">
            <span>Remaining on this bill</span>
            <span>{M(billOnlyBalance)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-base pt-1 border-t border-[var(--line)]">
          <span>{isPurchase ? 'Balance due' : 'Total balance due'}</span>
          <span>{M(balanceDue)}</span>
        </div>
      </div>

      {/* Extra Details when items exist */}
      {bill.items.length > 0 && (
        <div className="space-y-3">
          <div className="glass-card rounded-[22px] p-4 space-y-3">
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                Payment type
              </span>
              <select
                value={bill.pay}
                onChange={(e) => setBill((b) => ({ ...b, pay: e.target.value }))}
                className="field-input"
              >
                {paymentOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <input
                value={newPayType}
                onChange={(e) => setNewPayType(e.target.value)}
                placeholder="New payment type"
                className="field-input flex-1"
              />
              <button
                type="button"
                onClick={() => void handleAddPayment()}
                className="px-4 rounded-full border border-[var(--line)] bg-[var(--card)] font-semibold text-sm cursor-pointer shrink-0"
              >
                + Add
              </button>
            </div>
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                State of supply
              </span>
              <select
                value={bill.state}
                onChange={(e) => setBill((b) => ({ ...b, state: e.target.value }))}
                className="field-input"
              >
                {SUPPLY_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="glass-card rounded-[22px] p-4 space-y-3">
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                Description
              </span>
              <textarea
                rows={2}
                placeholder="Add note"
                value={bill.note}
                onChange={(e) => setBill((b) => ({ ...b, note: e.target.value }))}
                className="field-input"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Add image</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  void handlePic(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="field-input text-xs"
              />
            </label>
            {bill.pic && (
              <img src={bill.pic} alt="Attached" className="max-h-28 mx-auto rounded-2xl bg-white" />
            )}
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                Add document (up to 100 KB)
              </span>
              <input
                type="file"
                onChange={(e) => {
                  handleDoc(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="field-input text-xs"
              />
            </label>
            {bill.file && (
              <div className="text-xs font-medium text-[var(--mut)]">
                Attached: {bill.file.name}
              </div>
            )}
          </div>

          <details className="glass-card rounded-[22px] p-4" open>
            <summary className="font-bold text-sm cursor-pointer">Terms &amp; conditions</summary>
            <div className="space-y-2.5 mt-3">
              <label className="block">
                <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Title</span>
                <input
                  value={bill.tt}
                  onChange={(e) => setBill((b) => ({ ...b, tt: e.target.value }))}
                  className="field-input"
                />
              </label>
              <textarea
                rows={3}
                aria-label="Terms"
                value={bill.terms}
                onChange={(e) => setBill((b) => ({ ...b, terms: e.target.value }))}
                className="field-input"
              />
            </div>
          </details>
        </div>
      )}

      {/* Save bar */}
      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(true)}
            className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
          >
            Save &amp; new
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(false)}
            className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </section>
  );
}
