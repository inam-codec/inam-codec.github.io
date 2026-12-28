import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  EMPTY_PNL,
  type BillRecord,
  type BusinessProfile,
  type PnlAmounts,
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

interface GeneralReportsViewProps {
  mode: 'pl' | 'pr';
  profile: BusinessProfile;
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
    const within = (x: BillRecord) => (!from || x.date >= from) && (!to || x.date <= to);
    const sum = (l: BillRecord[], fn: (x: BillRecord) => number) =>
      R(l.reduce((a, x) => a + fn(x), 0));
    const S = sales.filter(within);
    const P = purchases.filter(within).sort((a, b) => b.date.localeCompare(a.date));
    const tax = (x: BillRecord) => x.items.reduce((a, i) => a + i.ta, 0);
    const periodLabel = `${from ? nice(from) : 'start'} to ${to ? nice(to) : 'today'}`;

    if (mode === 'pr') {
      return {
        mode: 'pr' as const,
        periodLabel,
        P,
        total: sum(P, (x) => x.total),
        due: sum(P, (x) => x.due),
      };
    }

    const v = pnl[periodKey] || EMPTY_PNL;
    const g = (k: keyof PnlAmounts) => N(v[k]);
    const sale = sum(S, (x) => x.total);
    const pur = sum(P, (x) => x.total);
    const out = sum(S, tax);
    const inn = sum(P, tax);
    const gross = R(sale - pur - g('os') + g('cs') - g('de') - out + inn);
    const net = R(gross - g('ie') + g('oi'));
    const rows: Array<{ label: string; amount?: number; sign?: number }> = [
      { label: 'Sale (+)', amount: sale, sign: 1 },
      { label: 'Sale FA (+)', amount: 0, sign: 1 },
      { label: 'Credit note / Sale return (-)', amount: 0, sign: -1 },
      { label: 'Purchase (-)', amount: pur, sign: -1 },
      { label: 'Purchase FA (-)', amount: 0, sign: -1 },
      { label: 'Debit note / Purchase return (+)', amount: 0, sign: 1 },
      { label: 'Payment-out discount (+)', amount: 0, sign: 1 },
      { label: 'Stocks' },
      { label: 'Opening stock (-)', amount: g('os'), sign: -1 },
      { label: 'Closing stock (+)', amount: g('cs'), sign: 1 },
      { label: 'Opening FA stock (-)', amount: 0, sign: -1 },
      { label: 'Closing FA stock (+)', amount: 0, sign: 1 },
      { label: 'Direct expenses (-)' },
      { label: 'Other direct expense', amount: g('de'), sign: -1 },
      { label: 'Payment-in discount', amount: 0, sign: -1 },
      { label: 'Tax' },
      { label: 'GST payable (-)', amount: out, sign: -1 },
      { label: 'GST receivable (+)', amount: inn, sign: 1 },
      { label: 'Gross profit', amount: gross, sign: gross < 0 ? -1 : 1 },
      { label: 'Indirect expenses (-)', amount: g('ie'), sign: -1 },
      { label: 'Other income (+)', amount: g('oi'), sign: 1 },
      { label: 'Net profit', amount: net, sign: net < 0 ? -1 : 1 },
    ];
    return { mode: 'pl' as const, periodLabel, rows, gross, net };
  }, [mode, sales, purchases, from, to, pnl, periodKey]);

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
              (b) => `${nice(b.date)}  ${b.cust}  ${b.no}  ${M(b.total)}  Balance ${M(b.due)}`,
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
            ...data.P.map((b) => [b.date, b.no, b.cust, b.gstin || '', b.total, b.due]),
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
          <div className="grid grid-cols-2 gap-2.5 mb-3">
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">Gross profit</div>
              <div
                className="font-bold text-lg"
                style={{ color: data.gross < 0 ? 'var(--err)' : 'var(--acc)' }}
              >
                {M(data.gross)}
              </div>
            </div>
            <div className="glass-card rounded-[22px] p-4">
              <div className="text-xs text-[var(--mut)]">Net profit</div>
              <div
                className="font-bold text-lg"
                style={{ color: data.net < 0 ? 'var(--err)' : 'var(--acc)' }}
              >
                {M(data.net)}
              </div>
            </div>
          </div>

          <div className="glass-card rounded-[22px] p-4 space-y-2 mb-3">
            {data.rows.map((r, i) =>
              r.amount === undefined ? (
                <div key={i} className="font-bold text-sm pt-3">
                  {r.label}
                </div>
              ) : (
                <div key={i} className="flex justify-between text-sm gap-2">
                  <span>{r.label}</span>
                  <span
                    className="font-semibold shrink-0"
                    style={{ color: (r.sign ?? 1) < 0 ? 'var(--err)' : 'var(--acc)' }}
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
            <div className="space-y-2.5 mt-3">
              {PNL_FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                    {f.label}
                  </span>
                  <input
                    inputMode="decimal"
                    value={draft[f.key]}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                    className="field-input"
                  />
                </label>
              ))}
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
