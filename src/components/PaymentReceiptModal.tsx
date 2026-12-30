import { Download, RotateCcw, Share2, X } from 'lucide-react';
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
  const [isPrinting, setIsPrinting] = useState(true);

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

  const replayPrint = () => {
    setIsPrinting(false);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setIsPrinting(true));
    });
  };

  const toPngBlob = (): Blob | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const bin = atob(cv.toDataURL('image/png').split(',')[1]);
    return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
  };

  const buildPdfBlob = (): Blob | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    // Composite transparent notches & scalloped bottom onto soft paper backdrop so JPEG PDF has no black corners
    const pad = Math.round(cv.width * 0.04);
    const flat = document.createElement('canvas');
    flat.width = cv.width + pad * 2;
    flat.height = cv.height + pad * 2;
    const fctx = flat.getContext('2d');
    if (!fctx) return canvasToPdfBlob(cv);
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.fillStyle = '#f4f5f8';
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.drawImage(cv, pad, pad);
    return canvasToPdfBlob(flat);
  };

  const handleDownloadPdf = () => {
    const blob = buildPdfBlob();
    if (!blob) return;
    const filename = `${receiptNo}.pdf`;
    downloadBlob(filename, blob);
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
    const blob = buildPdfBlob();
    if (!blob) return;
    await shareOrDownload(blob, `${receiptNo}.pdf`, onToast);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-end sm:justify-center bg-black/60 backdrop-blur-[2px] px-4 pb-5 pt-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[344px] flex flex-col items-center"
      >
        {/* Minimal top bar: color dots + close */}
        <div className="w-full flex items-center justify-between gap-2 mb-3 px-1">
          <div className="flex items-center gap-1.5 bg-white/12 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/15">
            {INVOICE_THEME_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Receipt color ${c}`}
                onClick={() => setColor(c)}
                className={`w-5 h-5 rounded-full cursor-pointer transition ${
                  color === c ? 'ring-2 ring-white ring-offset-1 ring-offset-black/40 scale-110' : 'opacity-80'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={replayPrint}
              aria-label="Replay receipt print animation"
              className="w-8 h-8 rounded-full grid place-items-center bg-white/12 text-white border border-white/15 backdrop-blur-md cursor-pointer active:scale-95 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt"
              className="w-8 h-8 rounded-full grid place-items-center bg-white text-[#16161c] shadow-md cursor-pointer active:scale-95 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt paper stage clipped at bottom so ticket feeds UP out of the machine slot */}
        <div className="relative w-full overflow-hidden pt-2 px-3 -mb-3.5 z-10">
          {rendering && (
            <div className="absolute inset-x-0 top-12 text-center text-xs font-semibold text-white/80 z-20">
              Printing receipt…
            </div>
          )}
          <div
            className={`drop-shadow-[0_14px_24px_rgba(0,0,0,0.32)] ${
              isPrinting ? 'anim-receipt-print' : ''
            }`}
          >
            <canvas
              ref={canvasRef}
              className="w-[292px] max-w-full mx-auto block"
            />
          </div>
        </div>

        {/* Thermal Receipt Printer Machine Base */}
        <div className="relative z-20 w-full rounded-[22px] bg-gradient-to-b from-[#2f313c] via-[#1f2029] to-[#14151c] border border-white/15 shadow-[0_18px_40px_rgba(0,0,0,0.55)] pt-2.5 pb-3.5 px-3.5">
          {/* Paper exit slot */}
          <div className="w-full h-[10px] rounded-full bg-[#09090d] shadow-[inset_0_2px_4px_rgba(0,0,0,0.95)] border-b border-white/10 mb-3" />

          {/* Machine status strip */}
          <div className="flex items-center justify-between gap-2 px-1 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 anim-printer-led shrink-0" />
              <span className="text-[11px] font-semibold text-white/85 truncate">
                {receiptNo}
              </span>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-white/45 shrink-0">
              Receipt
            </span>
          </div>

          {/* Action buttons right on the machine panel */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleDownloadImage}
              className="px-3 py-2 rounded-full text-xs font-semibold bg-white/12 text-white border border-white/15 flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="flex-1 py-2 rounded-full text-xs font-semibold bg-white/12 text-white border border-white/15 flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition"
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => void handleSharePdf()}
              className="flex-1 py-2 rounded-full text-xs font-bold bg-white text-[#16161c] flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
