import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  EMPTY_PNL,
  type BillRecord,
  type BusinessProfile,
  type LineItem,
  type PnlAmounts,
  type ProductItem,
} from '../types/billing';
import {
  buildCsvBlob,
  computeDateRange,
  downloadBlob,
  M,
  N,
  nice,
  R,
  shareOrDownload,
  textPdfBlob,
} from '../lib/format';

const PNL_FIELDS: Array<{ key: keyof PnlAmounts; label: string }> = [
  { key: 'os', label: 'Opening stock' },
  { key: 'cs', label: 'Closing stock' },
  { key: 'de', label: 'Other direct expense' },
  { key: 'ie', label: 'Indirect expenses' },
  { key: 'oi', label: 'Other income' },
];

const billDate = (b: BillRecord): string => (b.date || '').slice(0, 10);

const billTotal = (b: BillRecord): number => {
  const items = b.items || [];
  if (items.length > 0) {
    const t = N(b.total);
    if (t > 0) return t;
    return R(items.reduce((a, i) => a + N(i.total), 0));
  }
  const t = N(b.total);
  return t > 0 ? t : N(b.tot);
};

const billTax = (b: BillRecord): number =>
  R((b.items || []).reduce((a, i) => a + N(i.ta), 0));

const lineNetAmount = (i: LineItem): number => {
  const sub = N(i.sub);
  const grossLine = sub > 0 ? sub : N(i.base) * N(i.q);
  return Math.max(0, grossLine - N(i.da));
};

function unitFactor(i: LineItem, targetUnit: string, p?: ProductItem): number {
  if (i.u === targetUnit) return 1;
  const per = N(i.per || p?.per);
  const mu = i.mu || p?.mu;
  const iu = i.iu || p?.iu;
  if (per > 0 && i.u === iu && targetUnit === mu) return 1 / per;
  if (per > 0 && i.u === mu && targetUnit === iu) return per;
  return 0;
}

/**
 * Computes total inventory value (excl. GST) using weighted-average purchase cost
 * (or the explicit cost price saved in Stock Summary when provided).
 * - mode === 'opening': stock strictly before `boundaryDate` (if empty, only initial oq * cost).
 * - mode === 'closing': stock on or before `boundaryDate` (if empty, all transactions).
 */
function computeStockValue(
  products: ProductItem[],
  sales: BillRecord[],
  purchases: BillRecord[],
  mode: 'opening' | 'closing',
  boundaryDate: string,
): number {
  const includeBill = (b: BillRecord) => {
    const d = billDate(b);
    if (mode === 'opening') {
      return Boolean(boundaryDate) && d < boundaryDate;
    }
    return !boundaryDate || d <= boundaryDate;
  };

  const pMap = new Map<string, ProductItem>();
  for (const p of products) {
    const key = p.name.trim().toLowerCase();
    if (key) pMap.set(key, p);
  }

  const filteredPurchases = purchases.filter(includeBill);
  const filteredSales = sales.filter(includeBill);

  const allNames = new Set<string>(pMap.keys());
  for (const b of filteredPurchases) {
    for (const i of b.items || []) {
      const key = i.name.trim().toLowerCase();
      if (key) allNames.add(key);
    }
  }
  for (const b of filteredSales) {
    for (const i of b.items || []) {
      const key = i.name.trim().toLowerCase();
      if (key) allNames.add(key);
    }
  }

  let totalValue = 0;

  for (const nameKey of allNames) {
    const p = pMap.get(nameKey);
    const inn: LineItem[] = [];
    const out: LineItem[] = [];
    for (const b of filteredPurchases) {
      for (const i of b.items || []) {
        if (i.name.trim().toLowerCase() === nameKey) inn.push(i);
      }
    }
    for (const b of filteredSales) {
      for (const i of b.items || []) {
        if (i.name.trim().toLowerCase() === nameKey) out.push(i);
      }
    }

    const lastPur = inn[inn.length - 1];
    const u = p?.su || (p?.per ? p.mu : lastPur?.u || p?.u) || out[0]?.u || 'Pcs';

    let boughtQty = 0;
    let boughtCostSum = 0;
    let costQtySum = 0;
    for (const i of inn) {
      const f = unitFactor(i, u, p);
      if (!f) continue;
      const qtyInU = N(i.q) * f;
      boughtQty += qtyInU;
      if (qtyInU > 0) {
        boughtCostSum += lineNetAmount(i);
        costQtySum += qtyInU;
      }
    }

    let soldQty = 0;
    for (const i of out) {
      const f = unitFactor(i, u, p);
      if (!f) continue;
      soldQty += N(i.q) * f;
    }

    const qty = N(p?.oq) + boughtQty - soldQty;
    if (qty <= 0) continue;

    const hasManualCost = p !== undefined && p.cp !== undefined && String(p.cp).trim() !== '';
    let unitCost = hasManualCost ? N(p.cp) : costQtySum > 0 ? boughtCostSum / costQtySum : 0;

    // For opening qty that predates recorded purchases, value it using overall avg purchase cost.
    if (!hasManualCost && unitCost === 0 && mode === 'opening') {
      let allCostSum = 0;
      let allQtySum = 0;
      for (const b of purchases) {
        for (const i of b.items || []) {
          if (i.name.trim().toLowerCase() !== nameKey) continue;
          const f = unitFactor(i, u, p);
          if (!f) continue;
          const qtyInU = N(i.q) * f;
          if (qtyInU <= 0) continue;
          allCostSum += lineNetAmount(i);
          allQtySum += qtyInU;
        }
      }
      if (allQtySum > 0) unitCost = allCostSum / allQtySum;
    }

    totalValue += qty * unitCost;
  }

  return R(totalValue);
}

