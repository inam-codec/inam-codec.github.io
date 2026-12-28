import { Camera, FileUp, Loader2, Sparkles, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  buildLineItemFromScan,
  prepareFileForScan,
  scanBillWithAI,
  type ScannedBillData,
} from '../lib/billScanner';
import { M, nice, R } from '../lib/format';

interface ScanBillModalProps {
  defaultMode?: 'auto' | 'sale' | 'purchase';
  businessName?: string;
  businessGstin?: string;
  onApply: (mode: 'sale' | 'purchase', scanned: ScannedBillData, attachPic: string) => void;
  onClose: () => void;
}

export function ScanBillModal({
  defaultMode = 'auto',
  businessName,
  businessGstin,
  onApply,
  onClose,
}: ScanBillModalProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [modeHint, setModeHint] = useState<'auto' | 'sale' | 'purchase'>(defaultMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [attachPic, setAttachPic] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ScannedBillData | null>(null);
  const [selectedType, setSelectedType] = useState<'sale' | 'purchase'>(
    defaultMode === 'sale' || defaultMode === 'purchase' ? defaultMode : 'purchase',
  );

  const processFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setResult(null);
    setFileName(file.name);
    setBusy(true);
    try {
      const prepared = await prepareFileForScan(file);
      setPreviewUrl(prepared.previewDataUrl);
      setAttachPic(prepared.attachPic);
      const scanned = await scanBillWithAI({
        base64: prepared.base64,
        mimeType: prepared.mimeType,
        modeHint,
        businessName,
        businessGstin,
      });
      setResult(scanned);
      setSelectedType(scanned.billType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not scan this bill.');
    } finally {
      setBusy(false);
    }
  };

  const resetScan = () => {
    setResult(null);
    setError('');
    setPreviewUrl('');
    setAttachPic('');
    setFileName('');
  };

  const computedItems = result
    ? result.items.map((it) => buildLineItemFromScan(it, result.isIgst))
    : [];
  const computedSum = R(computedItems.reduce((a, i) => a + i.total, 0));
  const totalMismatch =
    result && result.total > 0 && computedItems.length > 0 && Math.abs(computedSum - result.total) > 1;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[480px] max-h-[92vh] overflow-y-auto glass-card rounded-t-[28px] sm:rounded-[28px] p-5 anim-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[var(--acc)] text-[var(--on)] grid place-items-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">AI Bill Scanner</h3>
              <p className="text-xs text-[var(--mut)]">Scan any invoice or receipt into a bill</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--card)] grid place-items-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            void processFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          hidden
          onChange={(e) => {
            void processFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Before scan / uploading */}
        {!result && (
          <div className="space-y-3">
            <div>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-1.5">
                Bill type
              </span>
              <div className="flex gap-1.5 bg-[var(--bg)] p-1 rounded-full border border-[var(--line)]">
                {(['auto', 'purchase', 'sale'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={busy}
                    onClick={() => setModeHint(opt)}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold cursor-pointer transition ${
                      modeHint === opt
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--mut)]'
                    }`}
                  >
                    {opt === 'auto' ? 'Auto detect' : opt === 'purchase' ? 'Purchase' : 'Sale'}
                  </button>
                ))}
              </div>
            </div>

            {busy ? (
              <div className="rounded-[22px] border border-[var(--line)] bg-[var(--card)] p-6 text-center space-y-3">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Scanning bill"
                    className="max-h-40 mx-auto rounded-xl object-contain opacity-75"
                  />
                )}
                <div className="flex items-center justify-center gap-2 font-semibold text-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--acc)]" />
                  Detecting bill details…
                </div>
                <p className="text-xs text-[var(--mut)]">
                  Reading party, bill number, date, items, rates, and total.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="py-5 px-3 rounded-[22px] border border-[var(--line)] bg-[var(--card)] flex flex-col items-center gap-2 cursor-pointer active:scale-[0.98] transition"
                >
                  <div className="w-11 h-11 rounded-full bg-[var(--acc)] text-[var(--on)] grid place-items-center">
                    <Camera className="w-5 h-5" />
                  </div>
                  <span className="font-bold text-sm">Take photo</span>
                  <span className="text-[11px] text-[var(--mut)]">Use phone camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-5 px-3 rounded-[22px] border border-[var(--line)] bg-[var(--card)] flex flex-col items-center gap-2 cursor-pointer active:scale-[0.98] transition"
                >
                  <div className="w-11 h-11 rounded-full bg-[var(--ink)] text-[var(--bg)] grid place-items-center">
                    <FileUp className="w-5 h-5" />
                  </div>
                  <span className="font-bold text-sm">Upload bill</span>
                  <span className="text-[11px] text-[var(--mut)]">Image or PDF</span>
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-[var(--err)]/40 bg-[var(--err)]/10 text-[var(--err)] px-4 py-3 text-xs font-medium">
                {error}
              </div>
            )}
          </div>
        )}

        {/* Detected Bill Preview */}
        {result && (
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Scanned bill"
                  className="w-16 h-20 rounded-xl object-cover border border-[var(--line)] shrink-0"
                />
              ) : (
                <div className="w-16 h-20 rounded-xl border border-[var(--line)] bg-[var(--card)] grid place-items-center text-[10px] font-bold text-[var(--mut)] shrink-0">
                  PDF
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--mut)] truncate">
                    {fileName || 'Detected bill'}
                  </span>
                  <button
                    type="button"
                    onClick={resetScan}
                    className="text-xs font-semibold text-[var(--acc)] cursor-pointer shrink-0"
                  >
                    Scan again
                  </button>
                </div>
                <div className="flex gap-1.5 pt-1">
                  {(['purchase', 'sale'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectedType(t)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                        selectedType === t
                          ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                          : 'bg-[var(--card)] border-[var(--line)] text-[var(--mut)]'
                      }`}
                    >
                      {t === 'purchase' ? 'Purchase bill' : 'Sale bill'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {result.confidence === 'low' && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3.5 py-2.5 text-xs">
                Photo looked a bit unclear — please double-check all amounts before saving.
              </div>
            )}

            <div className="rounded-[20px] border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-1.5 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mut)] text-xs">Party</span>
                <span className="font-bold text-right truncate">
                  {result.partyName || 'Not detected'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mut)] text-xs">Bill no.</span>
                <span className="font-semibold">
                  {result.prefix || ''}
                  {result.billNo || 'Auto'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--mut)] text-xs">Date</span>
                <span className="font-semibold">{result.date ? nice(result.date) : 'Today'}</span>
              </div>
              {result.partyGstin && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--mut)] text-xs">GSTIN</span>
                  <span className="font-semibold text-xs">{result.partyGstin}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-1.5 border-t border-[var(--line)]">
                <span className="font-bold">Total</span>
                <span className="font-bold text-[var(--acc)]">
                  {M(computedItems.length > 0 ? computedSum : result.total)}
                </span>
              </div>
            </div>

            {totalMismatch && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3.5 py-2 text-xs">
                Printed total ({M(result.total)}) differs slightly from item sum ({M(computedSum)}
                ). You can adjust after opening.
              </div>
            )}

            <div className="rounded-[20px] border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2">
              <div className="text-xs font-bold text-[var(--mut)] uppercase tracking-wide">
                Items detected ({computedItems.length})
              </div>
              {computedItems.length === 0 ? (
                <p className="text-xs text-[var(--mut)]">
                  No line items detected — total amount will be pre-filled for you.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {computedItems.map((it, idx) => (
                    <div
                      key={`${it.name}-${idx}`}
                      className="flex justify-between items-start gap-2 text-xs border-b border-[var(--line)] last:border-b-0 pb-1.5 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{it.name}</div>
                        <div className="text-[var(--mut)]">
                          {it.q} {it.u} × {M(Number(it.r) || 0)}
                          {it.hsn ? ` • HSN ${it.hsn}` : ''}
                        </div>
                      </div>
                      <span className="font-bold shrink-0">{M(it.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onApply(selectedType, result, attachPic)}
              className="w-full py-3.5 rounded-full font-bold bg-[var(--acc)] text-[var(--on)] cursor-pointer active:scale-[0.98] transition"
            >
              Turn into {selectedType === 'purchase' ? 'Purchase' : 'Sale'} bill
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
