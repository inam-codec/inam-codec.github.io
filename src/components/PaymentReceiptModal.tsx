import { Check, Download, FileText, Pencil, Printer, Share2, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  generateReceiptQrDataUrl,
  receiptCanvasToPdfBlob,
  receiptCanvasToPngBlob,
  renderPaymentReceiptCanvas,
  type ReceiptData,
} from '../lib/receiptRenderer';
import { playThermalPrinterSound } from '../lib/printerSound';
import { downloadBlob, M, shareOrDownload } from '../lib/format';
import { PinchZoomArea } from './PinchZoomArea';

interface PaymentReceiptModalProps {
  receipt: ReceiptData;
  onClose: () => void;
  onEditReceipt?: () => void;
  onDeleteReceipt?: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const SERRATED_CLIP =
  'polygon(0% 0%, 100% 0%, 100% calc(100% - 7px), 97.2% 100%, 94.4% calc(100% - 7px), 91.6% 100%, 88.8% calc(100% - 7px), 86.1% 100%, 83.3% calc(100% - 7px), 80.5% 100%, 77.7% calc(100% - 7px), 75% 100%, 72.2% calc(100% - 7px), 69.4% 100%, 66.6% calc(100% - 7px), 63.8% 100%, 61.1% calc(100% - 7px), 58.3% 100%, 55.5% calc(100% - 7px), 52.7% 100%, 50% calc(100% - 7px), 47.2% 100%, 44.4% calc(100% - 7px), 41.6% 100%, 38.8% calc(100% - 7px), 36.1% 100%, 33.3% calc(100% - 7px), 30.5% 100%, 27.7% calc(100% - 7px), 25% 100%, 22.2% calc(100% - 7px), 19.4% 100%, 16.6% calc(100% - 7px), 13.8% 100%, 11.1% calc(100% - 7px), 8.3% 100%, 5.5% calc(100% - 7px), 2.7% 100%, 0% calc(100% - 7px))';

export function PaymentReceiptModal({
  receipt,
  onClose,
  onEditReceipt,
  onDeleteReceipt,
  onToast,
}: PaymentReceiptModalProps) {
  const [qrUrl, setQrUrl] = useState('');
  const [busy, setBusy] = useState<'png' | 'pdf' | 'share' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [printRun, setPrintRun] = useState(0);

  useEffect(() => {
    const stopSound = playThermalPrinterSound();
    return () => {
      stopSound();
    };
  }, [receipt.receiptNo, printRun]);

  useEffect(() => {
    let active = true;
    void generateReceiptQrDataUrl(receipt)
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        // leave blank silently if QR fails
      });
    return () => {
      active = false;
    };
  }, [receipt]);

  const safeFile = receipt.receiptNo.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'receipt';

  const handleDownloadPng = async () => {
    setBusy('png');
    try {
      const canvas = await renderPaymentReceiptCanvas(receipt);
      const blob = await receiptCanvasToPngBlob(canvas);
      downloadBlob(`receipt-${safeFile}.png`, blob);
      onToast('Receipt image saved');
    } catch {
      onToast('Could not save receipt image.');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    setBusy('pdf');
    try {
      const canvas = await renderPaymentReceiptCanvas(receipt);
      const blob = receiptCanvasToPdfBlob(canvas);
      downloadBlob(`receipt-${safeFile}.pdf`, blob);
      onToast('Receipt PDF saved');
    } catch {
      onToast('Could not save receipt PDF.');
    } finally {
      setBusy(null);
    }
  };

  const handleShare = async () => {
    setBusy('share');
    try {
      const canvas = await renderPaymentReceiptCanvas(receipt);
      const blob = await receiptCanvasToPngBlob(canvas);
      await shareOrDownload(blob, `receipt-${safeFile}.png`, onToast);
    } catch {
      onToast('Could not share receipt.');
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteReceipt || busy) return;
    setBusy('delete');
    try {
      await onDeleteReceipt();
    } catch {
      onToast('Could not delete receipt.');
    } finally {
      setBusy(null);
      setConfirmDelete(false);
    }
  };

  const hasDue = receipt.currentBalance > 0;
  const modeSummary = receipt.method
    ? receipt.details
      ? `${receipt.method} · ${receipt.details}`
      : receipt.method
    : '';

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-[#0e1015]/90 flex flex-col"
      onClick={onClose}
    >
      {/* Always-visible top bar with high-contrast X button */}
      <div
        className="w-full max-w-[392px] mx-auto flex items-center justify-between px-4 pt-[calc(0.6rem+env(safe-area-inset-top))] pb-1.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-sm font-bold text-white tracking-tight">Payment Receipt</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPrintRun((n) => n + 1)}
            aria-label="Replay print animation and sound"
            title="Reprint"
            className="w-9 h-9 rounded-full grid place-items-center bg-white/15 text-white border border-white/25 cursor-pointer active:scale-95 transition"
          >
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="w-9 h-9 rounded-full grid place-items-center bg-white text-[#14151a] shadow-lg cursor-pointer active:scale-95 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Scroll-safe stage (never clips top on short screens) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col items-center justify-start px-4 py-1.5 pb-[calc(0.85rem+env(safe-area-inset-bottom))]">
        <div
          className="w-full max-w-[324px] flex flex-col items-center my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Receipt printer feed viewport (clipped strictly at slot bottom, pinch-zoomable) */}
          <PinchZoomArea className="w-full rounded-t-[16px]">
            <div className="relative w-full overflow-hidden rounded-t-[16px]">
            <div
              key={printRun}
              style={{ clipPath: SERRATED_CLIP }}
              className="anim-receipt-print modern-receipt-paper relative text-[#14151a] rounded-t-[14px] mx-auto pb-2.5"
            >
              {/* Subtle thin metallic gold top trim matching the golden printer */}
              <div
                className="h-1 w-full"
                style={{
                  background:
                    'linear-gradient(90deg, #b88922 0%, #f0d383 36%, #fff3ca 52%, #d4a63f 78%, #a6781b 100%)',
                }}
              />

              {/* Header logo & title */}
              <div className="px-4 pt-3 pb-2 text-center">
                {receipt.businessLogo ? (
                  <div className="w-9 h-9 rounded-full border border-[#e5e7ef] bg-white overflow-hidden mx-auto mb-1.5 shadow-sm">
                    <img
                      src={receipt.businessLogo}
                      alt={receipt.businessName || 'Business logo'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#ecfdf3] border border-[#bbf7d0] grid place-items-center mx-auto mb-1.5">
                    <Check className="w-4 h-4 text-[#15803d] stroke-[2.8]" />
                  </div>
                )}
                <h3 className="text-[17px] font-bold tracking-tight leading-tight text-[#14151a]">
                  Payment Receipt
                </h3>
                <p className="text-[10px] font-medium text-[#646878] mt-0.5">
                  Payment-In · Official Receipt
                </p>
                <p className="text-[12.5px] font-bold text-[#14151a] mt-1 truncate">
                  {receipt.customerName}
                </p>
              </div>

              {/* Clean perforated tear divider with side notches */}
              <div className="relative flex items-center">
                <div className="w-2.5 h-4 rounded-r-full bg-[#12141b] shrink-0" />
                <div className="flex-1 border-t border-dashed border-[#d4d7e2] mx-1.5" />
                <div className="w-2.5 h-4 rounded-l-full bg-[#12141b] shrink-0" />
              </div>

              {/* Receipt Details metadata */}
              <div className="px-4 pt-2 pb-2 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-medium text-[#646878]">Receipt No.</div>
                    <div className="text-[12.5px] font-bold text-[#14151a] tabular-nums">
                      {receipt.receiptNo}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-medium text-[#646878]">Date</div>
                    <div className="text-[11.5px] font-semibold text-[#14151a] tabular-nums">
                      {receipt.dateLabel}
                      {receipt.timeLabel ? ` · ${receipt.timeLabel}` : ''}
                    </div>
                  </div>
                </div>

                {/* Clean modern rounded ledger card */}
                <div className="rounded-[11px] bg-[#f5f6fa] border border-[#e5e7ef] px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#14151a]">Received</span>
                    <span className="text-[14px] font-extrabold text-[#15803d] tabular-nums">
                      {M(receipt.received)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="font-medium text-[#646878]">Previous Balance</span>
                    <span className="text-[12.5px] font-bold text-[#14151a] tabular-nums">
                      {M(receipt.previousBalance)}
                    </span>
                  </div>
                  <div className="border-t border-[#dfe2ec] pt-1 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#14151a]">Current Balance</span>
                    <span
                      className={`text-[14px] font-extrabold tabular-nums ${
                        hasDue ? 'text-[#dc2626]' : 'text-[#15803d]'
                      }`}
                    >
                      {M(receipt.currentBalance)}
                    </span>
                  </div>
                  {modeSummary && (
                    <div className="pt-0.5 text-[10.5px] font-medium text-[#646878] truncate">
                      Mode:{' '}
                      {receipt.cheques && receipt.cheques.length > 1
                        ? `Multi cheque (${receipt.cheques.length})`
                        : modeSummary}
                    </div>
                  )}
                  {receipt.cheques && receipt.cheques.length > 1 && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#dfe2ec] space-y-1">
                      <div className="text-[9.5px] font-bold text-[#646878]">
                        Cheque Breakdown
                      </div>
                      {receipt.cheques.map((chq, i) => {
                        const fmtDate = chq.chequeDate
                          ? chq.chequeDate.split('-').reverse().join('-')
                          : '';
                        const sub = [chq.chequeBank || '', fmtDate].filter(Boolean).join(' · ');
                        return (
                          <div
                            key={`${chq.chequeNumber || 'c'}_${i}`}
                            className="flex items-start justify-between gap-2 text-[10.5px] leading-tight"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-[#14151a] truncate">
                                Chq {i + 1}
                                {chq.chequeNumber ? ` · #${chq.chequeNumber}` : ''}
                              </div>
                              {sub && (
                                <div className="text-[9.5px] font-medium text-[#646878] truncate">
                                  {sub}
                                </div>
                              )}
                            </div>
                            <span className="font-bold text-[#15803d] tabular-nums shrink-0">
                              {M(chq.amount)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* For: Business Name + Signature + Authorized Signatory */}
                <div className="text-center pt-0.5">
                  <div className="text-[11.5px] font-bold text-[#14151a] truncate">
                    For: {receipt.businessName || 'Authorized Business'}
                  </div>
                  {receipt.signatureDataUrl ? (
                    <img
                      src={receipt.signatureDataUrl}
                      alt="Authorized Signatory"
                      className="h-7 mx-auto mt-0.5 object-contain mix-blend-multiply"
                    />
                  ) : (
                    <div className="h-2.5" />
                  )}
                  <div className="w-28 mx-auto border-t border-[#d4d7e2] mt-0.5 pt-0.5 text-[10px] font-medium text-[#646878]">
                    Authorized Signatory
                  </div>
                </div>
              </div>

              {/* Lower dashed perforation */}
              <div className="px-4">
                <div className="border-t border-dashed border-[#d4d7e2]" />
              </div>

              {/* Compact QR + Closing Greeting row so full ticket fits on every phone screen */}
              <div className="px-4 pt-2 pb-1.5 flex items-center gap-3">
                <div className="p-1 rounded-[8px] bg-white border border-[#e5e7ef] shrink-0">
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="Payment receipt QR code"
                      className="w-[62px] h-[62px] rounded-[3px]"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ) : (
                    <div className="w-[62px] h-[62px] rounded-[3px] bg-[#f1f3f8] animate-pulse" />
                  )}
                </div>
                <div key={`greet-${printRun}`} className="anim-receipt-greeting min-w-0 flex-1">
                  <p className="text-[11.5px] font-bold text-[#14151a] leading-snug">
                    Thank you for your payment!
                  </p>
                  <p className="text-[10px] font-medium text-[#646878] mt-0.5 leading-snug">
                    We appreciate your business.
                  </p>
                  <p className="text-[9.5px] font-medium text-[#8b90a0] mt-1">
                    Scan QR to verify receipt
                  </p>
                </div>
              </div>
            </div>

            {/* Subtle cast shadow at the golden printer slot opening */}
            <div className="pointer-events-none absolute left-0 right-0 bottom-0 h-4 bg-gradient-to-t from-black/30 via-black/8 to-transparent" />
            </div>
          </PinchZoomArea>

          {/* Brushed Luxury Golden Thermal Printer Chassis */}
          <div className="gold-printer-chassis relative w-[106%] max-w-[348px] rounded-[16px] px-4 py-2.5 z-10">
            {/* Bright specular champagne top bevel */}
            <div className="pointer-events-none absolute inset-x-4 top-[1px] h-px bg-gradient-to-r from-transparent via-[#fff8dc]/90 to-transparent" />
            {/* Recessed dark paper-feed slot */}
            <div className="w-full h-2.5 rounded-full bg-[#1a1409] border border-[#6e4f12]/60 shadow-[inset_0_2px_5px_rgba(0,0,0,0.92)] mb-1.5 flex items-center justify-center overflow-hidden">
              <div className="w-[92%] h-px bg-gradient-to-r from-transparent via-[#f6df98]/40 to-transparent" />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-[#3f2c08]/80 tracking-tight">
                Thermal Receipt Printer
              </span>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#4a340a]/45" />
                <span
                  key={`led-${printRun}`}
                  className="w-2.5 h-2.5 rounded-full anim-printer-led shrink-0 border border-[#3d2b07]/35"
                />
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="w-full flex gap-2 mt-2.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleDownloadPdf()}
              className="flex-1 py-2.5 rounded-full text-xs font-bold bg-white/12 text-white border border-white/22 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              {busy === 'pdf' ? 'Saving…' : 'PDF'}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleDownloadPng()}
              className="flex-1 py-2.5 rounded-full text-xs font-bold bg-white/12 text-white border border-white/22 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {busy === 'png' ? 'Saving…' : 'Image'}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleShare()}
              className="flex-1 py-2.5 rounded-full text-xs font-bold text-[#2b1e05] cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60 shadow-lg"
              style={{
                background: 'linear-gradient(135deg, #f7df96 0%, #c9962a 100%)',
              }}
            >
              <Share2 className="w-3.5 h-3.5" />
              {busy === 'share' ? 'Sharing…' : 'Share'}
            </button>
          </div>

          {/* Edit & Delete controls (available strictly inside the Receipt section) */}
          {(onEditReceipt || onDeleteReceipt) && (
            <div className="w-full mt-2">
              {confirmDelete ? (
                <div className="w-full rounded-[14px] bg-[#2a1215]/95 border border-rose-400/40 px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-rose-100">
                    Delete this receipt?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy === 'delete'}
                      onClick={() => setConfirmDelete(false)}
                      className="px-3 py-1.5 rounded-[10px] text-[11px] font-bold bg-white/12 text-white cursor-pointer active:scale-95 transition"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy === 'delete'}
                      onClick={() => void handleConfirmDelete()}
                      className="px-3 py-1.5 rounded-[10px] text-[11px] font-bold bg-rose-500 text-white cursor-pointer active:scale-95 transition disabled:opacity-60"
                    >
                      {busy === 'delete' ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full flex gap-2">
                  {onEditReceipt && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={onEditReceipt}
                      className="flex-1 py-2 rounded-[14px] text-xs font-bold bg-white/10 text-white border border-white/20 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit receipt
                    </button>
                  )}
                  {onDeleteReceipt && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => setConfirmDelete(true)}
                      className="flex-1 py-2 rounded-[14px] text-xs font-bold bg-rose-500/18 text-rose-200 border border-rose-400/35 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete receipt
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
