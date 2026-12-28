import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BillRecord, BusinessProfile } from '../types/billing';
import {
  buildCsvBlob,
  canvasToPdfBlob,
  computeDateRange,
  downloadBlob,
  M,
  N,
  nice,
  R,
  shareOrDownload,
} from '../lib/format';

interface SaleReportViewProps {
  profile: BusinessProfile;
  sales: BillRecord[];
  onEditSale: (s: BillRecord) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function SaleReportView({
  profile,
  sales,
  onEditSale,
  onBack,
  onToast,
}: SaleReportViewProps) {
  const [period, setPeriod] = useState('m');
  const [initFrom, initTo] = computeDateRange('m');
  const [from, setFrom] = useState(initFrom);
  const [to, setTo] = useState(initTo);
  const [partyFilter, setPartyFilter] = useState('');
  const [statFilter, setStatFilter] = useState('');

  const partyNames = useMemo(
    () => [...new Set(sales.map((s) => s.cust))].sort(),
    [sales],
  );

  const handlePeriod = (k: string) => {
    setPeriod(k);
    if (k !== 'c') {
      const [a, b] = computeDateRange(k);
      setFrom(a);
      setTo(b);
    }
  };

  const data = useMemo(() => {
    const l = sales
      .filter(
        (s) =>
          (!from || s.date >= from) &&
          (!to || s.date <= to) &&
          (!partyFilter || s.cust === partyFilter) &&
          (!statFilter || (statFilter === 'u' ? s.due > 0 : s.due <= 0)),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || N(b.no) - N(a.no));
    return {
      l,
      total: l.reduce((a, s) => a + s.total, 0),
      due: l.reduce((a, s) => a + s.due, 0),
    };
  }, [sales, from, to, partyFilter, statFilter]);

  const makePdf = (): Blob | null => {
    if (!data.l.length) {
      onToast('No sales to export.');
      return null;
    }
    if (data.l.length > 400) {
      onToast('Choose a shorter period for PDF, or use Excel.');
      return null;
    }
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = Math.max(1414, 260 + data.l.length * 32);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#000';
    const T = (t: string, a: number, y: number, right?: boolean, w?: number) => {
      x.textAlign = right ? 'right' : 'left';
      x.fillText(t, a, y, w);
    };
    x.font = 'bold 28px system-ui, sans-serif';
    T(profile.name, 40, 60);
    x.font = '18px system-ui, sans-serif';
    T(`Sale report: ${from ? nice(from) : 'start'} to ${to ? nice(to) : 'today'}`, 40, 95);
    if (profile.gstin) T(`GSTIN: ${profile.gstin}`, 40, 122);
    let y = 175;
    const row = (a: string[]) => {
      T(a[0], 40, y, false, 110);
      T(a[1], 160, y, false, 210);
      T(a[2], 385, y, false, 270);
      T(a[3], 820, y, true, 150);
      T(a[4], 960, y, true, 130);
      y += 32;
    };
    row(['Date', 'Invoice', 'Party', 'Amount', 'Balance']);
    for (const s of data.l) row([nice(s.date), s.pre + s.no, s.cust, M(s.total), M(s.due)]);
    x.font = 'bold 20px system-ui, sans-serif';
    row(['Total', '', `${data.l.length} bills`, M(data.total), M(data.due)]);
    return canvasToPdfBlob(c);
  };

  const exportCsv = () => {
    if (!data.l.length) return onToast('No sales to export.');
    const rows: Array<Array<string | number>> = [
      ['Date', 'Invoice', 'Party', 'Taxable', 'Tax', 'Total', 'Balance'],
      ...data.l.map((s) => {
        const tax = R(s.items.reduce((a, i) => a + i.ta, 0));
        return [
          s.date,
          s.pre + s.no,
          s.cust,
          s.items.length ? R(s.total - tax) : s.total,
          tax,
          s.total,
          s.due,
        ];
      }),
    ];
    downloadBlob('sale-report.csv', buildCsvBlob(rows));
    onToast('Sale report saved');
  };

  const statusLabel =
    statFilter === 'u' ? 'Unpaid' : statFilter === 'p' ? 'Paid' : 'All sales';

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
        <h2 className="text-xl font-bold flex-1">Sale report</h2>
      </div>

      <div className="flex gap-2 mb-3">
        <button
          type="button"
          onClick={() => {
            const b = makePdf();
            if (b) void shareOrDownload(b, 'sale-report.pdf', onToast);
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
              downloadBlob('sale-report.pdf', b);
              onToast('Sale report saved');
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

      <details className="glass-card rounded-[22px] p-4 mb-3">
        <summary className="font-semibold text-sm cursor-pointer">
          Filters: Sale, {partyFilter || 'All parties'}, {statusLabel}
        </summary>
        <div className="space-y-2.5 mt-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Party</span>
            <select
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              className="field-input"
            >
              <option value="">All parties</option>
              {partyNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Payment</span>
            <select
              value={statFilter}
              onChange={(e) => setStatFilter(e.target.value)}
              className="field-input"
            >
              <option value="">All sales</option>
              <option value="u">Unpaid</option>
              <option value="p">Paid</option>
            </select>
          </label>
        </div>
      </details>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">No. of bills</div>
          <div className="font-bold text-base">{data.l.length}</div>
        </div>
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">Total sale</div>
          <div className="font-bold text-sm break-words">{M(data.total)}</div>
        </div>
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">Balance due</div>
          <div className="font-bold text-sm break-words">{M(data.due)}</div>
        </div>
      </div>

      <div className="space-y-2.5">
        {data.l.map((s) => (
          <div
            key={s.id}
            onClick={() => onEditSale(s)}
            className="glass-card rounded-[22px] p-4 flex justify-between items-start gap-2 cursor-pointer"
          >
            <div>
              <div className="font-bold text-sm">{s.cust}</div>
              <div className="text-xs text-[var(--mut)]">Amount {M(s.total)}</div>
              <div className="text-xs text-[var(--mut)]">Balance {M(s.due)}</div>
            </div>
            <div className="text-right text-xs text-[var(--mut)]">
              <div>
                Sale {s.pre}
                {s.no}
              </div>
              <div>{nice(s.date)}</div>
            </div>
          </div>
        ))}
        {data.l.length === 0 && (
          <p className="text-sm text-[var(--mut)] text-center py-6">
            No sales for this period and filter.
          </p>
        )}
      </div>
    </section>
  );
}
