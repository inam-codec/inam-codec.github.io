import {
  type BillRecord,
  type BusinessProfile,
  type ChequeItem,
  type LedgerPayMethod,
  type LedgerPaymentEntry,
} from '../types/billing';
import { downloadBlob, N, R } from './format';
import {
  type ReceiptData,
  receiptCanvasToPngBlob,
  renderPaymentReceiptCanvas,
} from './receiptRenderer';

export function formatReceiptDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function formatTimeFromMs(ms: number): string {
  if (!ms || ms <= 0) return '';
  try {
    return new Date(ms)
      .toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
      .toUpperCase();
  } catch {
    return '';
  }
}

function getBillMs(bill: BillRecord): number {
  const ts = bill.createdAt;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return 0;
}

function getPaymentMs(p: LedgerPaymentEntry): number {
  if (p.createdAt && typeof p.createdAt.toMillis === 'function') return p.createdAt.toMillis();
  return p.createdAtMs || 0;
}

export function paymentDetailsText(p: LedgerPaymentEntry): string {
  const parts: string[] = [];
  if (p.method === 'UPI' && p.referenceId) parts.push(`Ref: ${p.referenceId}`);
  if (p.method === 'Cheque') {
    if (p.cheques && p.cheques.length > 1) {
      parts.push(`Multi cheque (${p.cheques.length})`);
    } else {
      if (p.chequeNumber) parts.push(`Chq #${p.chequeNumber}`);
      if (p.chequeBank) parts.push(p.chequeBank);
      if (p.chequeDate) parts.push(formatReceiptDate(p.chequeDate));
    }
  }
  if (p.remarks) parts.push(p.remarks);
  return parts.join(' · ');
}

