import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  TAX,
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type GstReportName,
  type Supplier,
} from '../types/billing';
import {
  buildCsvBlob,
  canvasToPdfBlob,
  downloadBlob,
  iso,
  M,
  nice,
  R,
  shareOrDownload,
} from '../lib/format';

interface GstSection {
  title: string;
  head: string[];
  rows: Array<Array<string | number>>;
  note?: string;
}

interface GstLine {
  b: BillRecord;
  label: string;
  rate: number;
  gstin: string;
  taxable: number;
  tax: number;
  ig: number;
  cg: number;
  sg: number;
}

const HEAD = [
  'GSTIN/UIN',
  'Party name',
  'No.',
  'Date',
  'Invoice value',
  'Tax type',
  'Rate',
  'Taxable value',
  'IGST',
  'CGST',
  'SGST',
  'Place of supply',
];

function splitTax(label: string, tax: number): [number, number, number] {
  if (label[0] === 'I') return [tax, 0, 0];
  const h = R(tax / 2);
  return [0, h, R(tax - h)];
}

const sumKey = (l: GstLine[], k: 'taxable' | 'tax' | 'ig' | 'cg' | 'sg') =>
  R(l.reduce((a, x) => a + x[k], 0));

const shown = (v: string | number) => (typeof v === 'number' ? v.toFixed(2) : String(v));

