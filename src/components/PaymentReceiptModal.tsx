import { Check, Download, FileText, Pencil, Printer, Share2, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

// Smooth scalloped circular cutouts along the bottom edge (matching reference ticket)
const SCALLOP_BOTTOM_MASK: React.CSSProperties = {
  WebkitMaskImage:
    'radial-gradient(circle 10px at 50% 100%, transparent 0, transparent 9.5px, #000 10px)',
  maskImage:
    'radial-gradient(circle 10px at 50% 100%, transparent 0, transparent 9.5px, #000 10px)',
  WebkitMaskSize: '50px 100%',
  maskSize: '50px 100%',
  WebkitMaskRepeat: 'repeat-x',
  maskRepeat: 'repeat-x',
  WebkitMaskPosition: 'center bottom',
  maskPosition: 'center bottom',
};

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
  const [fitScale, setFitScale] = useState(1);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const ticketRef = useRef<HTMLDivElement | null>(null);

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

  // Dynamically scale the ticket + printer so 100% fits cleanly on every screen height without clipping or scrolling
  useLayoutEffect(() => {
    const recalc = () => {
      const stage = stageRef.current;
      const ticket = ticketRef.current;
      if (!stage || !ticket) return;
      const availH = stage.clientHeight - 8;
      const availW = stage.clientWidth - 28;
      const neededH = ticket.offsetHeight;
      const neededW = ticket.offsetWidth;
      if (availH <= 0 || neededH <= 0) return;
      const scaleH = availH / neededH;
      const scaleW = neededW > 0 ? availW / neededW : 1;
      const next = Math.min(1, scaleH, scaleW);
      setFitScale(Number.isFinite(next) && next > 0.35 ? next : 1);
    };

    recalc();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recalc) : null;
    if (ro) {
      if (stageRef.current) ro.observe(stageRef.current);
      if (ticketRef.current) ro.observe(ticketRef.current);
    }
    window.addEventListener('resize', recalc);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', recalc);
    };
  }, [receipt, qrUrl, confirmDelete, onEditReceipt, onDeleteReceipt]);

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
  const isMultiCheque = Boolean(receipt.cheques && receipt.cheques.length > 1);
  const modeSummary = isMultiCheque
    ? `Multi cheque (${receipt.cheques!.length})`
    : receipt.method
      ? receipt.details
        ? `${receipt.method} · ${receipt.details}`
        : receipt.method
      : '';

  return (
    <div
      className="no-print fixed inset-0 h-[100dvh] z-50 bg-[#0e1015]/92 flex flex-col justify-between"
      onClick={onClose}
    >
      {/* Fixed top bar */}
      <div
        className="w-full max-w-[392px] mx-auto flex items-center justify-between px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-1 shrink-0 relative z-20"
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

      {/* Auto-scaled center stage: guarantees full receipt + printer never get cut on any phone */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 flex items-center justify-center px-3 py-1 relative z-10"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={ticketRef}
          className="w-[318px] max-w-full flex flex-col items-center origin-center will-change-transform"
          style={fitScale < 0.995 ? { transform: `scale(${fitScale})` } : undefined}
        >
          {/* Receipt ticket viewport (pinch-to-zoom enabled strictly on ticket) */}
          <PinchZoomArea className="w-full rounded-t-[20px]">
            <div className="relative w-full overflow-hidden rounded-t-[20px]">
              <div
                key={printRun}
                style={SCALLOP_BOTTOM_MASK}
                className="anim-receipt-print bg-white relative text-[#14151a] rounded-t-[20px] mx-auto pb-4 shadow-[0_20px_38px_rgba(0,0,0,0.34)]"
              >
                {/* Top centered business logo / crisp check badge */}
                <div className="px-4 pt-3.5 pb-2 text-center">
                  {receipt.businessLogo ? (
                    <div className="w-9 h-9 rounded-full border border-[#e7eaf1] bg-white overflow-hidden mx-auto mb-1.5 shadow-sm">
                      <img
                        src={receipt.businessLogo}
                        alt={receipt.businessName || 'Business logo'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#ecfdf5] border border-[#a7f3d0] grid place-items-center mx-auto mb-1.5">
                      <Check className="w-4.5 h-4.5 text-[#059669] stroke-[2.8]" />
                    </div>
                  )}
                  <h3 className="text-[17px] font-extrabold tracking-tight leading-tight text-[#14151a]">
                    Thank you!
                  </h3>
                  <p className="text-[10.5px] font-medium text-[#7a7e8c] mt-0.5 leading-snug">
                    Payment received successfully
                  </p>
                </div>

                {/* Mid dashed perforation with smooth semicircle edge cutouts */}
                <div className="relative flex items-center">
                  <div className="w-2.5 h-4 rounded-r-full bg-[#13151b] shrink-0" />
                  <div className="flex-1 border-t border-dashed border-[#dfe3ec] mx-1.5" />
                  <div className="w-2.5 h-4 rounded-l-full bg-[#13151b] shrink-0" />
                </div>

                {/* Compact 2-column uppercase label / bold value details */}
                <div className="px-4 pt-2 pb-2 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[9px] font-semibold tracking-wider text-[#7a7e8c] uppercase">
                        Receipt ID
                      </div>
                      <div className="text-[12.5px] font-bold text-[#14151a] tabular-nums leading-tight mt-0.5">
                        {receipt.receiptNo}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[9px] font-semibold tracking-wider text-[#7a7e8c]">
                        Amount
                      </div>
                      <div className="text-[14px] font-extrabold text-[#059669] tabular-nums leading-tight mt-0.5">
                        {M(receipt.received)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[9px] font-semibold tracking-wider text-[#7a7e8c] uppercase">
                        Date &amp; Time
                      </div>
                      <div className="text-[11.5px] font-bold text-[#14151a] tabular-nums leading-tight mt-0.5">
                        {receipt.dateLabel}
                        {receipt.timeLabel ? ` · ${receipt.timeLabel}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[9px] font-semibold tracking-wider text-[#7a7e8c] uppercase">
                        Prev Bal
                      </div>
                      <div className="text-[11.5px] font-bold text-[#14151a] tabular-nums leading-tight mt-0.5">
                        {M(receipt.previousBalance)}
                      </div>
                    </div>
                  </div>

                  {/* Soft rounded party & balance pill card */}
                  <div className="rounded-[12px] bg-[#f4f6fa] px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <div className="relative flex items-center shrink-0 w-8 h-5">
                        <span className="w-[16px] h-[16px] rounded-full bg-[#eab308] block" />
                        <span className="w-[16px] h-[16px] rounded-full bg-[#10b981]/90 block -ml-2" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-bold text-[#14151a] leading-tight truncate">
                          {receipt.customerName}
                        </div>
                        <div
                          className={`text-[10px] font-semibold mt-0.5 truncate tabular-nums ${
                            hasDue ? 'text-[#b45309]' : 'text-[#059669]'
                          }`}
                        >
                          {hasDue ? `Bal. ${M(receipt.currentBalance)}` : 'Settled'}
                          {modeSummary ? ` · ${modeSummary}` : ''}
                        </div>
                      </div>
                    </div>

                    {isMultiCheque && (
                      <div className="mt-1.5 pt-1.5 border-t border-[#e1e5ef] max-h-[84px] overflow-y-auto space-y-1">
                        <div className="text-[8.5px] font-bold tracking-wider uppercase text-[#7a7e8c]">
                          Cheque Breakdown
                        </div>
                        {receipt.cheques!.map((chq, i) => {
                          const fmtDate = chq.chequeDate
                            ? chq.chequeDate.split('-').reverse().join('-')
                            : '';
                          const sub = [chq.chequeBank || '', fmtDate].filter(Boolean).join(' · ');
                          return (
                            <div
                              key={`${chq.chequeNumber || 'c'}_${i}`}
                              className="flex items-start justify-between gap-2 text-[10px] leading-tight"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-[#14151a] truncate">
                                  Chq {i + 1}
                                  {chq.chequeNumber ? ` · #${chq.chequeNumber}` : ''}
                                </div>
                                {sub && (
                                  <div className="text-[9px] font-medium text-[#7a7e8c] truncate">
                                    {sub}
                                  </div>
                                )}
                              </div>
                              <span className="font-bold text-[#059669] tabular-nums shrink-0">
                                {M(chq.amount)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Compact business name + signature */}
                  <div className="text-center">
                    <div className="text-[10.5px] font-bold text-[#14151a] truncate">
                      For: {receipt.businessName || 'Authorized Business'}
                    </div>
                    {receipt.signatureDataUrl ? (
                      <img
                        src={receipt.signatureDataUrl}
                        alt="Authorized Signatory"
                        className="h-5 mx-auto mt-0.5 object-contain mix-blend-multiply"
                      />
                    ) : null}
                    <div className="text-[9px] font-medium text-[#7a7e8c]">
                      Authorized Signatory
                      {receipt.businessPhone ? ` · ${receipt.businessPhone}` : ''}
                    </div>
                  </div>
                </div>

                {/* Lower light dashed perforation */}
                <div className="border-t-2 border-dashed border-[#eceff5]" />

                {/* Centered scannable QR code */}
                <div
                  key={`qr-${printRun}`}
                  className="anim-receipt-greeting px-4 pt-2.5 pb-1 flex flex-col items-center text-center"
                >
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="Payment receipt QR code"
                      className="w-[70px] h-[70px] rounded-[4px]"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ) : (
                    <div className="w-[70px] h-[70px] rounded-[4px] bg-[#f1f3f8] animate-pulse" />
                  )}
                  <p className="text-[9px] font-medium text-[#7a7e8c] mt-1">
                    Scan QR to verify receipt
                  </p>
                </div>
              </div>

              {/* Subtle cast shadow at the golden printer slot opening */}
              <div className="pointer-events-none absolute left-0 right-0 bottom-0 h-2.5 bg-gradient-to-t from-black/24 via-black/6 to-transparent" />
            </div>
          </PinchZoomArea>

          {/* Compact Brushed Luxury Golden Thermal Printer Chassis */}
          <div className="gold-printer-chassis relative w-[105%] rounded-[14px] px-3.5 py-2 z-10">
            <div className="pointer-events-none absolute inset-x-4 top-[1px] h-px bg-gradient-to-r from-transparent via-[#fff8dc]/90 to-transparent" />
            <div className="w-full h-2 rounded-full bg-[#1a1409] border border-[#6e4f12]/60 shadow-[inset_0_2px_4px_rgba(0,0,0,0.92)] mb-1 flex items-center justify-center overflow-hidden">
              <div className="w-[92%] h-px bg-gradient-to-r from-transparent via-[#f6df98]/40 to-transparent" />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] font-bold text-[#3f2c08]/80 tracking-tight">
                Thermal Receipt Printer
              </span>
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#4a340a]/45" />
                <span
                  key={`led-${printRun}`}
                  className="w-2 h-2 rounded-full anim-printer-led shrink-0 border border-[#3d2b07]/35"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed bottom controls — PDF/Image/Share + Edit/Delete always visible with zero scrolling */}
      <div
        className="w-full max-w-[348px] mx-auto px-4 pt-1.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] space-y-1.5 shrink-0 relative z-20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleDownloadPdf()}
            className="flex-1 py-2 rounded-full text-xs font-bold bg-white/12 text-white border border-white/22 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
          >
            <FileText className="w-3.5 h-3.5" />
            {busy === 'pdf' ? 'Saving…' : 'PDF'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleDownloadPng()}
            className="flex-1 py-2 rounded-full text-xs font-bold bg-white/12 text-white border border-white/22 cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {busy === 'png' ? 'Saving…' : 'Image'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleShare()}
            className="flex-1 py-2 rounded-full text-xs font-bold text-[#2b1e05] cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition disabled:opacity-60 shadow-lg"
            style={{
              background: 'linear-gradient(135deg, #f7df96 0%, #c9962a 100%)',
            }}
          >
            <Share2 className="w-3.5 h-3.5" />
            {busy === 'share' ? 'Sharing…' : 'Share'}
          </button>
        </div>

        {(onEditReceipt || onDeleteReceipt) && (
          <div className="w-full">
            {confirmDelete ? (
              <div className="w-full rounded-[14px] bg-[#2a1215]/95 border border-rose-400/40 px-3 py-1.5 flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-rose-100">
                  Delete this receipt?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy === 'delete'}
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1 rounded-[10px] text-[11px] font-bold bg-white/12 text-white cursor-pointer active:scale-95 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy === 'delete'}
                    onClick={() => void handleConfirmDelete()}
                    className="px-3 py-1 rounded-[10px] text-[11px] font-bold bg-rose-500 text-white cursor-pointer active:scale-95 transition disabled:opacity-60"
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
  );
}