export function buildLatestPartyReceipt(params: {
  partyName: string;
  partyPhone: string;
  profile: BusinessProfile;
  sales: BillRecord[];
  ledgerPayments: LedgerPaymentEntry[];
}): ReceiptData | null {
  const { partyName, partyPhone, profile, sales, ledgerPayments } = params;
  const partyKey = partyName.trim().toLowerCase();
  if (!partyKey) return null;

  const custSales = sales
    .filter((s) => s.cust.trim().toLowerCase() === partyKey)
    .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no));
  const custPayments = ledgerPayments.filter(
    (p) => p.customerName.trim().toLowerCase() === partyKey,
  );

  const opening = N(custSales[0]?.prev);
  let running = opening;

  const legacyByBill = new Map<string, LedgerPaymentEntry[]>();
  const standaloneLogs: LedgerPaymentEntry[] = [];
  for (const lp of custPayments) {
    if (lp.standalone) {
      standaloneLogs.push(lp);
    } else if (lp.billId) {
      const arr = legacyByBill.get(lp.billId);
      if (arr) arr.push(lp);
      else legacyByBill.set(lp.billId, [lp]);
    }
  }

  interface RawEvent {
    id: string;
    kind: 'bill' | 'payment' | 'opening';
    date: string;
    timeLabel: string;
    sortTs: number;
    orderRank: number;
    amount: number;
    method?: LedgerPayMethod;
    details?: string;
    cheques?: ChequeItem[];
  }

  const events: RawEvent[] = [];

  if (opening > 0 && custSales[0]) {
    events.push({
      id: `opening_${custSales[0].id}`,
      kind: 'opening',
      date: custSales[0].date,
      timeLabel: '',
      sortTs: 0,
      orderRank: 0,
      amount: R(opening),
    });
  }

  for (const bill of custSales) {
    const billMs = getBillMs(bill);
    const billLegacyLogs = [...(legacyByBill.get(bill.id) || [])].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        getPaymentMs(a) - getPaymentMs(b) ||
        a.id.localeCompare(b.id),
    );
    const sumLegacy = R(billLegacyLogs.reduce((a, p) => a + p.amount, 0));
    const billRec = R(Math.max(0, bill.total - bill.due));
    const initialRec = R(Math.max(0, billRec - sumLegacy));

    events.push({
      id: `bill_${bill.id}`,
      kind: 'bill',
      date: bill.date,
      timeLabel: formatTimeFromMs(billMs),
      sortTs: billMs,
      orderRank: 1,
      amount: bill.total,
    });

    if (initialRec > 0) {
      const initMethod: LedgerPayMethod =
        bill.pay === 'UPI' || bill.pay === 'Cheque' ? bill.pay : 'Cash';
      events.push({
        id: `initpay_${bill.id}`,
        kind: 'payment',
        date: bill.date,
        timeLabel: formatTimeFromMs(billMs),
        sortTs: billMs + 1,
        orderRank: 2,
        amount: initialRec,
        method: initMethod,
        details: '',
      });
    }

    billLegacyLogs.forEach((lp, idx) => {
      const lpMs = getPaymentMs(lp);
      events.push({
        id: `lp_${lp.id}`,
        kind: 'payment',
        date: lp.date,
        timeLabel: formatTimeFromMs(lpMs),
        sortTs: lpMs || billMs + 2 + idx,
        orderRank: 3 + idx,
        amount: R(lp.amount),
        method: lp.method || 'Cash',
        details: paymentDetailsText(lp),
        cheques: lp.cheques,
      });
    });
  }

  standaloneLogs.forEach((lp, idx) => {
    const lpMs = getPaymentMs(lp);
    events.push({
      id: `sp_${lp.id}`,
      kind: 'payment',
      date: lp.date,
      timeLabel: formatTimeFromMs(lpMs),
      sortTs: lpMs || idx,
      orderRank: 100 + idx,
      amount: R(lp.amount),
      method: lp.method || 'Cash',
      details: paymentDetailsText(lp),
      cheques: lp.cheques,
    });
  });

  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.sortTs - b.sortTs ||
      a.orderRank - b.orderRank ||
      a.id.localeCompare(b.id),
  );

  let receiptSeq = 0;
  let latest: ReceiptData | null = null;
  for (const ev of events) {
    const prevBal = R(running);
    if (ev.kind === 'opening') continue;
    if (ev.kind === 'bill') {
      running = R(running + ev.amount);
      continue;
    }
    receiptSeq += 1;
    running = R(Math.max(0, running - ev.amount));
    latest = {
      receiptNo: String(receiptSeq),
      businessName: profile.name || 'Aura Invox',
      businessPhone: profile.phone || '',
      businessGstin: profile.gstin || '',
      businessLogo: profile.logo || '',
      signatureDataUrl: profile.sign || '',
      customerName: partyName,
      customerPhone: partyPhone,
      dateLabel: formatReceiptDate(ev.date),
      timeLabel: ev.timeLabel,
      received: ev.amount,
      previousBalance: prevBal,
      currentBalance: running,
      method: ev.method,
      details: ev.details,
      cheques: ev.cheques && ev.cheques.length > 1 ? ev.cheques : undefined,
    };
  }

  return latest;
}

export async function shareMessageWithReceiptPhoto(params: {
  title: string;
  message: string;
  receipt: ReceiptData | null;
  onToast: (msg: string) => void;
  copiedToast: string;
  fallbackToast: string;
}): Promise<void> {
  const { title, message, receipt, onToast, copiedToast, fallbackToast } = params;

  if (receipt) {
    let pngBlob: Blob | null = null;
    try {
      const canvas = await renderPaymentReceiptCanvas(receipt);
      pngBlob = await receiptCanvasToPngBlob(canvas);
    } catch {
      pngBlob = null;
    }

    if (pngBlob) {
      const safeName =
        receipt.customerName.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Receipt';
      const filename = `Receipt_${safeName}_No${receipt.receiptNo}.png`;
      const file = new File([pngBlob], filename, { type: 'image/png' });

      if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            title,
            text: message,
            files: [file],
          });
          return;
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return;
        }
      }

      // Fallback when browser cannot share files directly: download PNG + copy text
      downloadBlob(filename, pngBlob);
      try {
        await navigator.clipboard.writeText(message);
        onToast(`${copiedToast} & receipt photo saved`);
        return;
      } catch {
        onToast('Receipt photo saved');
        return;
      }
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title, text: message });
      return;
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') return;
  }

  try {
    await navigator.clipboard.writeText(message);
    onToast(copiedToast);
  } catch {
    onToast(fallbackToast);
  }
}
