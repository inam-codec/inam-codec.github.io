import { ArrowLeft, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  TAX,
  UNITS,
  type BillRecord,
  type LineItem,
  type ProductItem,
} from '../types/billing';
import { eqUnit, M, N, R } from '../lib/format';

interface LineItemModalProps {
  initial: LineItem | null;
  products: ProductItem[];
  sales: BillRecord[];
  purchases: BillRecord[];
  isPurchase: boolean;
  onSave: (line: LineItem, addMore: boolean) => void;
  onQuickSaveProduct: (item: Partial<ProductItem> & { name: string }) => Promise<void>;
  onDeleteProduct?: (id: string) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function LineItemModal({
  initial,
  products,
  sales,
  purchases,
  isPurchase,
  onSave,
  onQuickSaveProduct,
  onDeleteProduct,
  onBack,
  onToast,
}: LineItemModalProps) {
  const [name, setName] = useState(initial?.name || '');
  const [hsn, setHsn] = useState(initial?.hsn || '');
  const [hsnLocked, setHsnLocked] = useState(Boolean(initial?.hsn));
  const [q, setQ] = useState(initial?.q ? String(initial.q) : '');
  const [u, setU] = useState(initial?.u || 'Pcs');
  const [iu, setIu] = useState(initial?.iu || '');
  const [per, setPer] = useState(initial?.per ? String(initial.per) : '');
  const [mainUnit, setMainUnit] = useState(initial?.mu || initial?.u || 'Pcs');
  const [lastU, setLastU] = useState(initial?.u || 'Pcs');
  const [r, setR] = useState(initial?.r || '');
  const [wt, setWt] = useState<'0' | '1'>(initial?.wt || '1');
  const [tx, setTx] = useState(initial?.tx ?? 0);
  const [dp, setDp] = useState(initial?.dp ? String(initial.dp) : '');
  const [daInput, setDaInput] = useState<string | null>(null);
  const [showSug, setShowSug] = useState(false);
  const [confirmDeleteSugId, setConfirmDeleteSugId] = useState<string | null>(null);
  const [busyDeleteSug, setBusyDeleteSug] = useState(false);

  const findSavedHsn = (itemName: string): string => {
    const low = itemName.trim().toLowerCase();
    if (!low) return '';
    return (
      products.find((p) => p.name.toLowerCase() === low)?.hsn ||
      [...sales, ...purchases]
        .flatMap((b) => b.items)
        .find((i) => i.name.toLowerCase() === low && i.hsn)?.hsn ||
      ''
    );
  };

  const handleNameChange = (val: string) => {
    setName(val);
    setShowSug(true);
    const code = findSavedHsn(val);
    if (code) {
      setHsn(code);
      setHsnLocked(true);
    } else if (hsnLocked) {
      setHsn('');
      setHsnLocked(false);
    }
  };

  const pickProduct = (p: ProductItem) => {
    setName(p.name);
    setU(p.u || 'Pcs');
    setR(p.r || '');
    setWt(p.wt || '1');
    setTx(p.tx ?? 0);
    if (p.hsn) {
      setHsn(p.hsn);
      setHsnLocked(true);
    } else {
      setHsn('');
      setHsnLocked(false);
    }
    if (p.per && p.mu && p.iu) {
      setIu(p.iu);
      setPer(String(p.per));
      setMainUnit(p.mu);
    } else {
      setIu('');
      setPer('');
      setMainUnit(p.u || 'Pcs');
    }
    setLastU(p.u || 'Pcs');
    setDaInput(null);
    setShowSug(false);
  };

  const suggestions = useMemo(() => {
    if (!showSug) return [];
    const v = name.toLowerCase();
    return products.filter((p) => p.name.toLowerCase().includes(v)).slice(0, 5);
  }, [products, name, showSug]);

  const conv = useMemo(() => {
    const pVal = N(per);
    const mu = u === iu ? mainUnit : u;
    return iu && pVal > 0 && iu !== mu ? { mu, iu, per: pVal } : { mu: '', iu: '', per: 0 };
  }, [iu, per, u, mainUnit]);

  const eqLabel = useMemo(() => {
    const qty = N(q);
    if (!conv.per || !qty) return '';
    const text = eqUnit({ ...conv, u, q: qty });
    return text ? `${qty} ${u} = ${text}` : '';
  }, [conv, u, q]);

  const handleUnitChange = (newU: string) => {
    const pVal = N(per);
    const rate = N(r);
    if (iu && pVal > 0 && rate > 0) {
      if (lastU === mainUnit && newU === iu) {
        setR(String(Math.round((rate / pVal) * 1e4) / 1e4));
      } else if (lastU === iu && newU === mainUnit) {
        setR(String(R(rate * pVal)));
      }
    }
    if (newU !== iu && !pVal) setMainUnit(newU);
    setU(newU);
    setLastU(newU);
  };

  const calc = useMemo(() => {
    const t = (TAX[tx]?.[1] ?? 0) / 100;
    const qty = N(q);
    const base = N(r) / (wt === '1' ? 1 + t : 1);
    const sub = R(base * qty);
    let dpNum = Math.min(N(dp), 100);
    let daNum = 0;
    if (daInput !== null) {
      daNum = Math.min(N(daInput), sub);
      dpNum = sub ? R((daNum / sub) * 100) : 0;
    } else {
      daNum = R((sub * dpNum) / 100);
    }
    const ta = R((sub - daNum) * t);
    const total = R(sub - daNum + ta);
    return { base, sub, dp: dpNum, da: daNum, ta, total };
  }, [tx, q, r, wt, dp, daInput]);

  const handleQuickAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      onToast('Type a name, then tap +');
      return;
    }
    await onQuickSaveProduct({
      name: trimmed,
      hsn: hsn.trim(),
      u,
      r,
      wt,
      tx,
      ...conv,
    });
    setShowSug(false);
    onToast(`${trimmed} saved`);
  };

  const submit = (more: boolean) => {
    const trimmed = name.trim();
    const qty = N(q);
    if (!trimmed || qty <= 0 || N(r) <= 0) {
      onToast('Enter item name, quantity and rate.');
      return;
    }
    const line: LineItem = {
      name: trimmed,
      hsn: hsn.trim(),
      q: qty,
      u,
      r,
      wt,
      tx,
      ...calc,
      ...conv,
    };
    onSave(line, more);
    if (more) {
      setName('');
      setHsn('');
      setHsnLocked(false);
      setQ('');
      setR('');
      setDp('');
      setDaInput(null);
      setIu('');
      setPer('');
    }
  };

  return (
    <section className="pb-24 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">{isPurchase ? 'Add items to purchase' : 'Add items to sale'}</h2>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <div className="flex gap-2 items-end">
          <label className="flex-1 min-w-0">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Item name</span>
            <input
              value={name}
              onFocus={() => setShowSug(true)}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="e.g. Chocolate Cake"
              autoComplete="off"
              className="field-input"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleQuickAdd()}
            aria-label="Add item"
            className="h-[46px] px-4 rounded-full border border-[var(--line)] bg-[var(--card)] font-bold cursor-pointer shrink-0"
          >
            +
          </button>
        </div>

        {suggestions.length > 0 && (
          <div className="flex flex-col gap-1">
            {suggestions.map((p) => {
              const armed = confirmDeleteSugId === p.id;
              return (
                <div key={p.id} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteSugId(null);
                      pickProduct(p);
                    }}
                    className="flex-1 min-w-0 text-left px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--card)] text-sm font-medium cursor-pointer truncate"
                  >
                    {p.name}
                  </button>
                  {onDeleteProduct && (
                    <button
                      type="button"
                      disabled={busyDeleteSug}
                      aria-label={`Delete ${p.name}`}
                      onClick={async () => {
                        if (!armed) {
                          setConfirmDeleteSugId(p.id);
                          return;
                        }
                        setBusyDeleteSug(true);
                        try {
                          setConfirmDeleteSugId(null);
                          await onDeleteProduct(p.id);
                        } finally {
                          setBusyDeleteSug(false);
                        }
                      }}
                      className={`shrink-0 px-2.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer flex items-center gap-1 disabled:opacity-60 ${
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
              );
            })}
          </div>
        )}

        <div className="flex gap-2 items-end">
          <label className="flex-1 min-w-0">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">HSN / SAC</span>
            <input
              value={hsn}
              readOnly={hsnLocked}
              inputMode="numeric"
              onChange={(e) => setHsn(e.target.value)}
              className={`field-input ${hsnLocked ? 'opacity-65' : ''}`}
            />
          </label>
          {hsnLocked && (
            <button
              type="button"
              onClick={() => setHsnLocked(false)}
              className="h-[46px] px-4 rounded-full border border-[var(--line)] bg-[var(--card)] text-sm font-semibold cursor-pointer shrink-0"
            >
              Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Quantity</span>
            <input
              value={q}
              inputMode="decimal"
              onChange={(e) => setQ(e.target.value)}
              className="field-input"
            />
          </label>
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Unit</span>
            <select
              value={u}
              onChange={(e) => handleUnitChange(e.target.value)}
              className="field-input"
            >
              {UNITS.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Inner unit</span>
            <select
              value={iu}
              onChange={(e) => {
                setIu(e.target.value);
                if (u !== e.target.value) setMainUnit(u);
              }}
              className="field-input"
            >
              <option value="">None</option>
              {UNITS.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              {iu ? `${iu} in 1 ${conv.mu || (u === iu ? mainUnit : u)}` : 'Quantity inside'}
            </span>
            <input
              value={per}
              inputMode="decimal"
              onChange={(e) => setPer(e.target.value)}
              className="field-input"
            />
          </label>
        </div>

        {eqLabel && <p className="text-xs font-semibold text-[var(--acc)]">{eqLabel}</p>}

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Rate (price/unit)
            </span>
            <input
              value={r}
              inputMode="decimal"
              onChange={(e) => setR(e.target.value)}
              className="field-input"
            />
          </label>
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Tax mode</span>
            <select
              value={wt}
              onChange={(e) => setWt(e.target.value === '0' ? '0' : '1')}
              className="field-input"
            >
              <option value="1">With tax</option>
              <option value="0">Without tax</option>
            </select>
          </label>
        </div>
      </div>

      {N(q) > 0 && calc.base > 0 && (
        <div className="glass-card rounded-[22px] p-4 space-y-2.5">
          <div className="font-bold text-sm">Totals &amp; taxes</div>
          <div className="flex justify-between text-sm">
            <span className="text-[var(--mut)]">Subtotal (rate × qty)</span>
            <span className="font-semibold">{M(calc.sub)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Discount %</span>
              <input
                value={daInput !== null ? String(calc.dp) : dp}
                inputMode="decimal"
                onChange={(e) => {
                  setDaInput(null);
                  setDp(e.target.value);
                }}
                className="field-input"
              />
            </label>
            <label>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Discount ₹</span>
              <input
                value={daInput !== null ? daInput : calc.da.toFixed(2)}
                inputMode="decimal"
                onChange={(e) => setDaInput(e.target.value)}
                className="field-input"
              />
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Tax</span>
            <select
              value={tx}
              onChange={(e) => setTx(Number(e.target.value))}
              className="field-input"
            >
              {TAX.map(([label], i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-between text-sm">
            <span className="text-[var(--mut)]">Tax amount</span>
            <span className="font-semibold">{M(calc.ta)}</span>
          </div>
          <div className="flex justify-between text-base font-bold pt-1 border-t border-[var(--line)]">
            <span>Total amount</span>
            <span>{M(calc.total)}</span>
          </div>
        </div>
      )}

      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto flex gap-2">
          <button
            type="button"
            onClick={() => submit(true)}
            className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Save &amp; new
          </button>
          <button
            type="button"
            onClick={() => submit(false)}
            className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
