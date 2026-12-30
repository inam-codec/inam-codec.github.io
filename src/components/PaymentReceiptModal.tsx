import { Download, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  INVOICE_THEME_COLORS,
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type CustomerPayment,
} from '../types/billing';
import { canvasToPdfBlob, downloadBlob, shareOrDownload } from '../lib/format';
import { buildReceiptNumber, renderPaymentReceiptCanvas } from '../lib/receiptRenderer';

interface PaymentReceiptModalProps {
  payment: CustomerPayment;
  bill: BillRecord;
  profile: BusinessProfile;
  customers: Customer[];
  allPayments: CustomerPayment[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PaymentReceiptModal({
  payment,
  bill,
  profile,
  customers,
  allPayments,
  onClose,
  onToast,
}: PaymentReceiptModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState(INVOICE_THEME_COLORS[0]);
  const [rendering, setRendering] = useState(true);

  const billPayments = allPayments.filter((p) => p.billId === bill.id);
  const receiptNo = buildReceiptNumber(payment);

  useEffect(() => {
    let active = true;
    const draw = async () => {
      if (!canvasRef.current) return;
      setRendering(true);
      await renderPaymentReceiptCanvas(
        canvasRef.current,
        payment,
        bill,
        profile,
        customers,
        billPayments,
        color,
      );
      if (active) setRendering(false);
    };
    void draw();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment, bill, profile, customers, allPayments, color]);

  const toPngBlob = (): Blob | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
  };

  const handleDownloadPdf = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const filename = `${receiptNo}.pdf`;
    downloadBlob(filename, canvasToPdfBlob(cv));
    onToast(`Downloaded ${filename}`);
  };

  const handleDownloadImage = () => {
    const blob = toPngBlob();
    if (!blob) return;
    const filename = `${receiptNo}.png`;
    downloadBlob(filename, blob);
    onToast(`Downloaded ${filename}`);
  };

  const handleSharePdf = async () => {
    const cv = canvasRef.current;
    if (!cv) return;
    await shareOrDownload(canvasToPdfBlob(cv), `${receiptNo}.pdf`, onToast);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[94vh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[var(--card)] border border-[var(--line)] shadow-2xl overflow-hidden anim-sheet"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 p-4 pb-2 border-b border-[var(--line)] shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold truncate">Payment receipt</h3>
            <p className="text-[11px] text-[var(--mut)] truncate">{receiptNo}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="w-9 h-9 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--bg)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Color swatches */}
        <div className="flex gap-2 px-4 pt-3 shrink-0">
          {INVOICE_THEME_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Receipt color ${c}`}
              onClick={() => setColor(c)}
              className={`flex-1 h-7 rounded-full cursor-pointer transition ${
                color === c ? 'ring-2 ring-offset-2 ring-[var(--ink)]' : ''
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>

        {/* Scrollable receipt preview */}
        <div className="p-4 overflow-y-auto flex-1">
          {rendering && (
            <div className="text-xs text-[var(--mut)] text-center py-3">Generating receipt…</div>
          )}
          <canvas
            ref={canvasRef}
            className="w-full rounded-xl border border-[var(--line)] bg-white shadow-sm"
          />
        </div>

        {/* Actions */}
        <div className="p-3 border-t border-[var(--line)] bg-[var(--card)] flex gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadImage}
            className="px-3.5 py-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--bg)] flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Image
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="flex-1 py-2.5 rounded-full text-xs font-semibold border border-[var(--line)] bg-[var(--bg)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            PDF Receipt
          </button>
          <button
            type="button"
            onClick={() => void handleSharePdf()}
            className="flex-1 py-2.5 rounded-full text-xs font-bold bg-[var(--ink)] text-[var(--bg)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
}
