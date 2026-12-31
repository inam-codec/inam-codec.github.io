import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  INVOICE_THEME_COLORS,
  type BankDetails,
  type BillRecord,
  type BusinessProfile,
  type Customer,
} from '../types/billing';
import { canvasToPdfBlob, downloadBlob, shareOrDownload } from '../lib/format';
import { renderSaleInvoiceCanvas } from '../lib/pdfRenderer';
import { PinchZoomArea } from './PinchZoomArea';
import type { SheetAction } from './SheetModal';

interface InvoicePreviewViewProps {
  sale: BillRecord;
  profile: BusinessProfile;
  customers: Customer[];
  bank: BankDetails;
  onSaveBank: (b: BankDetails) => Promise<void>;
  onEdit?: () => void;
  onClose: () => void;
  onOpenSheet: (title: string, actions: SheetAction[]) => void;
  onCloseSheet: () => void;
  onToast: (msg: string) => void;
}

export function InvoicePreviewView({
  sale,
  profile,
  customers,
  bank,
  onSaveBank,
  onEdit,
  onClose,
  onOpenSheet,
  onCloseSheet,
  onToast,
}: InvoicePreviewViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState(INVOICE_THEME_COLORS[0]);
  const [bankDraft, setBankDraft] = useState<BankDetails>({ ...bank });
  const [savingBank, setSavingBank] = useState(false);

  useEffect(() => {
    setBankDraft({ ...bank });
  }, [bank]);

  useEffect(() => {
    if (!canvasRef.current) return;
    void renderSaleInvoiceCanvas(canvasRef.current, sale, profile, customers, bank, color);
  }, [sale, profile, customers, bank, color]);

  const sendFile = async (type: 'png' | 'pdf') => {
    const cv = canvasRef.current;
    if (!cv) return;
    const baseName = `Invoice-${sale.no}`;
    if (type === 'pdf') {
      const blob = canvasToPdfBlob(cv);
      await shareOrDownload(blob, `${baseName}.pdf`, onToast);
      return;
    }
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    await shareOrDownload(blob, `${baseName}.png`, onToast);
  };

  const downloadFile = (type: 'png' | 'pdf') => {
    const cv = canvasRef.current;
    if (!cv) return;
    const baseName = `Invoice-${sale.no}`;
    if (type === 'pdf') {
      const filename = `${baseName}.pdf`;
      downloadBlob(filename, canvasToPdfBlob(cv));
      onToast(`Downloaded ${filename}`);
      return;
    }
    const filename = `${baseName}.png`;
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    const blob = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    downloadBlob(filename, blob);
    onToast(`Downloaded ${filename}`);
  };

  const openDownloadSheet = () => {
    onOpenSheet('Download invoice', [
      {
        label: 'Download as PDF',
        onClick: () => {
          onCloseSheet();
          downloadFile('pdf');
        },
      },
      {
        label: 'Download as image',
        onClick: () => {
          onCloseSheet();
          downloadFile('png');
        },
      },
    ]);
  };

  const openShareSheet = () => {
    onOpenSheet('Share invoice', [
      {
        label: 'Share as image',
        onClick: () => {
          onCloseSheet();
          return sendFile('png');
        },
      },
      {
        label: 'Share as PDF',
        onClick: () => {
          onCloseSheet();
          return sendFile('pdf');
        },
      },
    ]);
  };

  const handleSaveBank = async () => {
    setSavingBank(true);
    try {
      await onSaveBank({
        bn: bankDraft.bn.trim(),
        ac: bankDraft.ac.trim(),
        ifsc: bankDraft.ifsc.trim().toUpperCase(),
        hold: bankDraft.hold.trim(),
      });
      onToast('Bank details saved');
    } finally {
      setSavingBank(false);
    }
  };

  return (
    <section className="pb-24 anim-rise">
      <div className="no-print flex items-center gap-3 mb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold flex-1">Preview</h2>
      </div>

      {/* Theme color swatches */}
      <div className="no-print flex gap-2 mb-3">
        {INVOICE_THEME_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Theme ${c}`}
            onClick={() => setColor(c)}
            className={`flex-1 h-9 rounded-full cursor-pointer transition ${
              color === c ? 'ring-2 ring-offset-2 ring-[var(--ink)]' : ''
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      <PinchZoomArea className="rounded-xl border border-[var(--line)] bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          className="print-canvas block w-full bg-white"
        />
      </PinchZoomArea>

      <details className="no-print glass-card rounded-[22px] p-4 mt-3">
        <summary className="font-bold text-sm cursor-pointer">Settings: bank details</summary>
        <div className="space-y-2.5 mt-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Bank name</span>
            <input
              value={bankDraft.bn}
              onChange={(e) => setBankDraft((d) => ({ ...d, bn: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Account number
            </span>
            <input
              value={bankDraft.ac}
              onChange={(e) => setBankDraft((d) => ({ ...d, ac: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">IFSC code</span>
            <input
              value={bankDraft.ifsc}
              onChange={(e) => setBankDraft((d) => ({ ...d, ifsc: e.target.value }))}
              className="field-input"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Account holder
            </span>
            <input
              value={bankDraft.hold}
              onChange={(e) => setBankDraft((d) => ({ ...d, hold: e.target.value }))}
              className="field-input"
            />
          </label>
          <button
            type="button"
            disabled={savingBank}
            onClick={() => void handleSaveBank()}
            className="w-full py-2.5 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
          >
            {savingBank ? 'Saving…' : 'Save bank details'}
          </button>
        </div>
      </details>

      <div className="no-print fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto flex gap-2">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
            >
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={openDownloadSheet}
            className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Download
          </button>
          <button
            type="button"
            onClick={openShareSheet}
            className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
          >
            Share
          </button>
        </div>
      </div>
    </section>
  );
}
