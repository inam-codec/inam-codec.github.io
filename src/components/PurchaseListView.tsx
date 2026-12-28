import { ArrowLeft, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BillRecord, BusinessProfile, Supplier } from '../types/billing';
import { downloadBlob, M, N, nice, R, shareOrDownload, textPdfBlob } from '../lib/format';
import { renderPurchaseBillPdf } from '../lib/pdfRenderer';

interface PurchaseListViewProps {
  profile: BusinessProfile;
  purchases: BillRecord[];
  suppliers: Supplier[];
  onAddPurchase: () => void;
  onScanBill?: () => void;
  onEditPurchase: (b: BillRecord) => void;
  onDeletePurchase: (id: string) => Promise<void>;
  onDeletePurchases: (ids: string[]) => Promise<void>;
  onAddSupplier: () => void;
  onEditSupplier: (s: Supplier) => void;
  onDeleteSuppliers: (ids: string[]) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function PurchaseListView({
  profile,
  purchases,
  suppliers,
  onAddPurchase,
  onScanBill,
  onEditPurchase,
  onDeletePurchase,
  onDeletePurchases,
  onAddSupplier,
  onEditSupplier,
  onDeleteSuppliers,
  onBack,
  onToast,
}: PurchaseListViewProps) {
  const [byParty, setByParty] = useState(false);
  const [q, setQ] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteSupplierId, setConfirmDeleteSupplierId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);

  const resetSelection = () => {
    setSelectMode(false);
    setSelectedIds([]);
    setConfirmBulkDelete(false);
    setConfirmDeleteId(null);
    setConfirmDeleteSupplierId(null);
  };

  const switchTab = (partyTab: boolean) => {
    setByParty(partyTab);
    resetSelection();
  };

  const toggleSelect = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const owed = (v: Supplier) =>
    R(
      purchases
        .filter((b) => b.cust.toLowerCase() === v.name.toLowerCase())
        .reduce((a, b) => a + b.due, (v.dir === 'recv' ? -1 : 1) * N(v.ob)),
    );

