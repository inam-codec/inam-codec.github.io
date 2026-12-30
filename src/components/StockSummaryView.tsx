import { ArrowLeft, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  UNITS,
  type BillRecord,
  type BusinessProfile,
  type LineItem,
  type ProductItem,
} from '../types/billing';
import {
  buildCsvBlob,
  downloadBlob,
  M,
  N,
  nice,
  R,
  sqty,
  textPdfBlob,
  todayIso,
} from '../lib/format';

interface StockEntry {
  p: ProductItem;
  raw: number;
  u: string;
  qty: number;
  cost: number;
  value: number;
  low: boolean;
  other: number;
}

interface StockSummaryViewProps {
  profile: BusinessProfile;
  products: ProductItem[];
  sales: BillRecord[];
  purchases: BillRecord[];
  onSaveItem: (item: ProductItem) => Promise<void>;
  onDeleteItems: (ids: string[]) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function StockSummaryView({
  profile,
  products,
  sales,
  purchases,
  onSaveItem,
  onDeleteItems,
  onBack,
  onToast,
}: StockSummaryViewProps) {
  const [editing, setEditing] = useState<StockEntry | null>(null);
  const [q, setQ] = useState('');
  const [asOnEnabled, setAsOnEnabled] = useState(false);
  const [asOnDate, setAsOnDate] = useState(todayIso());
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Editor state
  const [edHsn, setEdHsn] = useState('');
  const [edMu, setEdMu] = useState('Pcs');
  const [edIu, setEdIu] = useState('');
  const [edPer, setEdPer] = useState('');
  const [edSu, setEdSu] = useState('Pcs');
  const [edOq, setEdOq] = useState('');
  const [edCp, setEdCp] = useState('');
  const [edMin, setEdMin] = useState('');
  const [edCat, setEdCat] = useState('');
  const [edOff, setEdOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteEdit, setConfirmDeleteEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);

  const cats = useMemo(
    () => [...new Set(products.map((p) => p.cat).filter(Boolean))].sort(),
    [products],
  );

  const entries = useMemo<StockEntry[]>(() => {
    const upto = asOnEnabled ? asOnDate : '';
    const pick = (bills: BillRecord[], name: string): LineItem[] =>
      bills
        .filter((b) => !upto || b.date <= upto)
        .sort((a, b) => a.date.localeCompare(b.date))
        .flatMap((b) => b.items)
        .filter((i) => i.name.toLowerCase() === name);

    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q.toLowerCase()) &&
          (!catFilter || p.cat === catFilter) &&
          (!statusFilter || (statusFilter === 'i') === Boolean(p.off)),
      )
      .map((p) => {
        const n = p.name.toLowerCase();
        const inn = pick(purchases, n);
        const out = pick(sales, n);
        const last = inn[inn.length - 1];
        const u = p.su || (p.per ? p.mu : last?.u || p.u) || 'Pcs';
        const f = (i: LineItem) => {
          if (i.u === u) return 1;
          const per = N(i.per || p.per);
          const mu = i.mu || p.mu;
          const iu = i.iu || p.iu;
          if (per && i.u === iu && u === mu) return 1 / per;
          if (per && i.u === mu && u === iu) return per;
          return 0;
        };
        const sum = (l: LineItem[]) => l.reduce((a, i) => a + i.q * f(i), 0);
        const raw = N(p.oq) + sum(inn) - sum(out);
        const qty = Math.round(raw * 1e4) / 1e4;
        const same = inn.filter(f).at(-1);
        const cost =
          p.cp !== '' ? N(p.cp) : same ? (same.base - same.da / same.q) / f(same) : 0;
        return {
          p,
          raw,
          u,
          qty,
          cost: R(cost),
          value: R(Math.max(raw, 0) * cost),
          low: qty <= N(p.min),
          other: [...inn, ...out].filter((i) => !f(i)).length,
        };
      })
      .filter((x) => !stockFilter || (stockFilter === 'low' ? x.low : x.qty > 0))
      .sort((a, b) => a.p.name.localeCompare(b.p.name));
  }, [products, sales, purchases, q, asOnEnabled, asOnDate, catFilter, stockFilter, statusFilter]);

  const openEditor = (x: StockEntry) => {
    setEditing(x);
    setEdHsn(x.p.hsn || '');
    setEdMu(x.p.mu || x.u);
    setEdIu(x.p.iu || '');
    setEdPer(x.p.per ? String(x.p.per) : '');
    setEdSu(x.u);
    setEdOq(x.p.oq || '');
    setEdCp(x.p.cp || '');
    setEdMin(x.p.min || '');
    setEdCat(x.p.cat || '');
    setEdOff(Boolean(x.p.off));
    setConfirmDeleteEdit(false);
    setConfirmDeleteId(null);
  };

  const toggleSelect = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id],
    );
  };

  const handleBulkDelete = async () => {
    if (busyDelete || selectedIds.length === 0) return;
    if (!confirmBulkDelete) {
      setConfirmBulkDelete(true);
      return;
    }
    setBusyDelete(true);
    try {
      await onDeleteItems(selectedIds);
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      setSelectMode(false);
    } finally {
      setBusyDelete(false);
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await onSaveItem({
        ...editing.p,
        mu: edMu,
        iu: edIu,
        per: edIu ? N(edPer) : 0,
        hsn: edHsn.trim(),
        su: edSu,
        oq: edOq.trim(),
        cp: edCp.trim(),
        min: edMin.trim(),
        cat: edCat.trim(),
        off: edOff,
      });
      setEditing(null);
      onToast('Item saved');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <section className="pb-12 anim-rise">
        <div className="flex items-center gap-3 mb-4">
          <button
            type="button"
            onClick={() => setEditing(null)}
            aria-label="Back"
            className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-xl font-bold truncate">{editing.p.name}</h2>
        </div>

        <div className="glass-card rounded-[22px] p-4 space-y-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">HSN / SAC</span>
            <input
              inputMode="numeric"
              value={edHsn}
              onChange={(e) => setEdHsn(e.target.value)}
              className="field-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Main unit</span>
              <select
                value={edMu}
                onChange={(e) => setEdMu(e.target.value)}
                className="field-input"
              >
                {UNITS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Inner unit</span>
              <select
                value={edIu}
                onChange={(e) => setEdIu(e.target.value)}
                className="field-input"
              >
                <option value="">None</option>
                {UNITS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Inner units in one main unit (e.g. 192)
            </span>
            <input
              inputMode="decimal"
              value={edPer}
              onChange={(e) => setEdPer(e.target.value)}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Stock unit</span>
            <select
              value={edSu}
              onChange={(e) => setEdSu(e.target.value)}
              className="field-input"
            >
              {UNITS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Opening quantity
            </span>
            <input
              inputMode="decimal"
              value={edOq}
              onChange={(e) => setEdOq(e.target.value)}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Cost per unit, without tax (blank = last purchase rate)
            </span>
            <input
              inputMode="decimal"
              value={edCp}
              onChange={(e) => setEdCp(e.target.value)}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Low stock at or below
            </span>
            <input
              inputMode="decimal"
              value={edMin}
              onChange={(e) => setEdMin(e.target.value)}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Category</span>
            <input
              value={edCat}
              onChange={(e) => setEdCat(e.target.value)}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Status</span>
            <select
              value={edOff ? '1' : ''}
              onChange={(e) => setEdOff(e.target.value === '1')}
              className="field-input"
            >
              <option value="">Active</option>
              <option value="1">Inactive</option>
            </select>
          </label>
          <button
            type="button"
            disabled={saving || busyDelete}
            onClick={() => void handleSave()}
            className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save item'}
          </button>
          <button
            type="button"
            disabled={saving || busyDelete}
            onClick={async () => {
              if (!confirmDeleteEdit) {
                setConfirmDeleteEdit(true);
                return;
              }
              setBusyDelete(true);
              try {
                await onDeleteItems([editing.p.id]);
                setEditing(null);
                setConfirmDeleteEdit(false);
              } finally {
                setBusyDelete(false);
              }
            }}
            className="w-full py-3 rounded-full text-sm font-semibold border border-[var(--err)] text-[var(--err)] bg-[var(--card)] cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Trash2 className="w-4 h-4" />
            {confirmDeleteEdit ? 'Tap again to delete item' : 'Delete item'}
          </button>
          <p className="text-[11px] text-[var(--mut)] text-center">
            Deleting removes it from your items list. Existing bills won&apos;t change.
          </p>
        </div>
      </section>
    );
  }

  const totalValue = R(entries.reduce((a, x) => a + x.value, 0));
  const lowCount = entries.filter((x) => x.low).length;

  const exportCsv = () => {
    downloadBlob(
      'stock-summary.csv',
      buildCsvBlob([
        ['Item', 'Category', 'Quantity', 'Unit', 'Cost per unit', 'Stock value'],
        ...entries.map((x) => [x.p.name, x.p.cat || '', x.qty, x.u, x.cost, x.value]),
      ]),
    );
    onToast('Stock summary saved');
  };

  const exportPdf = () => {
    if (entries.length > 400) return onToast('Filter the list for PDF, or use Excel.');
    const blob = textPdfBlob(
      profile.name,
      `Stock summary as on ${nice(asOnEnabled ? asOnDate : todayIso())}`,
      [
        ...entries.map(
          (x) => `${x.p.name}   Qty ${sqty(x.p, x.u, x.qty, x.raw)}   Value ${M(x.value)}`,
        ),
        '',
        `Total stock value: ${M(totalValue)}`,
      ],
    );
    downloadBlob('stock-summary.pdf', blob);
    onToast('Stock summary saved');
  };

  return (
    <section className={`${selectMode ? 'pb-24' : 'pb-12'} anim-rise`}>
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold flex-1 truncate">Stock summary</h2>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelectedIds([]);
              setConfirmBulkDelete(false);
              setConfirmDeleteId(null);
            }}
            className="px-3.5 py-2 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
          >
            {selectMode ? 'Done' : 'Select'}
          </button>
        )}
      </div>

      {selectMode && entries.length > 0 && (
        <div className="flex items-center justify-between gap-2 mb-3">
          <button
            type="button"
            onClick={() => {
              setConfirmBulkDelete(false);
              const visibleIds = entries.map((x) => x.p.id);
              const allSelected = visibleIds.every((id) => selectedIds.includes(id));
              setSelectedIds(allSelected ? [] : visibleIds);
            }}
            className="text-xs font-semibold text-[var(--acc)] cursor-pointer"
          >
            {entries.every((x) => selectedIds.includes(x.p.id)) ? 'Clear all' : 'Select all'}
          </button>
          <span className="text-xs text-[var(--mut)]">{selectedIds.length} selected</span>
        </div>
      )}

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

      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search item"
        aria-label="Search item"
        className="field-input mb-3"
      />

      <div className="glass-card rounded-[22px] p-4 space-y-2.5 mb-3">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={asOnEnabled}
            onChange={(e) => setAsOnEnabled(e.target.checked)}
            className="w-4 h-4 accent-[var(--acc)]"
          />
          Show stock as on date
        </label>
        <input
          type="date"
          value={asOnDate}
          onChange={(e) => setAsOnDate(e.target.value)}
          className="field-input"
        />
      </div>

      <details className="glass-card rounded-[22px] p-4 mb-3">
        <summary className="font-semibold text-sm cursor-pointer">
          Filters: Category {catFilter || 'All'}, Stock{' '}
          {stockFilter === 'low' ? 'Low stock' : stockFilter === 'in' ? 'In stock' : 'All'}, Status{' '}
          {statusFilter === 'a' ? 'Active' : statusFilter === 'i' ? 'Inactive' : 'All'}
        </summary>
        <div className="space-y-2.5 mt-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Item category
            </span>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="field-input"
            >
              <option value="">All</option>
              {cats.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Stock</span>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value)}
              className="field-input"
            >
              <option value="">All</option>
              <option value="in">In stock</option>
              <option value="low">Low stock</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Status</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="field-input"
            >
              <option value="">All</option>
              <option value="a">Active</option>
              <option value="i">Inactive</option>
            </select>
          </label>
        </div>
      </details>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">No. of items</div>
          <div className="font-bold text-base">{entries.length}</div>
        </div>
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">Low stock items</div>
          <div className="font-bold text-base text-[var(--err)]">{lowCount}</div>
        </div>
        <div className="glass-card rounded-[18px] p-3">
          <div className="text-[11px] text-[var(--mut)]">Stock value</div>
          <div className="font-bold text-sm break-words">{M(totalValue)}</div>
        </div>
      </div>

      <div className="space-y-2.5">
        {entries.map((x) => {
          const isSelected = selectedIds.includes(x.p.id);
          const armed = confirmDeleteId === x.p.id;
          return (
            <div
              key={x.p.id}
              onClick={() => (selectMode ? toggleSelect(x.p.id) : openEditor(x))}
              className={`glass-card rounded-[22px] p-4 cursor-pointer ${
                selectMode && isSelected ? 'ring-2 ring-[var(--err)]' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                {selectMode && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(x.p.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select ${x.p.name}`}
                    className="w-4 h-4 mt-0.5 accent-[var(--err)] shrink-0 cursor-pointer"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-bold text-sm truncate">{x.p.name}</span>
                    {x.p.cat && (
                      <span className="text-xs text-[var(--mut)] shrink-0">{x.p.cat}</span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--mut)] mt-1">
                    Stock value: {M(x.value)} • Stock qty: {sqty(x.p, x.u, x.qty, x.raw)}
                  </div>
                  {x.other > 0 && (
                    <div className="text-[11px] text-[var(--err)] mt-0.5">
                      {x.other} bill line(s) in another unit not counted
                    </div>
                  )}
                </div>
                {!selectMode && (
                  <button
                    type="button"
                    disabled={busyDelete}
                    aria-label={`Delete ${x.p.name}`}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!armed) {
                        setConfirmDeleteId(x.p.id);
                        return;
                      }
                      setBusyDelete(true);
                      try {
                        setConfirmDeleteId(null);
                        await onDeleteItems([x.p.id]);
                      } finally {
                        setBusyDelete(false);
                      }
                    }}
                    className={`shrink-0 px-2.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer flex items-center gap-1 disabled:opacity-60 ${
                      armed
                        ? 'border-[var(--err)] bg-[var(--err)] text-white'
                        : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {armed && <span>Confirm</span>}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {entries.length === 0 && (
          <p className="text-sm text-[var(--mut)] text-center py-6">
            No items found. Items appear after you add them to a bill.
          </p>
        )}
      </div>

      {selectMode && (
        <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
          <div className="max-w-[480px] mx-auto">
            <button
              type="button"
              disabled={busyDelete || selectedIds.length === 0}
              onClick={() => void handleBulkDelete()}
              className="w-full py-3 rounded-full font-bold bg-[var(--err)] text-white cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {selectedIds.length === 0
                ? 'Select items to delete'
                : confirmBulkDelete
                  ? `Tap again to delete (${selectedIds.length})`
                  : `Delete selected (${selectedIds.length})`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
