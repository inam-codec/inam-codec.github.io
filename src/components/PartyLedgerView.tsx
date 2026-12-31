import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Eye,
  FileText,
  Landmark,
  MessageCircle,
  MessageSquare,
  Plus,
  ReceiptText,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  type BillRecord,
  type BusinessProfile,
  type ChequeItem,
  type Customer,
  type LedgerPayMethod,
  type LedgerPaymentEntry,
} from '../types/billing';
import { M, N, R, rs, todayIso } from '../lib/format';
import { type ReceiptData } from '../lib/receiptRenderer';
import {
  formatReceiptDate,
  formatTimeFromMs,
  paymentDetailsText,
  shareMessageWithReceiptPhoto,
} from '../lib/shareWithReceipt';
import { PaymentReceiptModal } from './PaymentReceiptModal';

interface PartyLedgerViewProps {
  partyName: string;
  profile: BusinessProfile;
  customers: Customer[];
  sales: BillRecord[];
  ledgerPayments: LedgerPaymentEntry[];
  onSaveStandalonePayment: (
    payment: Omit<LedgerPaymentEntry, 'createdAt' | 'createdAtMs'>,
  ) => Promise<void>;
  onUpdateStandalonePayment: (
    payment: Omit<LedgerPaymentEntry, 'createdAt' | 'createdAtMs'>,
  ) => Promise<void>;
  onDeleteStandalonePayment: (id: string) => Promise<void>;
  onPreviewBill: (bill: BillRecord) => void;
  onOpenReport: (partyName: string) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
}

interface ChequeDraft {
  key: string;
  amount: string;
  number: string;
  bank: string;
  date: string;
}