interface GstReportsViewProps {
  reportName: GstReportName;
  profile: BusinessProfile;
  sales: BillRecord[];
  purchases: BillRecord[];
  customers: Customer[];
  suppliers: Supplier[];
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function GstReportsView({
  reportName,
  profile,
  sales,
  purchases,
  customers,
  suppliers,
  onBack,
  onToast,
}: GstReportsViewProps) {
  const now = new Date();
  const y = now.getFullYear();
  const fy = now.getMonth() < 3 ? y - 1 : y;
  const curMonth = iso(now).slice(0, 7);

  const [from, setFrom] = useState(reportName === 'GSTR-9' ? `${fy}-04` : curMonth);
  const [to, setTo] = useState(reportName === 'GSTR-9' ? `${fy + 1}-03` : curMonth);
  const [exempted, setExempted] = useState(false);
  const [isReturnTab, setIsReturnTab] = useState(false);

  const title = reportName.includes('report') ? reportName : `${reportName} report`;
  const hasTwoTabs = reportName === 'GSTR-1' || reportName === 'GSTR-2';

  const sections = useMemo<GstSection[]>(() => {
    const partyGst = (b: BillRecord, buy: boolean): string =>
      (buy && b.gstin) ||
      (buy ? suppliers : customers).find((c) => c.name.toLowerCase() === b.cust.toLowerCase())
        ?.gstin ||
      '';

    const glines = (buy: boolean): GstLine[] =>
      (buy ? purchases : sales)
        .filter((b) => (!from || b.date.slice(0, 7) >= from) && (!to || b.date.slice(0, 7) <= to))
        .sort((a, b) => a.date.localeCompare(b.date) || Number(a.no) - Number(b.no))
        .flatMap((b) => {
          const g: Record<number, { tx: number; taxable: number; tax: number }> = {};
          const items = b.items.length
            ? b.items
            : [{ tx: 0, sub: b.total, da: 0, ta: 0, q: 0 }];
          for (const i of items) {
            if (!g[i.tx]) g[i.tx] = { tx: i.tx, taxable: 0, tax: 0 };
            g[i.tx].taxable += i.sub - i.da;
            g[i.tx].tax += i.ta;
          }
          return Object.values(g).map((o) => {
            const [label, rate] = TAX[o.tx] || TAX[0];
            const tax = R(o.tax);
            const [ig, cg, sg] = splitTax(label, tax);
            return {
              b,
              label: o.tx === 0 && exempted ? 'Exempted' : label,
              rate,
              gstin: partyGst(b, buy),
              taxable: R(o.taxable),
              tax,
              ig,
              cg,
              sg,
            };
          });
        });

    const billRows = (l: GstLine[]) =>
      l.map((x) => [
        x.gstin,
        x.b.cust,
        x.b.pre + x.b.no,
        nice(x.b.date),
        x.b.total,
        x.label,
        `${x.rate}%`,
        x.taxable,
        x.ig,
        x.cg,
        x.sg,
        x.b.state && x.b.state !== 'Select state' ? x.b.state : '',
      ]);

    const amt = (l: GstLine[]) => [
      sumKey(l, 'taxable'),
      sumKey(l, 'ig'),
      sumKey(l, 'cg'),
      sumKey(l, 'sg'),
    ];
    const nil = (l: GstLine[]) =>
      l.filter((x) => x.rate === 0 && (x.label === 'Exempted' || x.label.includes('GST@')));
    const txd = (l: GstLine[]) => l.filter((x) => x.rate > 0);
    const inter = (x: GstLine) =>
      x.label[0] === 'I' ||
      Boolean(x.gstin && profile.gstin && x.gstin.slice(0, 2) !== profile.gstin.slice(0, 2));

    const withTotals = (head: string[], rows: Array<Array<string | number>>, sumIdx: number[]) => {
      if (!sumIdx.length || !rows.length) return { title: '', head, rows };
      const totRow = head.map((_, i) =>
        i === 0
          ? 'Totals'
          : sumIdx.includes(i)
            ? R(rows.reduce((a, r) => a + Number(r[i] || 0), 0))
            : '',
      );
      return { title: '', head, rows: [...rows, totRow] };
    };

    if (reportName === 'GSTR-1' || reportName === 'GSTR-2') {
      const rows = isReturnTab ? [] : billRows(glines(reportName === 'GSTR-2'));
      return [withTotals(HEAD, rows, [7, 8, 9, 10])];
    }

    if (reportName === 'GST transaction report') {
      const rows = [false, true].flatMap((buy) =>
        billRows(glines(buy)).map((r) => [buy ? 'Purchase' : 'Sale', ...r]),
      );
      return [{ title: '', head: ['Type', ...HEAD], rows }];
    }

    if (reportName === 'GSTR-3B') {
      const S = glines(false);
      const P = glines(true);
      const H = ['Total taxable value', 'Integrated tax', 'Central tax', 'State/UT tax', 'Cess'];
      const T = ['Integrated tax', 'Central tax', 'State/UT tax', 'Cess'];
      const pos: Record<string, Array<string | number>> = {};
      for (const x of txd(S).filter((l) => l.label[0] === 'I' && !l.gstin)) {
        const k = x.b.state && x.b.state !== 'Select state' ? x.b.state : 'State not selected';
        if (!pos[k]) pos[k] = [k, 0, 0, 0, 0, 0, 0];
        pos[k][1] = R(Number(pos[k][1]) + x.taxable);
        pos[k][2] = R(Number(pos[k][2]) + x.ig);
      }
      const itc = txd(P).filter((x) => x.gstin);
      const noGst = txd(P).filter((x) => !x.gstin);
      const ex = nil(P);
      return [
        {
          title: '1. Outward supplies and inward supplies liable to reverse charge',
          head: ['Nature of supplies', ...H],
          rows: [
            ['(a) Outward taxable supplies (other than zero rated, nil rated and exempted)', ...amt(txd(S)), 0],
            ['(b) Outward taxable supplies (zero rated)', 0, 0, 0, 0, 0],
            ['(c) Other outward supplies (nil rated and exempted)', ...amt(nil(S)), 0],
            ['(d) Inward supplies liable to reverse charge', 0, 0, 0, 0, 0],
            ['(e) Non-GST outward supplies', 0, 0, 0, 0, 0],
          ],
        },
        {
          title: '2. Inter-state supplies to unregistered persons, composition dealers and UIN holders',
          head: [
            'Place of supply',
            'Unregistered: taxable value',
            'Unregistered: IGST',
            'Composition: taxable value',
            'Composition: IGST',
            'UIN: taxable value',
            'UIN: IGST',
          ],
          rows: Object.values(pos).length ? Object.values(pos) : [['-', '-', '-', '-', '-', '-', '-']],
        },
        {
          title: '3. Eligible input tax credit',
          head: ['Details', ...T],
          rows: [
            ['(A) ITC available', '', '', '', ''],
            ['(1) Import of goods', 0, 0, 0, 0],
            ['(2) Import of services', 0, 0, 0, 0],
            ['(3) Inward supplies liable to reverse charge (other than 1 and 2)', 0, 0, 0, 0],
            ['(4) Inward supplies from ISD', 0, 0, 0, 0],
            ['(5) All other ITC', sumKey(itc, 'ig'), sumKey(itc, 'cg'), sumKey(itc, 'sg'), 0],
            ['(D) Ineligible ITC', '', '', '', ''],
            ['(1) As per section 17(5)', 0, 0, 0, 0],
            ['(2) Others', 0, 0, 0, 0],
          ],
          note: noGst.length
            ? `Not counted as ITC: ${M(sumKey(noGst, 'tax'))} tax on purchases with no supplier GSTIN.`
            : undefined,
        },
        {
          title: '4. Exempt, nil-rated and non-GST inward supplies',
          head: ['Nature of supplies', 'Inter-state supplies', 'Intra-state supplies'],
          rows: [
            [
              'From a composition scheme supplier, exempt and nil rated',
              sumKey(ex.filter(inter), 'taxable'),
              sumKey(ex.filter((x) => !inter(x)), 'taxable'),
            ],
            ['Non-GST supply', 0, 0],
          ],
        },
      ];
    }

    if (reportName === 'GSTR-9') {
      const S = glines(false);
      const P = glines(true);
      const H = ['Particulars', 'Taxable value', 'Integrated tax', 'Central tax', 'State/UT tax'];
      const itc = txd(P).filter((x) => x.gstin);
      const hsnGroup = (bills: BillRecord[]) => {
        const g: Record<string, Array<string | number>> = {};
        for (const x of bills) {
          for (const i of x.items) {
            const k = [i.hsn || 'Not entered', i.u, TAX[i.tx]?.[1] ?? 0].join('|');
            if (!g[k]) g[k] = [i.hsn || 'Not entered', i.u, `${TAX[i.tx]?.[1] ?? 0}%`, 0, 0, 0];
            g[k][3] = R(Number(g[k][3]) + i.q);
            g[k][4] = R(Number(g[k][4]) + (i.sub - i.da));
            g[k][5] = R(Number(g[k][5]) + i.ta);
          }
        }
        return Object.values(g);
      };
      return [
        {
          title: '4. Taxable outward supplies',
          head: H,
          rows: [
            ['Supplies to unregistered persons (B2C)', ...amt(txd(S).filter((x) => !x.gstin))],
            ['Supplies to registered persons (B2B)', ...amt(txd(S).filter((x) => x.gstin))],
            ['Total', ...amt(txd(S))],
          ],
        },
        {
          title: '5. Outward supplies on which tax is not payable',
          head: H,
          rows: [['Nil rated and exempted', ...amt(nil(S))]],
        },
        {
          title: '6. ITC availed',
          head: H,
          rows: [['Inward supplies with supplier GSTIN', ...amt(itc)]],
        },
        {
          title: '9. Tax payable and ITC',
          head: ['Head', 'Tax on sales', 'ITC on purchases'],
          rows: [
            ['Integrated tax', sumKey(S, 'ig'), sumKey(itc, 'ig')],
            ['Central tax', sumKey(S, 'cg'), sumKey(itc, 'cg')],
            ['State/UT tax', sumKey(S, 'sg'), sumKey(itc, 'sg')],
            ['Cess', 0, 0],
          ],
        },
        {
          title: '17. HSN summary of outward supplies',
          head: ['HSN / SAC', 'Unit', 'Rate', 'Quantity', 'Taxable value', 'Tax'],
          rows: hsnGroup([...new Set(S.map((x) => x.b))]),
        },
        {
          title: '18. HSN summary of inward supplies',
          head: ['HSN / SAC', 'Unit', 'Rate', 'Quantity', 'Taxable value', 'Tax'],
          rows: hsnGroup([...new Set(P.map((x) => x.b))]),
        },
      ];
    }

    // HSN / SAC summary
    const isSac = reportName === 'SAC report';
    const g: Record<string, Array<string | number>> = {};
    for (const b of sales) {
      const m = b.date.slice(0, 7);
      if ((from && m < from) || (to && m > to)) continue;
      for (const i of b.items) {
        const code = i.hsn || '';
        if (code.startsWith('99') !== isSac) continue;
        const [label, rate] = TAX[i.tx] || TAX[0];
        const k = [code, i.u, rate].join('|');
        if (!g[k]) g[k] = [code || 'Not entered', i.u, `${rate}%`, 0, 0, 0, 0, 0, 0];
        const [ig, cg, sg] = splitTax(label, i.ta);
        [i.q, i.total, i.sub - i.da, ig, cg, sg].forEach((v, j) => {
          g[k][j + 3] = R(Number(g[k][j + 3]) + v);
        });
      }
    }
    return [
      withTotals(
        [isSac ? 'SAC' : 'HSN', 'Unit', 'Rate', 'Quantity', 'Total value', 'Taxable value', 'IGST', 'CGST', 'SGST'],
        Object.values(g),
        [4, 5, 6, 7, 8],
      ),
    ];
  }, [reportName, sales, purchases, customers, suppliers, profile.gstin, from, to, exempted, isReturnTab]);

  const fileName = (ext: string) => `${reportName.replace(/ /g, '-')}_${from}_${to}${ext}`;

  const exportCsv = () => {
    const table = sections.flatMap((c) => [
      ...(c.title ? [[c.title]] : []),
      c.head,
      ...c.rows,
      ...(c.note ? [[c.note]] : []),
      [],
    ]);
    downloadBlob(fileName('.csv'), buildCsvBlob(table));
    onToast('Statement saved');
  };

  const exportJson = () => {
    const payload = {
      report: reportName,
      gstin: profile.gstin || '',
      business: profile.name,
      from,
      to,
      sections: sections.map((c) => ({
        title: c.title,
        rows: c.rows.map((r) => Object.fromEntries(c.head.map((h, i) => [h, r[i]]))),
      })),
    };
    downloadBlob(fileName('.json'), new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    onToast('JSON saved');
  };

  const makePdf = (): Blob | null => {
    const n = sections.reduce((a, c) => a + c.rows.length + 4, 0);
    if (n > 320) {
      onToast('Choose fewer months for PDF, or use Excel.');
      return null;
    }
    const c = document.createElement('canvas');
    const W = 1600;
    c.width = W;
    c.height = Math.max(1131, 180 + n * 30);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, W, c.height);
    x.fillStyle = '#000';
    x.font = 'bold 26px system-ui, sans-serif';
    x.fillText(profile.name + (profile.gstin ? `  GSTIN ${profile.gstin}` : ''), 30, 50);
    x.fillText(`${title}: ${from} to ${to}`, 30, 90);
    let y = 140;
    for (const s of sections) {
      if (s.title) {
        x.fillStyle = '#000';
        x.font = 'bold 19px system-ui, sans-serif';
        x.fillText(s.title, 30, y);
        y += 30;
      }
      const rows = [s.head, ...s.rows];
      const len = s.head.map((_, i) =>
        Math.min(i ? 24 : 60, Math.max(6, ...rows.map((r) => shown(r[i]).length))),
      );
      const u = (W - 60) / len.reduce((a, b) => a + b, 0);
      rows.forEach((r, k) => {
        if (!k) {
          x.fillStyle = '#ddd';
          x.fillRect(30, y - 20, W - 60, 28);
        }
        x.fillStyle = '#000';
        x.font = `${k ? '' : 'bold '}15px system-ui, sans-serif`;
        let px = 36;
        r.forEach((v, i) => {
          x.fillText(shown(v), px, y, len[i] * u - 10);
          px += len[i] * u;
        });
        x.fillStyle = '#bbb';
        x.fillRect(30, y + 8, W - 60, 1);
        y += 30;
      });
      if (s.note) {
        x.fillStyle = '#000';
        x.fillText(s.note, 30, y);
        y += 30;
      }
      y += 30;
    }
    return canvasToPdfBlob(c);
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

      <div className="grid grid-cols-4 gap-1.5 mb-3">
        <button
          type="button"
          onClick={() => {
            const b = makePdf();
            if (b) void shareOrDownload(b, fileName('.pdf'), onToast);
          }}
          className="py-2.5 px-1 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          Send to CA
        </button>
        <button
          type="button"
          onClick={() => {
            const b = makePdf();
            if (b) {
              downloadBlob(fileName('.pdf'), b);
              onToast('PDF saved');
            }
          }}
          className="py-2.5 px-1 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          PDF
        </button>
        <button
          type="button"
          onClick={exportCsv}
          className="py-2.5 px-1 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          CSV
        </button>
        <button
          type="button"
          onClick={exportJson}
          className="py-2.5 px-1 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          JSON
        </button>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">From month</span>
            <input
              type="month"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="field-input"
            />
          </label>
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">To month</span>
            <input
              type="month"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="field-input"
            />
          </label>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--mut)]">
          <input
            type="checkbox"
            checked={exempted}
            onChange={(e) => setExempted(e.target.checked)}
            className="w-4 h-4 accent-[var(--acc)]"
          />
          Consider non-tax transactions as exempted
        </label>
      </div>

