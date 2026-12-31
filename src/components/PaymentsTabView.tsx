import { ArrowUpDown, ChevronRight, FileText, Search } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import {
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type LedgerPaymentEntry,
} from '../types/billing';
import { N, nice, R, rs } from '../lib/format';
import { buildLatestPartyReceipt, shareMessageWithReceiptPhoto } from '../lib/shareWithReceipt';

interface PaymentsTabViewProps {
  profile: BusinessProfile;
  sales: BillRecord[];
  customers: Customer[];
  ledgerPayments: LedgerPaymentEntry[];
  onOpenStatement: (customerName?: string) => void;
  onOpenPartyLedger: (customerName: string) => void;
  onToast: (msg: string) => void;
}

type DueFilter = 'all' | 'due' | 'settled';
type SortMode = 'recent' | 'highest' | 'name';

interface CustomerDueRow {
  key: string;
  name: string;
  phone: string;
  initials: string;
  due: number;
  lastDate: string;
  lastTs: number;
  billCount: number;
}

const SORT_CYCLE: ReadonlyArray<{ mode: SortMode; label: string }> = [
  { mode: 'recent', label: 'Recent' },
  { mode: 'highest', label: 'Highest' },
  { mode: 'name', label: 'A–Z' },
];

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function relativeTimeLabel(lastDate: string, lastTs: number): string {
  const nowMs = Date.now();
  if (lastTs > 0) {
    const diffMs = Math.max(0, nowMs - lastTs);
    const hours = Math.floor(diffMs / 36e5);
    if (hours < 1) return 'Just now';
    if (hours < 48) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days <= 30) return `${days}d ago`;
  }
  if (!lastDate) return 'No bills yet';
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const parsed = new Date(`${lastDate}T00:00:00`).getTime();
  if (Number.isFinite(parsed)) {
    const days = Math.round((todayStart - parsed) / 864e5);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days > 1 && days <= 30) return `${days}d ago`;
  }
  return nice(lastDate);
}

