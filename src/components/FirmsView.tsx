import { ArrowLeft, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_FIRM_ID, type FirmSummary } from '../types/billing';

interface FirmsViewProps {
  firms: FirmSummary[];
  activeFirmId: string;
  onSelectFirm: (firmId: string) => Promise<void>;
  onAddFirm: () => void;
  onEditActiveFirm: () => void;
  onDeleteFirm: (firmId: string) => Promise<void>;
  onBack: () => void;
}

export function FirmsView({
  firms,
  activeFirmId,
  onSelectFirm,
  onAddFirm,
  onEditActiveFirm,
  onDeleteFirm,
  onBack,
}: FirmsViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleDeleteClick = async (firmId: string) => {
    if (confirmDeleteId !== firmId) {
      setConfirmDeleteId(firmId);
      return;
    }
    setBusyId(firmId);
    try {
      await onDeleteFirm(firmId);
    } finally {
      setBusyId(null);
      setConfirmDeleteId(null);
    }
  };

  const handleSelect = async (firmId: string) => {
    setBusyId(firmId);
    try {
      await onSelectFirm(firmId);
    } finally {
      setBusyId(null);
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
        <div className="min-w-0">
          <h2 className="text-xl font-bold leading-tight">Multiple firms</h2>
          <p className="text-xs text-[var(--mut)]">
            Each firm keeps its own fresh inventory, parties and bills
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onAddFirm}
        className="w-full py-3.5 px-4 rounded-full font-bold bg-[var(--acc)] text-[var(--on)] shadow-md flex items-center justify-center gap-2 mb-4 cursor-pointer active:scale-[0.99] transition"
      >
        <Plus className="w-5 h-5" />
        Add new firm
      </button>

      <div className="space-y-2.5">
        {firms.map((firm) => {
          const isActive = firm.id === activeFirmId;
          const isDefault = firm.id === DEFAULT_FIRM_ID;
          const isConfirming = confirmDeleteId === firm.id;
          const isBusy = busyId === firm.id;

          return (
            <div
              key={firm.id}
              onClick={() => {
                if (isBusy) return;
                setConfirmDeleteId(null);
                if (!isActive) void handleSelect(firm.id);
              }}
              className={`glass-card rounded-[22px] p-4 transition ${
                isActive ? 'ring-2 ring-[var(--ink)]' : 'cursor-pointer active:scale-[0.99]'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-12 h-12 rounded-full flex-none grid place-items-center font-bold text-base bg-[var(--ink)] text-[var(--bg)] bg-cover bg-center border border-[var(--line)] overflow-hidden"
                  style={firm.logo ? { backgroundImage: `url("${firm.logo}")` } : undefined}
                >
                  {firm.logo ? '' : (firm.name || 'F').charAt(0).toUpperCase()}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base truncate">{firm.name || 'Untitled firm'}</span>
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--ink)] text-[var(--bg)] shrink-0">
                        <Check className="w-3 h-3" />
                        Active
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--mut)] truncate mt-0.5">
                    {[firm.phone, firm.gstin].filter(Boolean).join(' • ') ||
                      (isDefault ? 'Primary firm' : 'Tap to switch')}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-[var(--line)]">
                {isActive ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditActiveFirm();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit details
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSelect(firm.id);
                    }}
                    className="text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
                  >
                    {isBusy ? 'Switching…' : 'Switch firm'}
                  </button>
                )}

                {!isDefault && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteClick(firm.id);
                    }}
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border cursor-pointer disabled:opacity-60 ${
                      isConfirming
                        ? 'bg-[var(--err)] text-white border-[var(--err)]'
                        : 'border-[var(--line)] bg-[var(--card)] text-[var(--err)]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isBusy ? 'Deleting…' : isConfirming ? 'Tap to confirm' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {firms.length === 0 && (
          <div className="glass-card rounded-[22px] p-5 text-center text-sm text-[var(--mut)]">
            No firms added yet. Tap Add new firm to create one.
          </div>
        )}
      </div>
    </section>
  );
}