      {hasTwoTabs && (
        <div className="flex gap-2 mb-3">
          <button
            type="button"
            onClick={() => setIsReturnTab(false)}
            className={`flex-1 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
              !isReturnTab
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'glass-card text-[var(--mut)]'
            }`}
          >
            {reportName === 'GSTR-2' ? 'Purchase' : 'Sale'}
          </button>
          <button
            type="button"
            onClick={() => setIsReturnTab(true)}
            className={`flex-1 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
              isReturnTab
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'glass-card text-[var(--mut)]'
            }`}
          >
            {reportName === 'GSTR-2' ? 'Purchase return' : 'Sale return'}
          </button>
        </div>
      )}

      <div className="space-y-4">
        {sections.map((sec, idx) => (
          <div key={idx}>
            {sec.title && <p className="font-bold text-sm mb-1.5">{sec.title}</p>}
            <div className="overflow-x-auto bg-[var(--card)] rounded-2xl border border-[var(--line)]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {sec.head.map((h, i) => (
                      <th
                        key={i}
                        className="border border-[var(--line)] px-2 py-2 text-left whitespace-nowrap font-bold bg-[var(--bg)]"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sec.rows.map((r, ri) => (
                    <tr key={ri} className={ri % 2 === 1 ? 'bg-[var(--bg)]/50' : ''}>
                      {r.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`border border-[var(--line)] px-2 py-2 ${
                            ci === 0 ? 'min-w-[150px]' : 'whitespace-nowrap'
                          } ${typeof cell === 'number' ? 'text-right' : 'text-left'}`}
                        >
                          {shown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sec.note && <p className="text-xs text-[var(--mut)] mt-1.5">{sec.note}</p>}
            {sec.rows.length === 0 && (
              <p className="text-sm text-[var(--mut)] py-4 text-center">
                {isReturnTab
                  ? 'Returns are not recorded in this app yet.'
                  : 'No data for these months.'}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
