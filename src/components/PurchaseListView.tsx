import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BillRecord, BusinessProfile, Supplier } from '../types/billing';
import { downloadBlob, M, N, nice, R, shareOrDownload, textPdfBlob } from '../lib/format';
import { renderPurchaseBillPdf } from '../lib/pdfRenderer';

interface PurchaseListViewProps {
  profile: BusinessProfile;
  purchases: BillRecord[];
  suppliers: Supplier[];
  onAddPurchase: () => void;
  onEditPurchase: (b: BillRecord) => void;
  onDeletePurchase: (id: string) => Promise<void>;
  onAddSupplier: () => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function PurchaseListView({
  profile,
  purchases,
  suppliers,
  onAddPurchase,
  onEditPurchase,
  onDeletePurchase,
  onAddSupplier,
  onBack,
  onToast,
}: PurchaseListViewProps) {
  const [byParty, setByParty] = useState(false);
  const [q, setQ] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
          onClick={() => setByParty(false)}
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
          onClick={() => setByParty(true)}
          className={`flex-1 py-2.5 rounded-full text-sm font-semibold border cursor-pointer ${
            byParty
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'glass-card text-[var(--mut)]'
          }`}
        >
          Parties
        </button>
      </div>

      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search"
        aria-label="Search purchases"
        className="field-input mb-3"
      />

      {byParty ? (
        <div className="space-y-2.5">
          {filteredSuppliers.map((v) => {
            const n = owed(v);
            return (
              <div
                key={v.id}
                className="glass-card rounded-[22px] p-4 flex justify-between items-center gap-2"
              >
                <b className="text-sm">{v.name}</b>
                <span className="text-sm font-semibold">
                  {M(Math.abs(n))}
                  {n > 0 ? ' to pay' : n < 0 ? ' to receive' : ''}
                </span>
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
            return (
              <div key={b.id} className="glass-card rounded-[22px] p-4 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <b className="text-sm">
                    {b.cust} ({status})
                  </b>
                  <span className="text-xs text-[var(--mut)] shrink-0">
                    {b.no ? `Bill ${b.no}, ` : ''}
                    {nice(b.date)}
                  </span>
                </div>
                <div className="font-bold text-base">{M(b.total)}</div>
                <div className="text-xs text-[var(--mut)]">Balance: {M(b.due)}</div>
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
                    onClick={async () => {
                      if (!armed) {
                        setConfirmDeleteId(b.id);
                        return;
                      }
                      setConfirmDeleteId(null);
                      await onDeletePurchase(b.id);
                    }}
                    className={`flex-1 py-1.5 px-2.5 rounded-full text-xs font-semibold border cursor-pointer ${
                      armed
                        ? 'border-[var(--err)] text-[var(--err)] bg-[var(--card)]'
                        : 'border-[var(--line)] bg-[var(--card)]'
                    }`}
                  >
                    {armed ? 'Tap to confirm' : 'Delete'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto">
          <button
            type="button"
            onClick={() => (byParty ? onAddSupplier() : onAddPurchase())}
            className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
          >
            {byParty ? '+ Add new party' : '+ Add purchase'}
          </button>
        </div>
      </div>
    </section>
  );
}
