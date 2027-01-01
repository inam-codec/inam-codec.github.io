import { ArrowLeft, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  BASE_PAYMENT_TYPES,
  GSTIN_PATTERN,
  SUPPLY_STATES,
  TAX,
  type BillRecord,
  type Customer,
  type LedgerPaymentEntry,
  type LineItem,
  type ProductItem,
  type Supplier,
} from '../types/billing';
import { compressImage, M, N, qtyText, R } from '../lib/format';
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
  ledgerPayments?: LedgerPaymentEntry[];
  customPayments: string[];
  onSaveBill: (bill: BillRecord, addMore: boolean) => Promise<void>;
  onAddPaymentType: (name: string) => Promise<void>;
  onQuickSaveProduct: (item: Partial<ProductItem> & { name: string }) => Promise<void>;
  onDeleteProduct?: (id: string) => Promise<void>;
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
    ledgerPayments = [],
    customPayments,
    onSaveBill,
    onAddPaymentType,
    onQuickSaveProduct,
    onDeleteProduct,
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

  const itemsSum = useMemo(() => {
    const qty = bill.items.reduce((a, x) => a + N(x.q), 0);
    const disc = bill.items.reduce((a, x) => a + N(x.da), 0);
    const tax = bill.items.reduce((a, x) => a + N(x.ta), 0);
    const total = R(bill.items.reduce((a, x) => a + N(x.total), 0));
    return { qty, disc, tax, total };
  }, [bill.items]);

  const effectiveTotal = bill.items.length > 0 ? itemsSum.total : N(bill.tot);
  const effectiveReceived = bill.cash ? effectiveTotal : bill.rc ? N(bill.rv) : 0;
  const balanceDue = R(effectiveTotal + (isPurchase ? 0 : N(bill.prev)) - effectiveReceived);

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

  const isNewBill = useMemo(
    () => !isPurchase && !sales.some((s) => s.id === bill.id),
    [isPurchase, sales, bill.id],
  );

  // Authoritative current customer balance matching Home, Payments, and Party Ledger:
  // oldest bill's opening prev + sum of other bills' due - sum of standalone ledger payments.
  const customerPrevBalance = (name: string): string => {
    const key = name.trim().toLowerCase();
    if (!key) return '';
    const otherSales = sales
      .filter((s) => s.id !== bill.id && s.cust.trim().toLowerCase() === key)
      .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no));
    const billDueSum =
      otherSales.length > 0
        ? R(otherSales.reduce((a, s) => a + N(s.due), N(otherSales[0]?.prev)))
        : 0;
    const standalonePaid = R(
      ledgerPayments
        .filter((lp) => lp.standalone && lp.customerName.trim().toLowerCase() === key)
        .reduce((a, lp) => a + N(lp.amount), 0),
    );
    const bal = R(Math.max(0, billDueSum - standalonePaid));
    if (bal <= 0) return '';
    return Number.isInteger(bal) ? String(bal) : bal.toFixed(2);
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
    const rcFinal = bill.cash ? true : bill.rc;
    const rvFinal = bill.cash ? totNum.toFixed(2) : rcFinal ? bill.rv.trim() : '';
    const recNum = bill.cash ? totNum : rcFinal ? N(bill.rv) : 0;
    const dueFinal = R(Math.max(0, totNum - recNum));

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
          prev: isPurchase ? '' : bill.prev.trim(),
          tot: totNum.toFixed(2),
          total: totNum,
          rc: rcFinal,
          rv: rvFinal,
          due: dueFinal,
          pay: bill.pay,
          note: bill.note.trim(),
          tt: bill.tt.trim(),
          terms: bill.terms.trim(),
          cash: bill.cash,
        },
        addMore,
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
        onDeleteProduct={onDeleteProduct}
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
                const nextName = e.target.value;
                const nextKey = nextName.trim().toLowerCase();
                const hasHistory =
                  isNewBill &&
                  Boolean(nextKey) &&
                  sales.some((s) => s.id !== bill.id && s.cust.trim().toLowerCase() === nextKey);
                setBill((b) => ({
                  ...b,
                  cust: nextName,
                  prev: hasHistory ? customerPrevBalance(nextName) : b.prev,
                }));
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

      {/* Totals */}
      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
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
          {isPurchase ? 'Paid' : 'Received'}
        </label>

        {(bill.cash || bill.rc) && (
          <input
            value={bill.cash ? effectiveTotal.toFixed(2) : bill.rv}
            readOnly={bill.cash}
            inputMode="decimal"
            aria-label="Received amount"
            placeholder="Enter amount received"
            onChange={(e) => setBill((b) => ({ ...b, rv: e.target.value }))}
            className="field-input"
          />
        )}

        {!isPurchase && (
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Previous due ₹
            </span>
            <input
              value={bill.prev}
              inputMode="decimal"
              onChange={(e) => setBill((b) => ({ ...b, prev: e.target.value }))}
              className="field-input"
            />
          </label>
        )}

        <div className="flex justify-between font-bold text-base pt-1 border-t border-[var(--line)]">
          <span>Balance due</span>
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