  const filteredBills = useMemo(() => {
    const low = q.toLowerCase();
    return purchases
      .filter((b) => `${b.cust}${b.no}`.toLowerCase().includes(low))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [purchases, q]);

  const filteredSuppliers = useMemo(() => {
    const low = q.toLowerCase();
    return suppliers.filter((v) => v.name.toLowerCase().includes(low));
  }, [suppliers, q]);

  const visibleIds = byParty
    ? filteredSuppliers.map((v) => v.id)
    : filteredBills.map((b) => b.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const exportListPdf = () => {
    const lines = [...purchases]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-400)
      .map(
        (b) => `${nice(b.date)}  ${b.cust}  ${b.no}  Total ${M(b.total)}  Balance ${M(b.due)}`,
      );
    downloadBlob('purchase-list.pdf', textPdfBlob(profile.name, 'Purchase list', lines));
    onToast('Purchase list saved');
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    if (!confirmBulkDelete) {
      setConfirmBulkDelete(true);
      return;
    }
    setBusyDelete(true);
    try {
      if (byParty) {
        await onDeleteSuppliers(selectedIds);
      } else {
        await onDeletePurchases(selectedIds);
      }
      resetSelection();
    } finally {
      setBusyDelete(false);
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
        <h2 className="text-xl font-bold flex-1">Purchase list</h2>
        <button
          type="button"
          onClick={exportListPdf}
          className="px-3.5 py-2 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          PDF
        </button>
      </div>

      <div className="flex gap-2 mb-3">
        <button
          type="button"
          onClick={() => switchTab(false)}
          className={`flex-1 py-2.5 rounded-full text-sm font-semibold border cursor-pointer ${
            !byParty
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'glass-card text-[var(--mut)]'
          }`}
        >
          Bills
        </button>
        <button
          type="button"
          onClick={() => switchTab(true)}
          className={`flex-1 py-2.5 rounded-full text-sm font-semibold border cursor-pointer ${
            byParty
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'glass-card text-[var(--mut)]'
          }`}
        >
          Parties
        </button>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search"
          aria-label="Search purchases"
          className="field-input flex-1"
        />
        {visibleIds.length > 0 && !selectMode && (
          <button
            type="button"
            onClick={() => {
              setSelectMode(true);
              setSelectedIds([]);
              setConfirmBulkDelete(false);
              setConfirmDeleteId(null);
              setConfirmDeleteSupplierId(null);
            }}
            className="px-3.5 py-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
          >
            Select
          </button>
        )}
      </div>

      {selectMode && (
        <div className="glass-card rounded-[18px] px-3.5 py-2.5 mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setConfirmBulkDelete(false);
              setSelectedIds(allVisibleSelected ? [] : visibleIds);
            }}
            className="text-xs font-semibold text-[var(--acc)] cursor-pointer"
          >
            {allVisibleSelected ? 'Deselect all' : 'Select all'}
          </button>
          <span className="text-xs font-semibold text-[var(--mut)]">
            {selectedIds.length} selected
          </span>
          <button
            type="button"
            onClick={resetSelection}
            className="text-xs font-semibold text-[var(--mut)] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {byParty ? (
        <div className="space-y-2.5">
          {filteredSuppliers.map((v) => {
            const n = owed(v);
            const isSelected = selectedIds.includes(v.id);
            const armed = confirmDeleteSupplierId === v.id;
            return (
              <div
                key={v.id}
                onClick={() => {
                  if (selectMode) toggleSelect(v.id);
                }}
                className={`glass-card rounded-[22px] p-4 space-y-2 transition ${
                  selectMode ? 'cursor-pointer' : ''
                } ${isSelected ? 'ring-2 ring-[var(--err)]' : ''}`}
              >
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {selectMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(v.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${v.name}`}
                        className="w-4 h-4 accent-[var(--err)] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <b className="text-sm block truncate">{v.name}</b>
                      {v.phone && <span className="text-xs text-[var(--mut)]">{v.phone}</span>}
                    </div>
                  </div>
                  <span className="text-sm font-semibold shrink-0">
                    {M(Math.abs(n))}
                    {n > 0 ? ' to pay' : n < 0 ? ' to receive' : ''}
                  </span>
                </div>
                {!selectMode && (
                  <div className="flex gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteSupplierId(null);
                        onEditSupplier(v);
                      }}
                      className="flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyDelete}
                      onClick={async () => {
                        if (!armed) {
                          setConfirmDeleteSupplierId(v.id);
                          return;
                        }
                        setBusyDelete(true);
                        try {
                          setConfirmDeleteSupplierId(null);
                          await onDeleteSuppliers([v.id]);
                        } finally {
                          setBusyDelete(false);
                        }
                      }}
                      className={`flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border cursor-pointer disabled:opacity-60 ${
                        armed
                          ? 'border-[var(--err)] text-[var(--err)] bg-[var(--card)]'
                          : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                      }`}
                    >
                      {armed ? 'Tap to confirm' : 'Delete'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {filteredSuppliers.length === 0 && (
            <p className="text-sm text-[var(--mut)] text-center py-6">No parties yet.</p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="glass-card rounded-[22px] p-4">
            <div className="text-xs text-[var(--mut)]">Total purchase</div>
            <div className="font-bold text-xl">
              {M(filteredBills.reduce((a, b) => a + b.total, 0))}
            </div>
          </div>

          {filteredBills.map((b) => {
            const status = b.due <= 0 ? 'Paid' : b.due < b.total ? 'Partly paid' : 'Unpaid';
            const armed = confirmDeleteId === b.id;
            const isSelected = selectedIds.includes(b.id);
            return (
              <div
                key={b.id}
                onClick={() => {
                  if (selectMode) toggleSelect(b.id);
                }}
                className={`glass-card rounded-[22px] p-4 space-y-2 transition ${
                  selectMode ? 'cursor-pointer' : ''
                } ${isSelected ? 'ring-2 ring-[var(--err)]' : ''}`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    {selectMode && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(b.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select ${b.cust}`}
                        className="w-4 h-4 mt-0.5 accent-[var(--err)] shrink-0"
                      />
                    )}
                    <b className="text-sm">
                      {b.cust} ({status})
                    </b>
                  </div>
                  <span className="text-xs text-[var(--mut)] shrink-0">
                    {b.no ? `Bill ${b.no}, ` : ''}
                    {nice(b.date)}
                  </span>
                </div>
                <div className="font-bold text-base">{M(b.total)}</div>
                <div className="text-xs text-[var(--mut)]">Balance: {M(b.due)}</div>
                {!selectMode && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onEditPurchase(b)}
                      className="flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const blob = await renderPurchaseBillPdf(b, profile, suppliers, purchases);
                        downloadBlob(`purchase-${b.date}.pdf`, blob);
                        onToast('PDF saved');
                      }}
                      className="flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                    >
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const blob = await renderPurchaseBillPdf(b, profile, suppliers, purchases);
                        await shareOrDownload(blob, `purchase-${b.date}.pdf`, onToast);
                      }}
                      className="flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                    >
                      Share
                    </button>
                    <button
                      type="button"
                      disabled={busyDelete}
                      onClick={async () => {
                        if (!armed) {
                          setConfirmDeleteId(b.id);
                          return;
                        }
                        setBusyDelete(true);
                        try {
                          setConfirmDeleteId(null);
                          await onDeletePurchase(b.id);
                        } finally {
                          setBusyDelete(false);
                        }
                      }}
                      className={`flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border cursor-pointer disabled:opacity-60 ${
                        armed
                          ? 'border-[var(--err)] text-[var(--err)] bg-[var(--card)]'
                          : 'border-[var(--line)] text-[var(--err)] bg-[var(--card)]'
                      }`}
                    >
                      {armed ? 'Tap to confirm' : 'Delete'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {filteredBills.length === 0 && (
            <p className="text-sm text-[var(--mut)] text-center py-6">No purchases yet.</p>
          )}
        </div>
      )}

      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto">
          {selectMode ? (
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
          ) : byParty ? (
            <button
              type="button"
              onClick={onAddSupplier}
              className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
            >
              + Add new party
            </button>
          ) : (
            <div className="flex gap-2">
              {onScanBill && (
                <button
                  type="button"
                  onClick={onScanBill}
                  className="flex-1 py-3 rounded-full font-bold border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4 text-[var(--acc)]" />
                  Scan bill
                </button>
              )}
              <button
                type="button"
                onClick={onAddPurchase}
                className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
              >
                + Add purchase
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