export const PaymentsTabView = memo(function PaymentsTabView({
  profile,
  sales,
  customers,
  ledgerPayments,
  onOpenStatement,
  onOpenPartyLedger,
  onToast,
}: PaymentsTabViewProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [dueFilter, setDueFilter] = useState<DueFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  const rows = useMemo<CustomerDueRow[]>(() => {
    const map = new Map<string, { name: string; phone: string; bills: BillRecord[] }>();

    for (const c of customers) {
      const cleanName = c.name.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      map.set(key, { name: cleanName, phone: c.phone || '', bills: [] });
    }

    for (const s of sales) {
      const cleanName = s.cust.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const entry = map.get(key);
      if (entry) {
        entry.bills.push(s);
        if (!entry.phone && s.cph) entry.phone = s.cph;
      } else {
        map.set(key, { name: cleanName, phone: s.cph || '', bills: [s] });
      }
    }

    const standaloneByCust = new Map<string, number>();
    for (const lp of ledgerPayments) {
      if (!lp.standalone) continue;
      const key = lp.customerName.trim().toLowerCase();
      if (!key) continue;
      standaloneByCust.set(key, R((standaloneByCust.get(key) || 0) + lp.amount));
    }

    const result: CustomerDueRow[] = [];
    for (const [key, entry] of map.entries()) {
      const sorted = [...entry.bills].sort(
        (a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no),
      );
      const billDue =
        sorted.length > 0 ? R(sorted.reduce((a, s) => a + s.due, N(sorted[0]?.prev))) : 0;
      const standalonePaid = standaloneByCust.get(key) || 0;
      const due = R(Math.max(0, billDue - standalonePaid));
      const latest = sorted[sorted.length - 1];
      let lastTs = 0;
      for (const b of sorted) {
        const ms = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
        if (ms > lastTs) lastTs = ms;
      }
      result.push({
        key,
        name: entry.name,
        phone: entry.phone,
        initials: getInitials(entry.name),
        due: due > 0 ? due : 0,
        lastDate: latest?.date || '',
        lastTs,
        billCount: sorted.length,
      });
    }
    return result;
  }, [customers, sales, ledgerPayments]);

  const totalDue = useMemo(() => R(rows.reduce((a, r) => a + r.due, 0)), [rows]);
  const dueCount = useMemo(() => rows.filter((r) => r.due > 0).length, [rows]);
  const settledCount = rows.length - dueCount;

  const filteredRows = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (dueFilter === 'due' && r.due <= 0) return false;
      if (dueFilter === 'settled' && r.due > 0) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.phone.toLowerCase().includes(q);
    });

    list.sort((a, b) => {
      if (sortMode === 'highest') return b.due - a.due || a.name.localeCompare(b.name);
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      if (b.lastDate !== a.lastDate) return b.lastDate.localeCompare(a.lastDate);
      if (b.lastTs !== a.lastTs) return b.lastTs - a.lastTs;
      return b.due - a.due || a.name.localeCompare(b.name);
    });
    return list;
  }, [rows, deferredQuery, dueFilter, sortMode]);

  const sortIdx = SORT_CYCLE.findIndex((s) => s.mode === sortMode);
  const currentSortLabel = SORT_CYCLE[sortIdx]?.label || 'Recent';
  const cycleSort = () => {
    const next = SORT_CYCLE[(sortIdx + 1) % SORT_CYCLE.length];
    setSortMode(next.mode);
  };

  const handleRemind = async (row: CustomerDueRow) => {
    const business = profile.name || 'Our Store';
    const isSettled = row.due <= 0;
    const message = isSettled
      ? `Hi ${row.name}, thank you! All your bills with ${business} are fully paid and your balance is cleared. We appreciate your business!`
      : `Hi ${row.name}, a gentle reminder that ${rs(row.due)} is pending with ${business}. Please arrange the payment at your convenience. Thank you!`;
    const latestReceipt = buildLatestPartyReceipt({
      partyName: row.name,
      partyPhone: row.phone,
      profile,
      sales,
      ledgerPayments,
    });
    await shareMessageWithReceiptPhoto({
      title: isSettled
        ? `All bills paid — ${row.name}`
        : `Payment reminder — ${row.name}`,
      message,
      receipt: latestReceipt,
      onToast,
      copiedToast: isSettled
        ? `Paid confirmation copied for ${row.name}`
        : `Reminder copied for ${row.name}`,
      fallbackToast: isSettled
        ? `${row.name}: all bills are paid`
        : `Due for ${row.name}: ${rs(row.due)}`,
    });
  };

  const filterIndex = dueFilter === 'all' ? 0 : dueFilter === 'due' ? 1 : 2;

  return (
    <div className="pay-ui anim-rise space-y-4 text-[var(--ink)]">
      {/* Glossy White Hero Sheet with Luminous Golden/Green Morphic Balance Card */}
      <div className="ldg-white-card rounded-[26px] p-4 space-y-3.5">
        <div
          className={`rounded-[20px] px-4 py-3.5 ${
            totalDue > 0 ? 'ldg-morph-gold' : 'ldg-morph-green'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div
                className="text-xs font-semibold opacity-85"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {totalDue > 0 ? 'Total receivable' : 'All accounts'}
              </div>
              <div
                className="pay-mono text-[30px] font-bold tracking-tight leading-tight mt-0.5 break-words anim-pop"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {totalDue > 0 ? rs(totalDue) : 'Settled'}
              </div>
            </div>
            <div className="text-right shrink-0 pt-0.5">
              <div
                className="text-[11px] font-semibold opacity-80"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                Accounts
              </div>
              <div
                className="pay-mono text-lg font-bold leading-tight mt-0.5"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {rows.length}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-[color-mix(in_srgb,var(--ink)_10%,transparent)] text-xs font-bold">
            <span style={{ color: dueCount > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}>
              {dueCount} pending
            </span>
            <span aria-hidden="true" className="text-[var(--ink)] opacity-35">
              ·
            </span>
            <span style={{ color: 'var(--ldg-pay)' }}>{settledCount} settled</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenStatement()}
          className="ldg-white-pill w-full h-11 px-4 rounded-[14px] flex items-center justify-between text-[13px] font-bold text-[var(--ink)] cursor-pointer active:scale-[0.98] transition-transform duration-100"
        >
          <span className="inline-flex items-center gap-2">
            <FileText className="w-4 h-4" />
            View Reports
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--mut)]" />
        </button>
      </div>

      {/* Glossy Search + Sort row */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--mut)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer or phone"
            aria-label="Search customer dues"
            className="ldg-white-pill w-full h-[46px] pl-10 pr-3 rounded-[16px] text-[13.5px] font-medium text-[var(--ink)] placeholder:text-[var(--mut)] focus:outline-none focus:border-[var(--ldg-bill)] transition-colors duration-150"
          />
        </div>
        <button
          type="button"
          onClick={cycleSort}
          aria-label={`Sort order: ${currentSortLabel}. Tap to change.`}
          className="ldg-white-pill h-[46px] px-3.5 rounded-[16px] text-xs font-bold text-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-transform duration-100 whitespace-nowrap"
        >
          <ArrowUpDown
            className="w-3.5 h-3.5"
            style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
          />
          {currentSortLabel}
        </button>
      </div>

      {/* Glossy Sliding Segmented Filter Control (All / Pending / Settled) */}
      <div className="ldg-white-pill relative grid grid-cols-3 p-1 rounded-[16px]">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-1 bottom-1 left-1 rounded-[12px] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            dueFilter === 'due'
              ? 'ldg-morph-gold'
              : dueFilter === 'settled'
                ? 'ldg-morph-green'
                : 'ldg-white-pill'
          }`}
          style={{
            position: 'absolute',
            width: 'calc((100% - 8px) / 3)',
            transform: `translate3d(${filterIndex * 100}%, 0, 0)`,
          }}
        />
        {(
          [
            ['all', `All (${rows.length})`],
            ['due', `Pending (${dueCount})`],
            ['settled', `Settled (${settledCount})`],
          ] as const
        ).map(([val, label]) => {
          const active = dueFilter === val;
          return (
            <button
              key={val}
              type="button"
              onClick={() => setDueFilter(val)}
              className="relative z-10 h-9 w-full min-w-0 px-1 rounded-[12px] text-xs font-bold cursor-pointer transition-colors duration-150 whitespace-nowrap truncate"
              style={{
                color: active
                  ? val === 'due'
                    ? 'var(--ldg-bill)'
                    : val === 'settled'
                      ? 'var(--ldg-pay)'
                      : 'var(--ink)'
                  : 'var(--mut)',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Glossy Column Labels + Customer Cards */}
      <div>
        {filteredRows.length > 0 && (
          <div className="flex items-center justify-between px-4 pb-2 pt-0.5 text-[11px] font-semibold text-[var(--mut)] leading-none">
            <span>Customer</span>
            <span>Balance due</span>
          </div>
        )}

        {/* Individual Glossy Rounded-Rectangle Customer Cards */}
        <div className="space-y-2.5">
        {filteredRows.map((row, idx) => {
          const hasDue = row.due > 0;
          const delayMs = Math.min(idx * 10, 60);
          const metaText = [
            row.lastDate ? relativeTimeLabel(row.lastDate, row.lastTs) : row.phone || 'No bills',
            row.billCount > 0 ? `${row.billCount} ${row.billCount === 1 ? 'bill' : 'bills'}` : '',
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <div
              key={row.key}
              onClick={() => onOpenPartyLedger(row.name)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenPartyLedger(row.name);
                }
              }}
              style={{ animationDelay: `${delayMs}ms` }}
              className={`ldg-white-pill list-row-opt anim-rise rounded-[20px] border overflow-hidden cursor-pointer active:scale-[0.985] transition-transform duration-100 ${
                hasDue ? 'ldg-row-gold' : 'ldg-row-green'
              }`}
            >
              <div className="grid grid-cols-[1fr_118px] items-stretch min-h-[72px]">
                {/* Left: Morphic Avatar + Name + Meta */}
                <div className="pl-3.5 pr-2.5 py-3 flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-[14px] grid place-items-center text-xs font-bold shrink-0 ${
                      hasDue ? 'ldg-morph-gold' : 'ldg-morph-green'
                    }`}
                    style={{ color: hasDue ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
                  >
                    {row.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-bold text-[var(--ink)] leading-snug truncate">
                      {row.name}
                    </div>
                    <div className="text-[11.5px] font-medium text-[var(--mut)] mt-0.5 truncate">
                      {metaText}
                    </div>
                  </div>
                </div>

                {/* Right: Glossy Golden/Green Morphic Balance Zone + Action */}
                <div
                  className={`pl-2.5 pr-3.5 py-2.5 flex flex-col items-end justify-center gap-1 border-l border-[color-mix(in_srgb,var(--line)_55%,transparent)] text-right ${
                    hasDue ? 'ldg-morph-gold-zone' : 'ldg-morph-green-zone'
                  }`}
                >
                  <div
                    className="pay-mono text-[14px] font-bold leading-tight break-words"
                    style={{ color: hasDue ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
                  >
                    {hasDue ? rs(row.due) : 'Settled'}
                  </div>
                  {hasDue ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemind(row);
                      }}
                      className="ldg-morph-bill-btn inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-[10px] text-[10.5px] font-bold cursor-pointer active:scale-95 transition-transform duration-100 whitespace-nowrap"
                    >
                      Remind
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  ) : row.billCount > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemind(row);
                      }}
                      className="ldg-morph-receipt-btn inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-[10px] text-[10.5px] font-bold cursor-pointer active:scale-95 transition-transform duration-100 whitespace-nowrap"
                    >
                      Paid note
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  ) : (
                    <span
                      className="text-[10.5px] font-bold opacity-80"
                      style={{ color: 'var(--ldg-pay)' }}
                    >
                      All clear
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {filteredRows.length === 0 && (
        <div className="ldg-white-pill rounded-[20px] py-10 px-5 text-center text-[13.5px] font-medium text-[var(--mut)]">
          {rows.length === 0
            ? 'No customers yet. Add a sale or party to see dues here.'
            : 'No matching customers found.'}
        </div>
      )}
    </div>
  );
});
