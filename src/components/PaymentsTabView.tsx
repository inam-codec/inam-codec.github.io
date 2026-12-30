import { ArrowUpDown, ChevronRight, FileText, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type LedgerPaymentEntry,
} from '../types/billing';
import { N, nice, R, rs } from '../lib/format';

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
  avatarTone: number;
}

const AVATAR_TONES = ['pay-av-0', 'pay-av-1', 'pay-av-2', 'pay-av-3', 'pay-av-4'];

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

function nameTone(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h) % AVATAR_TONES.length;
}

export function PaymentsTabView({
  profile,
  sales,
  customers,
  ledgerPayments,
  onOpenStatement,
  onOpenPartyLedger,
  onToast,
}: PaymentsTabViewProps) {
  const [query, setQuery] = useState('');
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
        avatarTone: nameTone(entry.name),
      });
    }
    return result;
  }, [customers, sales, ledgerPayments]);

  const totalDue = useMemo(() => R(rows.reduce((a, r) => a + r.due, 0)), [rows]);
  const dueCount = useMemo(() => rows.filter((r) => r.due > 0).length, [rows]);
  const settledCount = rows.length - dueCount;

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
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
  }, [rows, query, dueFilter, sortMode]);

  const sortIdx = SORT_CYCLE.findIndex((s) => s.mode === sortMode);
  const currentSortLabel = SORT_CYCLE[sortIdx]?.label || 'Recent';
  const cycleSort = () => {
    const next = SORT_CYCLE[(sortIdx + 1) % SORT_CYCLE.length];
    setSortMode(next.mode);
  };

  const handleRemind = async (row: CustomerDueRow) => {
    const business = profile.name || 'Our Store';
    const message = `Hi ${row.name}, a gentle reminder that ${rs(row.due)} is pending with ${business}. Please arrange the payment at your convenience. Thank you!`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: `Payment reminder — ${row.name}`, text: message });
        return;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(message);
      onToast(`Reminder copied for ${row.name}`);
    } catch {
      onToast(`Due for ${row.name}: ${rs(row.due)}`);
    }
  };

  const filterIndex = dueFilter === 'all' ? 0 : dueFilter === 'due' ? 1 : 2;

  return (
    <div className="pay-ui anim-rise space-y-3.5 text-[var(--pay-ink)]">
      {/* Hero Receivable Bar matching Home's main bar */}
      <div className="stat-hero rounded-[22px] overflow-hidden">
        <div className="px-4 pt-4 pb-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--mut)]">Total receivable</div>
              <div className="pay-mono text-3xl font-bold tracking-tight leading-tight mt-1 text-[var(--ink)] break-words anim-pop">
                {rs(totalDue)}
              </div>
            </div>
            <div className="text-right shrink-0 pt-0.5">
              <div className="text-[11px] font-medium text-[var(--mut)]">Accounts</div>
              <div className="pay-mono text-lg font-bold text-[var(--ink)] leading-tight mt-0.5">
                {rows.length}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-2.5 text-xs font-semibold">
            <span className={dueCount > 0 ? 'text-[var(--err)]' : 'text-[var(--ok)]'}>
              {dueCount} pending
            </span>
            <span aria-hidden="true" className="text-[var(--mut)] opacity-60">
              ·
            </span>
            <span className="text-[var(--ok)]">{settledCount} settled</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenStatement()}
          className="w-full px-4 py-2.5 border-t border-[color-mix(in_srgb,var(--ink)_9%,transparent)] bg-[color-mix(in_srgb,var(--card)_45%,transparent)] flex items-center justify-between text-[13px] font-bold text-[var(--acc)] cursor-pointer active:opacity-75 transition-opacity duration-100"
        >
          <span className="inline-flex items-center gap-2">
            <FileText className="w-4 h-4" />
            View Reports
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Search + Sort row */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--pay-mut)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer or phone"
            aria-label="Search customer dues"
            className="w-full h-[44px] pl-10 pr-3 rounded-[14px] text-[13.5px] font-medium bg-[var(--pay-card)] text-[var(--pay-ink)] border border-[var(--pay-line)] placeholder:text-[var(--pay-mut)] focus:outline-none focus:border-[var(--pay-accent)] transition-colors duration-150"
          />
        </div>
        <button
          type="button"
          onClick={cycleSort}
          aria-label={`Sort order: ${currentSortLabel}. Tap to change.`}
          className="h-[44px] px-3.5 rounded-[14px] bg-[var(--pay-card)] border border-[var(--pay-line)] text-xs font-semibold text-[var(--pay-ink)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-transform duration-100 whitespace-nowrap"
        >
          <ArrowUpDown className="w-3.5 h-3.5 text-[var(--pay-accent)]" />
          {currentSortLabel}
        </button>
      </div>

      {/* Sliding Segmented Filter Control (All / Pending / Settled) */}
      <div className="relative grid grid-cols-3 p-1 rounded-[14px] bg-[var(--pay-surface)] border border-[var(--pay-line)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[10px] bg-[var(--pay-card)] shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={{ transform: `translate3d(${filterIndex * 100}%, 0, 0)` }}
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
              className={`relative z-10 h-9 rounded-[10px] text-xs font-semibold cursor-pointer transition-colors duration-150 whitespace-nowrap ${
                active ? 'text-[var(--pay-ink)]' : 'text-[var(--pay-mut)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Aligned Ledger List */}
      <div className="pay-card rounded-[20px] overflow-hidden">
        {/* Clean column header */}
        {filteredRows.length > 0 && (
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--pay-line)] text-[11px] font-semibold text-[var(--pay-mut)]">
            <span>Customer</span>
            <span>Balance due</span>
          </div>
        )}

        <div className="divide-y divide-[var(--pay-line)]">
          {filteredRows.map((row, idx) => {
            const hasDue = row.due > 0;
            const delayMs = Math.min(idx * 16, 110);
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
                className="list-row-opt anim-rise flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer active:bg-[var(--pay-surface)] transition-colors duration-100"
              >
                {/* Left: Avatar + Name + Meta */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-10 h-10 rounded-[12px] grid place-items-center text-xs font-bold shrink-0 ${
                      hasDue
                        ? AVATAR_TONES[row.avatarTone]
                        : 'bg-[var(--pay-surface)] text-[var(--pay-mut)]'
                    }`}
                  >
                    {row.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-bold text-[var(--pay-ink)] leading-snug truncate">
                      {row.name}
                    </div>
                    <div className="text-xs font-medium text-[var(--pay-mut)] mt-0.5 truncate">
                      {metaText}
                    </div>
                  </div>
                </div>

                {/* Right: Perfectly aligned tabular rupee balance + action */}
                <div className="flex flex-col items-end justify-center shrink-0 text-right">
                  <div
                    className={`pay-mono text-[14.5px] font-bold leading-snug ${
                      hasDue ? 'text-[var(--pay-due)]' : 'text-[var(--pay-ok)]'
                    }`}
                  >
                    {rs(row.due)}
                  </div>
                  {hasDue ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemind(row);
                      }}
                      className="mt-0.5 inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[var(--pay-accent)] cursor-pointer active:opacity-65 transition-opacity duration-100"
                    >
                      Remind
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <span className="mt-0.5 text-[11px] font-medium text-[var(--pay-mut)]">
                      Settled
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {filteredRows.length === 0 && (
          <div className="py-12 px-4 text-center text-[13.5px] font-medium text-[var(--pay-mut)]">
            {rows.length === 0
              ? 'No customers yet. Add a sale or party to see dues here.'
              : 'No matching customers found.'}
          </div>
        )}
      </div>
    </div>
  );
}
