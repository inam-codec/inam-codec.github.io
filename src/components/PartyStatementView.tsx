import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BillRecord, BusinessProfile, Customer } from '../types/billing';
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
  initialParty?: string;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function PartyStatementView({
  profile,
  customers,
  sales,
  initialParty = '',
  onBack,
  onToast,
}: PartyStatementViewProps) {
  const [period, setPeriod] = useState('m');
  const [initFrom, initTo] = computeDateRange('m');
  const [from, setFrom] = useState(initFrom);
  const [to, setTo] = useState(initTo);
  const [party, setParty] = useState(initialParty);
  const [showSug, setShowSug] = useState(false);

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

  const data = useMemo(() => {
    const target = party.trim().toLowerCase();
    if (!target) return null;
    const list = sales
      .filter((s) => s.cust.toLowerCase() === target)
      .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no));
    if (list.length === 0 && !customers.some((c) => c.name.toLowerCase() === target)) return null;

    const prevInit = N(list[0]?.prev);
    let bal = R(
      list.filter((s) => s.date < from).reduce((a, s) => a + s.due, prevInit),
    );
    let total = 0;
    const rows: Array<[string, string, number | '', number]> = [['Opening balance', from, '', bal]];
    for (const s of list.filter((x) => x.date >= from && x.date <= to)) {
      bal = R(bal + s.due);
      total += s.total;
      rows.push([`Sale ${s.pre}${s.no}`, s.date, s.total, bal]);
    }
    const displayName =
      customers.find((c) => c.name.toLowerCase() === target)?.name ||
      list[0]?.cust ||
      party.trim();
    return { name: displayName, rows, total: R(total), bal };
  }, [customers, sales, party, from, to]);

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
        <h2 className="text-xl font-bold flex-1 truncate">Party statement</h2>
      </div>

      <div className="flex gap-2 mb-3">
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
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Select party</span>
          <input
            value={party}
            placeholder="Search or select party"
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
          <div className="flex flex-col gap-1">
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

      {!data ? (
        <p className="text-sm text-[var(--mut)] text-center py-6">
          Select a party to view statement.
        </p>
      ) : (
        <div className="space-y-3">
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
    </section>
  );
}