interface GeneralReportsViewProps {
  mode: 'pl' | 'pr';
  profile: BusinessProfile;
  products: ProductItem[];
  sales: BillRecord[];
  purchases: BillRecord[];
  pnl: Record<string, PnlAmounts>;
  onSavePnl: (periodKey: string, val: PnlAmounts) => Promise<void>;
  onEditPurchase: (b: BillRecord) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function GeneralReportsView({
  mode,
  profile,
  products,
  sales,
  purchases,
  pnl,
  onSavePnl,
  onEditPurchase,
  onBack,
  onToast,
}: GeneralReportsViewProps) {
  const [period, setPeriod] = useState('m');
  const [initFrom, initTo] = computeDateRange('m');
  const [from, setFrom] = useState(initFrom);
  const [to, setTo] = useState(initTo);
  const periodKey = `${from || 'start'}_${to || 'end'}`;
  const [draft, setDraft] = useState<PnlAmounts>({ ...(pnl[periodKey] || EMPTY_PNL) });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft({ ...(pnl[periodKey] || EMPTY_PNL) });
  }, [periodKey, pnl]);

  const handlePeriod = (k: string) => {
    setPeriod(k);
    if (k !== 'c') {
      const [a, b] = computeDateRange(k);
      setFrom(a);
      setTo(b);
    }
  };

  const data = useMemo(() => {
    const within = (x: BillRecord) => {
      const d = billDate(x);
      return (!from || d >= from) && (!to || d <= to);
    };
    const sum = (l: BillRecord[], fn: (x: BillRecord) => number) =>
      R(l.reduce((a, x) => a + fn(x), 0));
    const S = sales.filter(within);
    const P = purchases.filter(within).sort((a, b) => billDate(b).localeCompare(billDate(a)));
    const periodLabel = `${from ? nice(from) : 'start'} to ${to ? nice(to) : 'today'}`;

    if (mode === 'pr') {
      return {
        mode: 'pr' as const,
        periodLabel,
        P,
        total: sum(P, billTotal),
        due: sum(P, (x) => N(x.due)),
      };
    }

    const v = pnl[periodKey] || EMPTY_PNL;
    const g = (k: keyof PnlAmounts) => N(v[k]);
    const hasManualOs = (v.os || '').trim() !== '';
    const hasManualCs = (v.cs || '').trim() !== '';

    const autoOs = computeStockValue(products, sales, purchases, 'opening', from);
    const autoCs = computeStockValue(products, sales, purchases, 'closing', to);

    const openingStock = hasManualOs ? g('os') : autoOs;
    const closingStock = hasManualCs ? g('cs') : autoCs;

    const sale = sum(S, billTotal);
    const pur = sum(P, billTotal);
    const out = sum(S, billTax);
    const inn = sum(P, billTax);

    const netSales = R(sale - out);
    const netPurchases = R(pur - inn);
    const cogs = R(netPurchases + openingStock - closingStock);
    const directExp = g('de');
    const indirectExp = g('ie');
    const otherIncome = g('oi');

    const gross = R(netSales - cogs - directExp);
    const net = R(gross - indirectExp + otherIncome);
    const marginPct = netSales > 0 ? R((net / netSales) * 100) : 0;

    const rows: Array<{ label: string; amount?: number; sign?: number; bold?: boolean }> = [
      { label: 'Sales & Revenue' },
      { label: 'Sale (+)', amount: sale, sign: 1 },
      { label: 'GST payable (-)', amount: out, sign: -1 },
      { label: 'Net sales (excl. GST)', amount: netSales, sign: 1, bold: true },
      { label: 'Purchases & Stock' },
      { label: 'Purchase (-)', amount: pur, sign: -1 },
      { label: 'GST receivable (+)', amount: inn, sign: 1 },
      { label: 'Net purchase (excl. GST)', amount: netPurchases, sign: -1 },
      {
        label: `Opening stock (-) ${hasManualOs ? '(manual)' : '(auto)'}`,
        amount: openingStock,
        sign: -1,
      },
      {
        label: `Closing stock (+) ${hasManualCs ? '(manual)' : '(auto)'}`,
        amount: closingStock,
        sign: 1,
      },
      { label: 'Cost of goods sold (-)', amount: cogs, sign: -1, bold: true },
      { label: 'Expenses & Other Income' },
      { label: 'Other direct expense (-)', amount: directExp, sign: -1 },
      {
        label: gross < 0 ? 'Gross loss' : 'Gross profit',
        amount: gross,
        sign: gross < 0 ? -1 : 1,
        bold: true,
      },
      { label: 'Indirect expenses (-)', amount: indirectExp, sign: -1 },
      { label: 'Other income (+)', amount: otherIncome, sign: 1 },
      {
        label: net < 0 ? 'Net loss' : 'Net profit',
        amount: net,
        sign: net < 0 ? -1 : 1,
        bold: true,
      },
    ];

    return {
      mode: 'pl' as const,
      periodLabel,
      rows,
      gross,
      net,
      netSales,
      cogs,
      marginPct,
      autoOs,
      autoCs,
      hasManualOs,
      hasManualCs,
    };
  }, [mode, products, sales, purchases, from, to, pnl, periodKey]);

  const title = mode === 'pl' ? 'Profit and loss' : 'Purchase report';
  const baseName = mode === 'pl' ? 'profit-and-loss' : 'purchase-report';

  const makePdf = (): Blob | null => {
    if (data.mode === 'pr' && data.P.length > 400) {
      onToast('Choose a shorter period for PDF, or use Excel.');
      return null;
    }
    const lines =
      data.mode === 'pl'
        ? data.rows.map((r) => (r.amount === undefined ? r.label : `${r.label}:   ${M(r.amount)}`))
        : [
            ...data.P.map(
              (b) => `${nice(b.date)}  ${b.cust}  ${b.no}  ${M(billTotal(b))}  Balance ${M(b.due)}`,
            ),
            '',
            `Total: ${M(data.total)}   Balance due: ${M(data.due)}`,
          ];
    return textPdfBlob(profile.name, `${title}: ${data.periodLabel}`, lines);
  };

  const exportCsv = () => {
    const rows: Array<Array<string | number>> =
      data.mode === 'pl'
        ? [
            ['Period', data.periodLabel],
            ['Particulars', 'Amount'],
            ...data.rows.map((r) => [r.label, r.amount ?? '']),
          ]
        : [
            ['Date', 'Bill no', 'Party', 'GSTIN', 'Total', 'Balance'],
            ...data.P.map((b) => [b.date, b.no, b.cust, b.gstin || '', billTotal(b), b.due]),
          ];
    downloadBlob(`${baseName}.csv`, buildCsvBlob(rows));
    onToast('Report saved');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSavePnl(periodKey, {
        os: draft.os.trim(),
        cs: draft.cs.trim(),
        de: draft.de.trim(),
        ie: draft.ie.trim(),
        oi: draft.oi.trim(),
      });
      onToast('Amounts saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="pb-12 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">{title}</h2>
      </div>

      <div className="flex gap-2 mb-3">
        <button
          type="button"
          onClick={() => {
            const b = makePdf();
            if (b) void shareOrDownload(b, `${baseName}.pdf`, onToast);
          }}
          className="flex-1 py-2.5 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          Send to CA
        </button>
        <button
          type="button"
          onClick={() => {
            const b = makePdf();
            if (b) {
              downloadBlob(`${baseName}.pdf`, b);
              onToast('Report saved');
            }
          }}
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

      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Period</span>
          <select
            value={period}
            onChange={(e) => handlePeriod(e.target.value)}
            className="field-input"
          >
            <option value="m">This month</option>
            <option value="l">Last month</option>
            <option value="q">This quarter</option>
            <option value="y">This financial year</option>
            <option value="a">All time</option>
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

      {data.mode === 'pl' ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 mb-2.5">
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">
                {data.gross < 0 ? 'Gross loss' : 'Gross profit'}
              </div>
              <div
                className="font-bold text-lg"
                style={{ color: data.gross < 0 ? 'var(--err)' : 'var(--acc)' }}
              >
                {M(data.gross)}
              </div>
            </div>
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">
                {data.net < 0 ? 'Net loss' : 'Net profit'}
              </div>
              <div
                className="font-bold text-lg"
                style={{ color: data.net < 0 ? 'var(--err)' : 'var(--acc)' }}
              >
                {M(data.net)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="glass-card rounded-[18px] p-3">
              <div className="text-[11px] text-[var(--mut)]">Net sales</div>
              <div className="font-bold text-xs mt-0.5 break-words">{M(data.netSales)}</div>
            </div>
            <div className="glass-card rounded-[18px] p-3">
              <div className="text-[11px] text-[var(--mut)]">Cost of goods</div>
              <div className="font-bold text-xs mt-0.5 break-words">{M(data.cogs)}</div>
            </div>
            <div className="glass-card rounded-[18px] p-3">
              <div className="text-[11px] text-[var(--mut)]">Net margin</div>
              <div
                className="font-bold text-xs mt-0.5"
                style={{
                  color:
                    data.marginPct < 0
                      ? 'var(--err)'
                      : data.marginPct > 0
                        ? 'var(--acc)'
                        : 'var(--mut)',
                }}
              >
                {data.marginPct.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="glass-card rounded-[22px] p-4 space-y-2 mb-3">
            {data.rows.map((r, i) =>
              r.amount === undefined ? (
                <div
                  key={i}
                  className={`font-bold text-xs uppercase tracking-wide text-[var(--mut)] ${
                    i === 0 ? '' : 'pt-3 border-t border-[var(--line)]'
                  }`}
                >
                  {r.label}
                </div>
              ) : (
                <div
                  key={i}
                  className={`flex justify-between text-sm gap-2 ${r.bold ? 'font-bold pt-1' : ''}`}
                >
                  <span>{r.label}</span>
                  <span
                    className="font-semibold shrink-0"
                    style={{
                      color:
                        r.amount === 0
                          ? 'var(--mut)'
                          : (r.sign ?? 1) < 0
                            ? 'var(--err)'
                            : 'var(--acc)',
                    }}
                  >
                    {M(r.amount)}
                  </span>
                </div>
              ),
            )}
          </div>

          <details className="glass-card rounded-[22px] p-4">
            <summary className="font-bold text-sm cursor-pointer">
              Enter stock and expenses for this period
            </summary>
            <p className="text-xs text-[var(--mut)] mt-2">
              Opening and closing stock are calculated automatically from your items, purchases,
              and sales. Leave them blank to keep using automatic values, or type a number to
              override for this period.
            </p>
            <div className="space-y-2.5 mt-3">
              {PNL_FIELDS.map((f) => {
                const placeholder =
                  f.key === 'os'
                    ? `Auto: ${M(data.autoOs)}`
                    : f.key === 'cs'
                      ? `Auto: ${M(data.autoCs)}`
                      : '0';
                return (
                  <label key={f.key} className="block">
                    <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                      {f.label}
                    </span>
                    <input
                      inputMode="decimal"
                      placeholder={placeholder}
                      value={draft[f.key]}
                      onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                      className="field-input"
                    />
                  </label>
                );
              })}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save amounts'}
              </button>
            </div>
          </details>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 mb-3">
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">Total purchase</div>
              <div className="font-bold text-lg">{M(data.total)}</div>
            </div>
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">Balance due</div>
              <div className="font-bold text-lg">{M(data.due)}</div>
            </div>
          </div>

          <div className="space-y-2.5">
            {data.P.map((b) => (
              <div
                key={b.id}
                onClick={() => onEditPurchase(b)}
                className="glass-card rounded-[22px] p-4 flex justify-between items-start gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-bold text-sm">{b.cust}</div>
                  <div className="text-xs text-[var(--mut)]">Amount {M(b.total)}</div>
                  <div className="text-xs text-[var(--mut)]">Balance {M(b.due)}</div>
                </div>
                <div className="text-right text-xs text-[var(--mut)]">
                  <div>{b.no ? `Bill ${b.no}` : 'Purchase'}</div>
                  <div>{nice(b.date)}</div>
                </div>
              </div>
            ))}
            {data.P.length === 0 && (
              <p className="text-sm text-[var(--mut)] text-center py-6">
                No purchases in this period.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