function makeChequeDraft(defaultDate: string): ChequeDraft {
  return {
    key: `chq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    amount: '',
    number: '',
    bank: '',
    date: defaultDate,
  };
}

interface LedgerEntry {
  id: string;
  kind: 'bill' | 'payment' | 'opening';
  date: string;
  timeLabel: string;
  sortTs: number;
  prevBal: number;
  runningBal: number;
  amount: number;
  receiptNo?: string;
  method?: LedgerPayMethod;
  details?: string;
  cheques?: ChequeItem[];
  bill?: BillRecord;
  paymentEntry?: LedgerPaymentEntry;
  billLabel: string;
  subtitle: string;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatLedgerDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const yy = parts[0].slice(-2);
  const mm = Number(parts[1]) - 1;
  const dd = parts[2];
  if (mm < 0 || mm > 11) return isoDate;
  return `${dd} ${SHORT_MONTHS[mm]} ${yy}`;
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

function partyInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w));
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function PartyLedgerView({
  partyName,
  profile,
  customers,
  sales,
  ledgerPayments,
  onSaveStandalonePayment,
  onUpdateStandalonePayment,
  onDeleteStandalonePayment,
  onPreviewBill,
  onOpenReport,
  onBack,
  onToast,
}: PartyLedgerViewProps) {
  const [payOpen, setPayOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<LedgerPaymentEntry | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [payMethod, setPayMethod] = useState<LedgerPayMethod>('Cash');
  const [payRef, setPayRef] = useState('');
  const [chequeMode, setChequeMode] = useState<'one' | 'multi'>('one');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [multiCheques, setMultiCheques] = useState<ChequeDraft[]>(() => [
    makeChequeDraft(todayIso()),
    makeChequeDraft(todayIso()),
  ]);
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<{
    data: ReceiptData;
    paymentEntry?: LedgerPaymentEntry;
  } | null>(null);

  const partyKey = partyName.trim().toLowerCase();

  const customer = useMemo(
    () => customers.find((c) => c.name.trim().toLowerCase() === partyKey),
    [customers, partyKey],
  );

  const custSales = useMemo(
    () =>
      sales
        .filter((s) => s.cust.trim().toLowerCase() === partyKey)
        .sort((a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no)),
    [sales, partyKey],
  );

  const custPayments = useMemo(
    () => ledgerPayments.filter((p) => p.customerName.trim().toLowerCase() === partyKey),
    [ledgerPayments, partyKey],
  );

  const phone = useMemo(() => {
    if (customer?.phone) return customer.phone;
    for (let i = custSales.length - 1; i >= 0; i--) {
      if (custSales[i].cph) return custSales[i].cph;
    }
    return '';
  }, [customer, custSales]);

  // Chronological ledger (oldest -> newest) for exact Previous/Current Balance math, then reverse
  const { entries, totalDue } = useMemo(() => {
    const opening = N(custSales[0]?.prev);
    let running = opening;
    let billedSum = opening;
    let recvSum = 0;

    // Separate legacy bill-linked payments vs standalone payments (which never modify old bills)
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
      bill?: BillRecord;
      paymentEntry?: LedgerPaymentEntry;
      billLabel: string;
      subtitle: string;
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
        billLabel: 'Previous balance',
        subtitle: 'Opening due',
      });
    }

    for (const bill of custSales) {
      const billMs = getBillMs(bill);
      const billNoText = `Bill No. ${bill.pre}${bill.no}`;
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
        bill,
        billLabel: billNoText,
        subtitle: bill.cash ? 'Cash bill' : bill.due <= 0 ? 'Paid' : 'Credit bill',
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
          bill,
          billLabel: billNoText,
          subtitle: bill.pay ? `Paid with ${billNoText} · ${bill.pay}` : `Paid with ${billNoText}`,
        });
      }

      billLegacyLogs.forEach((lp, idx) => {
        const lpMs = getPaymentMs(lp);
        const det = paymentDetailsText(lp);
        events.push({
          id: `lp_${lp.id}`,
          kind: 'payment',
          date: lp.date,
          timeLabel: formatTimeFromMs(lpMs),
          sortTs: lpMs || billMs + 2 + idx,
          orderRank: 3 + idx,
          amount: R(lp.amount),
          method: lp.method || 'Cash',
          details: det,
          cheques: lp.cheques,
          bill,
          billLabel: billNoText,
          subtitle:
            lp.cheques && lp.cheques.length > 1
              ? det
              : `${lp.method || 'Cash'}${det ? ` · ${det}` : ''}`,
        });
      });
    }

    // Standalone payments never modify any old bill
    standaloneLogs.forEach((lp, idx) => {
      const lpMs = getPaymentMs(lp);
      const det = paymentDetailsText(lp);
      events.push({
        id: `sp_${lp.id}`,
        kind: 'payment',
        date: lp.date,
        timeLabel: formatTimeFromMs(lpMs),
        sortTs: lpMs || idx,
        orderRank: 100 + idx,
        amount: R(lp.amount),
        method: lp.method || 'Cash',
        details: det,
        cheques: lp.cheques,
        paymentEntry: lp,
        billLabel: 'Payment-In',
        subtitle:
          lp.cheques && lp.cheques.length > 1
            ? det
            : `${lp.method || 'Cash'}${det ? ` · ${det}` : ''}`,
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
    const asc: LedgerEntry[] = events.map((ev) => {
      const prevBal = R(running);
      if (ev.kind === 'opening') {
        billedSum = R(billedSum);
        return {
          id: ev.id,
          kind: ev.kind,
          date: ev.date,
          timeLabel: ev.timeLabel,
          sortTs: ev.sortTs,
          prevBal: 0,
          runningBal: prevBal,
          amount: ev.amount,
          billLabel: ev.billLabel,
          subtitle: ev.subtitle,
        };
      }
      if (ev.kind === 'bill') {
        running = R(running + ev.amount);
        billedSum = R(billedSum + ev.amount);
        return {
          id: ev.id,
          kind: ev.kind,
          date: ev.date,
          timeLabel: ev.timeLabel,
          sortTs: ev.sortTs,
          prevBal,
          runningBal: running,
          amount: ev.amount,
          bill: ev.bill,
          billLabel: ev.billLabel,
          subtitle: ev.subtitle,
        };
      }
      receiptSeq += 1;
      running = R(Math.max(0, running - ev.amount));
      recvSum = R(recvSum + ev.amount);
      return {
        id: ev.id,
        kind: ev.kind,
        date: ev.date,
        timeLabel: ev.timeLabel,
        sortTs: ev.sortTs,
        prevBal,
        runningBal: running,
        amount: ev.amount,
        receiptNo: String(receiptSeq),
        method: ev.method,
        details: ev.details,
        cheques: ev.cheques && ev.cheques.length > 1 ? ev.cheques : undefined,
        bill: ev.bill,
        paymentEntry: ev.paymentEntry,
        billLabel: ev.billLabel,
        subtitle: ev.subtitle,
      };
    });

    const billDueSum =
      custSales.length > 0 ? R(custSales.reduce((a, s) => a + s.due, N(custSales[0]?.prev))) : 0;
    const standaloneSum = R(standaloneLogs.reduce((a, p) => a + p.amount, 0));
    const finalDue = R(Math.max(0, billDueSum - standaloneSum));

    return {
      entries: [...asc].reverse(),
      totalDue: finalDue,
      totalBilled: billedSum,
      totalReceived: recvSum,
    };
  }, [custSales, custPayments]);

  // Group display entries by date for centered date dividers
  const grouped = useMemo(() => {
    const groups: Array<{ date: string; items: LedgerEntry[] }> = [];
    for (const entry of entries) {
      const last = groups[groups.length - 1];
      if (!last || last.date !== entry.date) {
        groups.push({ date: entry.date, items: [entry] });
      } else {
        last.items.push(entry);
      }
    }
    return groups;
  }, [entries]);

  const isSettled = totalDue <= 0;
  const businessLabel = profile.name || 'Our Store';
  const shareMessageText = isSettled
    ? `Hi ${partyName}, thank you! All your bills with ${businessLabel} are fully paid and your balance is cleared. We appreciate your business!`
    : `Hi ${partyName}, a gentle reminder that ${rs(totalDue)} is pending with ${businessLabel}. Please arrange the payment at your convenience. Thank you!`;

  const latestReceipt = useMemo<ReceiptData | null>(() => {
    const latestPay = entries.find((e) => e.kind === 'payment');
    if (!latestPay) return null;
    return {
      receiptNo: latestPay.receiptNo || '1',
      businessName: profile.name || 'Aura Invox',
      businessPhone: profile.phone || '',
      businessGstin: profile.gstin || '',
      businessLogo: profile.logo || '',
      signatureDataUrl: profile.sign || '',
      customerName: partyName,
      customerPhone: phone,
      dateLabel: formatReceiptDate(latestPay.date),
      timeLabel: latestPay.timeLabel,
      received: latestPay.amount,
      previousBalance: latestPay.prevBal,
      currentBalance: latestPay.runningBal,
      invoiceNo: latestPay.bill ? `${latestPay.bill.pre}${latestPay.bill.no}` : undefined,
      billTotal: latestPay.bill ? latestPay.bill.total : undefined,
      method: latestPay.method,
      details: latestPay.details,
      cheques: latestPay.cheques && latestPay.cheques.length > 1 ? latestPay.cheques : undefined,
    };
  }, [entries, profile, partyName, phone]);

  const handleReminder = async () => {
    await shareMessageWithReceiptPhoto({
      title: isSettled ? `All bills paid — ${partyName}` : `Payment reminder — ${partyName}`,
      message: shareMessageText,
      receipt: latestReceipt,
      onToast,
      copiedToast: isSettled
        ? `Paid confirmation copied for ${partyName}`
        : `Reminder copied for ${partyName}`,
      fallbackToast: isSettled
        ? `${partyName}: all bills are paid`
        : `Due for ${partyName}: ${rs(totalDue)}`,
    });
  };

  const handleSms = async () => {
    const cleanPhone = phone.replace(/[^\d+]/g, '');
    if (cleanPhone) {
      window.location.href = `sms:${cleanPhone}?body=${encodeURIComponent(shareMessageText)}`;
      return;
    }
    try {
      await navigator.clipboard.writeText(shareMessageText);
      onToast('No phone saved — SMS text copied');
    } catch {
      onToast('Add a phone number for this customer to send SMS.');
    }
  };

  const openPaySheet = () => {
    if (totalDue <= 0) {
      onToast(`${partyName} has no pending balance.`);
      return;
    }
    const today = todayIso();
    setEditingPayment(null);
    setPayAmount('');
    setPayDate(today);
    setPayMethod('Cash');
    setPayRef('');
    setChequeMode('one');
    setChequeNo('');
    setChequeBank('');
    setChequeDate('');
    setMultiCheques([makeChequeDraft(today), makeChequeDraft(today)]);
    setPayNote('');
    setPayOpen(true);
  };

  const openEditReceiptSheet = (lp: LedgerPaymentEntry) => {
    const today = todayIso();
    setActiveReceipt(null);
    setEditingPayment(lp);
    setPayAmount(String(lp.amount));
    setPayDate(lp.date || today);
    setPayMethod(lp.method === 'UPI' || lp.method === 'Cheque' ? lp.method : 'Cash');
    setPayRef(lp.referenceId || '');
    if (lp.method === 'Cheque' && lp.cheques && lp.cheques.length > 1) {
      setChequeMode('multi');
      setMultiCheques(
        lp.cheques.map((c, idx) => ({
          key: `chq_edit_${idx}_${Date.now()}`,
          amount: String(c.amount),
          number: c.chequeNumber || '',
          bank: c.chequeBank || '',
          date: c.chequeDate || lp.date || today,
        })),
      );
      setChequeNo('');
      setChequeBank('');
      setChequeDate('');
    } else {
      setChequeMode('one');
      setMultiCheques([makeChequeDraft(lp.date || today), makeChequeDraft(lp.date || today)]);
      setChequeNo(lp.chequeNumber || '');
      setChequeBank(lp.chequeBank || '');
      setChequeDate(lp.chequeDate || '');
    }
    setPayNote(lp.remarks || '');
    setPayOpen(true);
  };

  const handleDeleteReceipt = async (lp: LedgerPaymentEntry) => {
    await onDeleteStandalonePayment(lp.id);
    setActiveReceipt(null);
    onToast('Receipt deleted');
  };

  const isMultiCheque = payMethod === 'Cheque' && chequeMode === 'multi';
  const maxAllowedAmount = editingPayment ? R(totalDue + editingPayment.amount) : totalDue;

  const multiChequeTotal = R(
    multiCheques.reduce((sum, chq) => sum + Math.max(0, N(chq.amount)), 0),
  );
  const enteredNum = isMultiCheque ? multiChequeTotal : R(N(payAmount));
  const previewNewBal = R(Math.max(0, maxAllowedAmount - (enteredNum > 0 ? enteredNum : 0)));

  const handleSavePay = async () => {
    if (savingPay) return;
    const refBillId = custSales[custSales.length - 1]?.id || 'ledger_payment';

    if (isMultiCheque) {
      const validCheques = multiCheques
        .map((c) => ({ ...c, amt: R(N(c.amount)) }))
        .filter((c) => c.amt > 0);
      if (validCheques.length === 0) {
        onToast('Enter an amount for at least one cheque.');
        return;
      }
      const sum = R(validCheques.reduce((acc, c) => acc + c.amt, 0));
      if (sum > maxAllowedAmount) {
        onToast(`Total cheques (${rs(sum)}) cannot exceed pending balance (${rs(maxAllowedAmount)}).`);
        return;
      }
      const chequeItems: ChequeItem[] = validCheques.map((c) => ({
        amount: c.amt,
        chequeNumber: c.number.trim(),
        chequeBank: c.bank.trim(),
        chequeDate: c.date || '',
      }));
      const firstDate = validCheques.find((c) => c.date)?.date || payDate || todayIso();
      setSavingPay(true);
      try {
        if (editingPayment) {
          await onUpdateStandalonePayment({
            id: editingPayment.id,
            billId: editingPayment.billId || refBillId,
            billNo: editingPayment.billNo || 'Payment-In',
            customerName: partyName,
            amount: sum,
            date: firstDate,
            method: 'Cheque',
            referenceId: '',
            remarks: payNote.trim(),
            chequeNumber: chequeItems.length === 1 ? chequeItems[0].chequeNumber || '' : '',
            chequeBank: chequeItems.length === 1 ? chequeItems[0].chequeBank || '' : '',
            chequeDate: chequeItems.length === 1 ? chequeItems[0].chequeDate || '' : '',
            cheques: chequeItems.length > 1 ? chequeItems : undefined,
            standalone: true,
          });
          setPayOpen(false);
          setEditingPayment(null);
          setPayAmount('');
          onToast('Receipt updated');
        } else {
          await onSaveStandalonePayment({
            id: `lp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            billId: refBillId,
            billNo: 'Payment-In',
            customerName: partyName,
            amount: sum,
            date: firstDate,
            method: 'Cheque',
            referenceId: '',
            remarks: payNote.trim(),
            chequeNumber: chequeItems.length === 1 ? chequeItems[0].chequeNumber || '' : '',
            chequeBank: chequeItems.length === 1 ? chequeItems[0].chequeBank || '' : '',
            chequeDate: chequeItems.length === 1 ? chequeItems[0].chequeDate || '' : '',
            cheques: chequeItems.length > 1 ? chequeItems : undefined,
            standalone: true,
          });
          setPayOpen(false);
          setPayAmount('');
          onToast(
            chequeItems.length > 1
              ? `Recorded multi cheque (${chequeItems.length}) · ${rs(sum)}`
              : `Recorded ${rs(sum)} cheque`,
          );
        }
      } finally {
        setSavingPay(false);
      }
      return;
    }

    const amt = R(N(payAmount));
    if (amt <= 0) {
      onToast('Enter a payment amount.');
      return;
    }
    if (amt > maxAllowedAmount) {
      onToast(`Amount cannot exceed pending balance (${rs(maxAllowedAmount)}).`);
      return;
    }
    setSavingPay(true);
    try {
      if (editingPayment) {
        await onUpdateStandalonePayment({
          id: editingPayment.id,
          billId: editingPayment.billId || refBillId,
          billNo: editingPayment.billNo || 'Payment-In',
          customerName: partyName,
          amount: amt,
          date: payDate || todayIso(),
          method: payMethod,
          referenceId: payMethod === 'UPI' ? payRef.trim() : '',
          remarks: payNote.trim(),
          chequeNumber: payMethod === 'Cheque' ? chequeNo.trim() : '',
          chequeBank: payMethod === 'Cheque' ? chequeBank.trim() : '',
          chequeDate: payMethod === 'Cheque' ? chequeDate : '',
          standalone: true,
        });
        setPayOpen(false);
        setEditingPayment(null);
        setPayAmount('');
        onToast('Receipt updated');
      } else {
        await onSaveStandalonePayment({
          id: `lp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          billId: refBillId,
          billNo: 'Payment-In',
          customerName: partyName,
          amount: amt,
          date: payDate || todayIso(),
          method: payMethod,
          referenceId: payMethod === 'UPI' ? payRef.trim() : '',
          remarks: payNote.trim(),
          chequeNumber: payMethod === 'Cheque' ? chequeNo.trim() : '',
          chequeBank: payMethod === 'Cheque' ? chequeBank.trim() : '',
          chequeDate: payMethod === 'Cheque' ? chequeDate : '',
          standalone: true,
        });
        setPayOpen(false);
        setPayAmount('');
        onToast(`Recorded ${rs(amt)} payment (${payMethod})`);
      }
    } finally {
      setSavingPay(false);
    }
  };

  return (
    <>
      <section className="pay-ui pb-32 anim-rise text-[var(--ink)]">
        {/* Top Navigation Row (floating circular white glass buttons like reference UIs) */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="ldg-icon-circle w-11 h-11 rounded-full grid place-items-center text-[var(--ink)] cursor-pointer shrink-0 active:scale-95 transition-transform duration-100"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-[17px] font-bold tracking-tight truncate flex-1 text-center">
            {partyName}
          </h2>
          <div className="w-11 h-11 shrink-0" aria-hidden="true" />
        </div>

        {/* Frosted White Hero Sheet with Luminous Golden/Green Morphic Balance Card */}
        <div className="ldg-white-card rounded-[26px] overflow-hidden mb-5 p-4 space-y-3.5">
          {/* Party identity row */}
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-[14px] grid place-items-center text-sm font-bold shrink-0 ${
                totalDue > 0 ? 'ldg-morph-gold' : 'ldg-morph-green'
              }`}
              style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
            >
              {partyInitials(partyName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[17px] font-bold tracking-tight text-[var(--ink)] truncate">
                {partyName}
              </div>
              <div className="text-xs font-medium text-[var(--mut)] truncate mt-0.5">
                {phone || 'Customer ledger'}
              </div>
            </div>
          </div>

          {/* Luminous Morphic Balance Card (Golden = Due, Green = Settled) */}
          <div
            className={`rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3 ${
              totalDue > 0 ? 'ldg-morph-gold' : 'ldg-morph-green'
            }`}
          >
            <div className="min-w-0">
              <div
                className="text-xs font-semibold opacity-85"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {totalDue > 0 ? 'Balance due' : 'Account status'}
              </div>
              <div
                className="pay-mono text-[28px] font-bold tracking-tight leading-tight mt-0.5 break-words"
                style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {totalDue > 0 ? rs(totalDue) : 'Settled'}
              </div>
            </div>
            <span
              className="text-xs font-bold shrink-0"
              style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
            >
              {totalDue > 0 ? 'Pending' : 'All clear'}
            </span>
          </div>

          {/* Rounded-rectangle quick action strip */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onOpenReport(partyName)}
              className="ldg-white-pill h-11 rounded-[14px] flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--ink)] cursor-pointer active:scale-95 transition-transform duration-100"
            >
              <FileText className="w-3.5 h-3.5" />
              Report
            </button>
            <button
              type="button"
              onClick={() => void handleReminder()}
              className="ldg-white-pill h-11 rounded-[14px] flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer active:scale-95 transition-transform duration-100"
              style={{ color: totalDue > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {totalDue > 0 ? 'Reminder' : 'Paid note'}
            </button>
            <button
              type="button"
              onClick={() => void handleSms()}
              className="ldg-white-pill h-11 rounded-[14px] flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--ink)] cursor-pointer active:scale-95 transition-transform duration-100"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              SMS
            </button>
          </div>
        </div>

        {/* Column labels */}
        {entries.length > 0 && (
          <div className="grid grid-cols-[1fr_86px_98px] items-center pl-4 pr-3.5 pb-2 text-[11px] font-semibold text-[var(--mut)]">
            <span>Entries</span>
            <span className="text-right pr-2">Bill</span>
            <span className="text-right pr-1">Received</span>
          </div>
        )}

        {/* 3-column ledger rows inside white rounded rectangles with Golden/Green morphic glass zones */}
        <div className="space-y-3.5">
          {grouped.map((group) => (
            <div key={group.date} className="space-y-2.5">
              <div className="text-center">
                <span className="ldg-white-pill inline-block px-3.5 py-1 rounded-[10px] text-[11px] font-semibold text-[var(--mut)]">
                  {formatLedgerDate(group.date)}
                </span>
              </div>

              {group.items.map((entry, idx) => {
                const isPayment = entry.kind === 'payment';
                const isBillOrOpening = entry.kind === 'bill' || entry.kind === 'opening';
                const delayMs = Math.min(idx * 10, 60);

                return (
                  <div
                    key={entry.id}
                    style={{ animationDelay: `${delayMs}ms` }}
                    className={`ldg-white-pill list-row-opt rounded-[20px] border overflow-hidden anim-rise ${
                      isPayment ? 'ldg-row-green' : 'ldg-row-gold'
                    }`}
                  >
                    <div className="grid grid-cols-[1fr_86px_98px] items-stretch min-h-[70px]">
                      {/* Left: Date/time + Balance + subtitle */}
                      <div className="pl-4 pr-2.5 py-2.5 flex flex-col justify-center gap-0.5 min-w-0">
                        <div className="text-[11.5px] font-bold text-[var(--ink)] truncate">
                          {formatLedgerDate(entry.date)}
                          {entry.timeLabel ? ` · ${entry.timeLabel}` : ''}
                        </div>
                        <div className="pay-mono text-[11px] font-semibold">
                          <span
                            style={{
                              color: entry.runningBal > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)',
                            }}
                          >
                            Bal. {rs(entry.runningBal)}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-[var(--mut)] truncate">
                          {isPayment ? entry.subtitle : entry.billLabel}
                        </div>
                      </div>

                      {/* Middle: Bill amount (Golden glassmorphism) + Bill Preview button */}
                      <div
                        className={`px-2 py-2.5 flex flex-col items-end justify-center gap-1 border-l border-[color-mix(in_srgb,var(--line)_55%,transparent)] ${
                          isBillOrOpening ? 'ldg-morph-gold-zone' : ''
                        }`}
                      >
                        {isBillOrOpening && (
                          <>
                            <span
                              className="pay-mono text-[13px] font-bold leading-tight text-right break-words"
                              style={{ color: 'var(--ldg-bill)' }}
                            >
                              {rs(entry.amount)}
                            </span>
                            {entry.kind === 'bill' && entry.bill && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPreviewBill(entry.bill!);
                                }}
                                className="ldg-morph-bill-btn inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] text-[10.5px] font-bold cursor-pointer active:scale-95 transition-transform duration-100 whitespace-nowrap"
                              >
                                <Eye className="w-2.5 h-2.5" />
                                Preview
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      {/* Right: Payment received (Green glassmorphism) + Receipt */}
                      <div
                        className={`pl-2 pr-3.5 py-2.5 flex flex-col items-end justify-center gap-1 border-l border-[color-mix(in_srgb,var(--line)_55%,transparent)] ${
                          isPayment ? 'ldg-morph-green-zone' : ''
                        }`}
                      >
                        {isPayment && (
                          <>
                            <span
                              className="pay-mono text-[13px] font-bold leading-tight text-right break-words"
                              style={{ color: 'var(--ldg-pay)' }}
                            >
                              {rs(entry.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveReceipt({
                                  paymentEntry: entry.paymentEntry,
                                  data: {
                                    receiptNo: entry.receiptNo || '1',
                                    businessName: profile.name || 'Aura Invox',
                                    businessPhone: profile.phone || '',
                                    businessGstin: profile.gstin || '',
                                    businessLogo: profile.logo || '',
                                    signatureDataUrl: profile.sign || '',
                                    customerName: partyName,
                                    customerPhone: phone,
                                    dateLabel: formatReceiptDate(entry.date),
                                    timeLabel: entry.timeLabel,
                                    received: entry.amount,
                                    previousBalance: entry.prevBal,
                                    currentBalance: entry.runningBal,
                                    invoiceNo: entry.bill
                                      ? `${entry.bill.pre}${entry.bill.no}`
                                      : undefined,
                                    billTotal: entry.bill ? entry.bill.total : undefined,
                                    method: entry.method,
                                    details: entry.details,
                                    cheques: entry.cheques,
                                  },
                                });
                              }}
                              className="ldg-morph-receipt-btn inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] text-[10.5px] font-bold cursor-pointer active:scale-95 transition-transform duration-100 whitespace-nowrap"
                            >
                              <ReceiptText className="w-2.5 h-2.5" />
                              Receipt
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

          {entries.length === 0 && (
            <div className="ldg-white-pill rounded-[20px] px-6 py-6 text-center text-sm text-[var(--mut)]">
              No bills yet for {partyName}. Add a sale to see it here automatically.
            </div>
          )}
        </div>
      </section>

      {/* Single floating emerald morphic Pay button at bottom right corner */}
      {totalDue > 0 && !payOpen && (
        <div className="no-print fixed left-0 right-0 bottom-[calc(2rem+env(safe-area-inset-bottom))] z-20 pointer-events-none">
          <div className="max-w-[480px] mx-auto px-4 flex justify-end">
            <button
              type="button"
              onClick={openPaySheet}
              className="pay-ui ldg-morph-cta-green pointer-events-auto px-6 py-3.5 rounded-[18px] font-bold text-sm active:scale-95 transition-transform duration-100 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Pay
            </button>
          </div>
        </div>
      )}

      {/* Frosted White Glass Payment Sheet with Golden/Green Morphic Indicators */}
      {payOpen && (
        <div
          className="pay-ui fixed inset-0 z-50 bg-black/48 flex items-end justify-center p-0"
          onClick={() => !savingPay && setPayOpen(false)}
        >
          <div
            className="ldg-white-card w-full max-w-[480px] max-h-[90dvh] overflow-y-auto rounded-t-[32px] px-5 pt-2.5 pb-[calc(1.6rem+env(safe-area-inset-bottom))] anim-sheet space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle */}
            <div className="w-10 h-1 rounded-full bg-[var(--line)] mx-auto" />

            {/* Clean header */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-bold tracking-tight leading-tight">
                  {editingPayment ? 'Edit Receipt' : 'Record Payment'}
                </h3>
                <p className="text-xs text-[var(--mut)] truncate mt-0.5">{partyName}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={savingPay}
                onClick={() => {
                  setPayOpen(false);
                  setEditingPayment(null);
                }}
                className="ldg-icon-circle w-10 h-10 rounded-full grid place-items-center text-[var(--ink)] cursor-pointer shrink-0 active:scale-95 transition-transform duration-150"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Hero Amount Input / Multi-Cheque Live Total */}
            <div
              className={`rounded-[22px] px-4 pt-4 pb-3.5 ${
                previewNewBal > 0 ? 'ldg-morph-gold' : 'ldg-morph-green'
              }`}
            >
              <div
                className="text-[11px] font-semibold text-center mb-1 opacity-85"
                style={{ color: previewNewBal > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
              >
                {isMultiCheque
                  ? `Total of ${multiCheques.filter((c) => N(c.amount) > 0).length} cheque${multiCheques.filter((c) => N(c.amount) > 0).length === 1 ? '' : 's'}`
                  : 'Amount received'}
              </div>

              {isMultiCheque ? (
                <div className="pay-mono text-center text-4xl font-extrabold tracking-tight text-[var(--ink)] leading-tight">
                  {rs(multiChequeTotal)}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-1.5">
                    <span
                      className="text-2xl font-bold opacity-80"
                      style={{ color: previewNewBal > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
                    >
                      ₹
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="0"
                      aria-label="Amount received"
                      className="w-44 bg-transparent text-center text-4xl font-extrabold tracking-tight text-[var(--ink)] placeholder:text-[var(--mut)]/45 focus:outline-none tabular-nums"
                      autoFocus
                    />
                  </div>

                  {/* Quick percentage chips */}
                  <div className="flex items-center justify-center gap-2 mt-3">
                    {(
                      [
                        ['25%', R(maxAllowedAmount * 0.25)],
                        ['50%', R(maxAllowedAmount * 0.5)],
                        ['Full due', R(maxAllowedAmount)],
                      ] as const
                    ).map(([label, val]) => {
                      const active = enteredNum > 0 && Math.abs(enteredNum - val) < 0.01;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setPayAmount(String(val))}
                          className={`px-3.5 py-1.5 rounded-[12px] text-[11px] font-bold cursor-pointer active:scale-95 transition-transform duration-100 whitespace-nowrap ${
                            active ? 'ldg-morph-cta-green' : 'ldg-white-pill text-[var(--ink)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Compact balance flow */}
              <div className="flex items-center justify-center gap-2 mt-3 pt-2.5 border-t border-[color-mix(in_srgb,var(--ink)_12%,transparent)] text-xs tabular-nums">
                <span className="text-[var(--ink)]/70 font-medium">{M(maxAllowedAmount)}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--ink)]/60 shrink-0" />
                <span
                  className="font-bold"
                  style={{ color: previewNewBal > 0 ? 'var(--ldg-bill)' : 'var(--ldg-pay)' }}
                >
                  {previewNewBal > 0 ? `${M(previewNewBal)} left` : 'Settled'}
                </span>
              </div>
            </div>

            {/* Segmented Payment Mode Selector with GPU-accelerated sliding indicator */}
            <div>
              <span className="block text-xs font-semibold text-[var(--mut)] mb-2">
                Payment method
              </span>
              <div className="relative grid grid-cols-3 p-1 rounded-[16px] ldg-white-pill">
                <div
                  aria-hidden="true"
                  className="ldg-morph-green pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[12px] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                  style={{
                    transform: `translate3d(${
                      ['Cash', 'UPI', 'Cheque'].indexOf(payMethod) * 100
                    }%, 0, 0)`,
                  }}
                />
                {(
                  [
                    ['Cash', Banknote],
                    ['UPI', Smartphone],
                    ['Cheque', Landmark],
                  ] as const
                ).map(([m, Icon]) => {
                  const selected = payMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className={`relative z-10 py-2.5 rounded-[12px] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors duration-150 ${
                        selected ? 'text-[var(--ldg-pay)]' : 'text-[var(--mut)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional mode-specific details */}
            {payMethod === 'UPI' && (
              <div className="anim-pay-field">
                <label className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                    UPI / Transaction ID (optional)
                  </span>
                  <input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Reference number"
                    className="field-input"
                  />
                </label>
              </div>
            )}

            {payMethod === 'Cheque' && (
              <div className="anim-pay-field space-y-3">
                {/* Choose One Cheque vs Multi Cheque first */}
                <div className="relative grid grid-cols-2 p-1 rounded-[14px] bg-[var(--bg)] border border-[var(--line)]">
                  <div
                    aria-hidden="true"
                    className="ldg-morph-gold pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] rounded-[10px] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
                    style={{
                      transform: `translate3d(${chequeMode === 'multi' ? 100 : 0}%, 0, 0)`,
                    }}
                  />
                  {(
                    [
                      ['one', 'One cheque'],
                      ['multi', 'Multi cheque'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setChequeMode(mode)}
                      className={`relative z-10 py-2 rounded-[10px] text-xs font-bold cursor-pointer transition-colors duration-150 ${
                        chequeMode === mode ? 'text-[var(--ldg-bill)]' : 'text-[var(--mut)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {!isMultiCheque ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                          Cheque no. (optional)
                        </span>
                        <input
                          value={chequeNo}
                          onChange={(e) => setChequeNo(e.target.value)}
                          placeholder="e.g. 000123"
                          className="field-input"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                          Cheque date (optional)
                        </span>
                        <input
                          type="date"
                          value={chequeDate}
                          onChange={(e) => setChequeDate(e.target.value)}
                          className="field-input"
                        />
                      </label>
                    </div>
                    <label className="block">
                      <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                        Bank name (optional)
                      </span>
                      <input
                        value={chequeBank}
                        onChange={(e) => setChequeBank(e.target.value)}
                        placeholder="e.g. J&K Bank, SBI"
                        className="field-input"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {multiCheques.map((chq, idx) => (
                      <div
                        key={chq.key}
                        className="rounded-[18px] p-3 bg-[var(--bg)] border border-[var(--line)] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--ink)]">
                            Cheque {idx + 1}
                          </span>
                          {multiCheques.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Remove cheque ${idx + 1}`}
                              onClick={() =>
                                setMultiCheques((list) => list.filter((x) => x.key !== chq.key))
                              }
                              className="w-7 h-7 rounded-[9px] grid place-items-center text-[var(--err)] bg-[var(--card)] border border-[var(--line)] cursor-pointer active:scale-95 transition-transform duration-100"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Amount (₹)
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={chq.amount}
                              onChange={(e) => {
                                const v = e.target.value;
                                setMultiCheques((list) =>
                                  list.map((x) => (x.key === chq.key ? { ...x, amount: v } : x)),
                                );
                              }}
                              placeholder="0"
                              className="field-input tabular-nums"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Cheque date
                            </span>
                            <input
                              type="date"
                              value={chq.date}
                              onChange={(e) => {
                                const v = e.target.value;
                                setMultiCheques((list) =>
                                  list.map((x) => (x.key === chq.key ? { ...x, date: v } : x)),
                                );
                              }}
                              className="field-input"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Cheque no.
                            </span>
                            <input
                              value={chq.number}
                              onChange={(e) => {
                                const v = e.target.value;
                                setMultiCheques((list) =>
                                  list.map((x) => (x.key === chq.key ? { ...x, number: v } : x)),
                                );
                              }}
                              placeholder="Optional"
                              className="field-input"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[11px] font-semibold text-[var(--mut)] mb-1">
                              Bank name
                            </span>
                            <input
                              value={chq.bank}
                              onChange={(e) => {
                                const v = e.target.value;
                                setMultiCheques((list) =>
                                  list.map((x) => (x.key === chq.key ? { ...x, bank: v } : x)),
                                );
                              }}
                              placeholder="Optional"
                              className="field-input"
                            />
                          </label>
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() =>
                        setMultiCheques((list) => [
                          ...list,
                          makeChequeDraft(payDate || todayIso()),
                        ])
                      }
                      className="ldg-white-pill w-full py-2.5 rounded-[14px] text-xs font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform duration-100"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add another cheque
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Date & Optional Note */}
            <div className={`grid gap-2.5 ${isMultiCheque ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {!isMultiCheque && (
                <label className="block">
                  <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Date</span>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="field-input"
                  />
                </label>
              )}
              <label className="block">
                <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                  Note (optional)
                </span>
                <input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Optional note"
                  className="field-input"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={savingPay}
              onClick={() => void handleSavePay()}
              className="ldg-morph-cta-green w-full py-3.5 rounded-[18px] text-sm font-bold cursor-pointer active:scale-[0.98] transition-transform duration-120 disabled:opacity-60"
            >
              {savingPay
                ? 'Saving…'
                : editingPayment
                  ? `Update receipt · ${rs(enteredNum)}`
                  : isMultiCheque
                    ? multiCheques.filter((c) => N(c.amount) > 0).length > 0
                      ? `Record ${multiCheques.filter((c) => N(c.amount) > 0).length} cheque${multiCheques.filter((c) => N(c.amount) > 0).length === 1 ? '' : 's'} · ${rs(multiChequeTotal)}`
                      : 'Enter cheque amounts'
                    : enteredNum > 0
                      ? `Record ${rs(enteredNum)} · ${payMethod}`
                      : 'Save payment'}
            </button>
          </div>
        </div>
      )}

      {activeReceipt && (
        <PaymentReceiptModal
          receipt={activeReceipt.data}
          onClose={() => setActiveReceipt(null)}
          onEditReceipt={
            activeReceipt.paymentEntry
              ? () => openEditReceiptSheet(activeReceipt.paymentEntry!)
              : undefined
          }
          onDeleteReceipt={
            activeReceipt.paymentEntry
              ? () => handleDeleteReceipt(activeReceipt.paymentEntry!)
              : undefined
          }
          onToast={onToast}
        />
      )}
    </>
  );
}
