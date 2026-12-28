import { useState } from 'react';

export interface SheetAction {
  label: string;
  confirmLabel?: string;
  danger?: boolean;
  onClick: () => void | Promise<void>;
}

interface SheetModalProps {
  title: string;
  actions: SheetAction[];
  onClose: () => void;
}

export function SheetModal({ title, actions, onClose }: SheetModalProps) {
  const [armedIdx, setArmedIdx] = useState<number | null>(null);

  return (
    <div
      className="no-print fixed inset-0 z-40 flex items-end justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        className="glass-surface anim-sheet w-full max-w-[500px] rounded-t-[26px] border-t-2 border-[var(--acc)] p-4 pb-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="font-bold text-base mb-3 px-1">{title}</div>
        <div className="flex flex-col gap-2">
          {actions.map((action, idx) => {
            const armed = armedIdx === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  if (action.confirmLabel && !armed) {
                    setArmedIdx(idx);
                    return;
                  }
                  void action.onClick();
                }}
                className={`w-full py-3 px-4 rounded-full font-semibold border cursor-pointer active:scale-[0.98] transition ${
                  action.danger || armed
                    ? 'border-[var(--err)] text-[var(--err)] bg-[var(--card)]'
                    : 'border-[var(--line)] text-[var(--ink)] bg-[var(--card)]'
                }`}
              >
                {armed && action.confirmLabel ? action.confirmLabel : action.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-4 rounded-full font-semibold border border-[var(--line)] text-[var(--mut)] bg-transparent cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
