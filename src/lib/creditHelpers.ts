import type {
  BillPaymentStatus,
  BillRecord,
  ChequeStatus,
  Customer,
  CustomerPayment,
  PaymentMethod,
} from '../types/billing';
import { N, R } from './format';

export function normalizePaymentMethod(raw: string | undefined): PaymentMethod {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'cash') return 'Cash';
  if (s === 'upi') return 'UPI';
  if (s === 'cheque' || s === 'check') return 'Cheque';
  if (s.includes('bank') || s === 'neft' || s === 'rtgs' || s === 'imps') return 'Bank Transfer';
  return 'Other';
}

export function isConfirmedPayment(p: Pick<CustomerPayment, 'method' | 'chequeStatus'>): boolean {
  if (p.method === 'Cheque') {
    return p.chequeStatus === 'cleared';
  }
  return true;
}

export function legacyPaidAmount(bill: BillRecord): number {
  if (bill.cash) return R(Math.max(0, bill.total));
  if (bill.rc) return R(Math.min(Math.max(0, bill.total), Math.max(0, N(bill.rv))));
  return 0;
}

export interface BillPaymentSummary {
  total: number;
  confirmedPaid: number;
  pendingCheque: number;
  bouncedCheque: number;
  balance: number;
  status: BillPaymentStatus;
  payments: CustomerPayment[];
  hasRecords: boolean;
  isLegacyPaid: boolean;
}

export function sortPaymentsNewestFirst(list: CustomerPayment[]): CustomerPayment[] {
  return [...list].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    const byCreated = (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
    if (byCreated !== 0) return byCreated;
    return b.id.localeCompare(a.id);
  });
}

export function sortPaymentsChronological(list: CustomerPayment[]): CustomerPayment[] {
  return [...list].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const byCreated = (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0);
    if (byCreated !== 0) return byCreated;
    return a.id.localeCompare(b.id);
  });
}

export function computeBillPaymentSummary(
  bill: BillRecord,
  allPayments: CustomerPayment[],
): BillPaymentSummary {
  const total = R(Math.max(0, N(bill.total)));
  const billPayments = sortPaymentsNewestFirst(allPayments.filter((p) => p.billId === bill.id));
  const hasRecords = billPayments.length > 0;

  let confirmedPaid = 0;
  let pendingCheque = 0;
  let bouncedCheque = 0;
  let isLegacyPaid = false;

  if (hasRecords) {
    for (const p of billPayments) {
      const amt = R(Math.max(0, N(p.amount)));
      if (p.method === 'Cheque') {
        if (p.chequeStatus === 'cleared') confirmedPaid += amt;
        else if (p.chequeStatus === 'pending') pendingCheque += amt;
        else if (p.chequeStatus === 'bounced') bouncedCheque += amt;
      } else {
        confirmedPaid += amt;
      }
    }
    confirmedPaid = R(confirmedPaid);
    pendingCheque = R(pendingCheque);
    bouncedCheque = R(bouncedCheque);
  } else {
    confirmedPaid = legacyPaidAmount(bill);
    isLegacyPaid = confirmedPaid > 0;
  }

  const balance = R(Math.max(0, total - confirmedPaid));
  let status: BillPaymentStatus = 'unpaid';
  if (total <= 0 || balance <= 0) {
    status = 'paid';
  } else if (confirmedPaid > 0) {
    status = 'partial';
  } else {
    status = 'unpaid';
  }

  return {
    total,
    confirmedPaid,
    pendingCheque,
    bouncedCheque,
    balance,
    status,
    payments: billPayments,
    hasRecords,
    isLegacyPaid,
  };
}

export function syncBillWithPayments(
  bill: BillRecord,
  billPayments: CustomerPayment[],
): BillRecord {
  const total = R(Math.max(0, N(bill.total)));
  const summary = computeBillPaymentSummary(bill, billPayments);
  const confirmedPaid = summary.confirmedPaid;
  const due = R(Math.max(0, total - confirmedPaid));
  const rc = confirmedPaid > 0;
  const rv = rc ? confirmedPaid.toFixed(2) : '';
  const cash = total > 0 && due <= 0 && bill.cash && billPayments.every((p) => p.method === 'Cash');
  const latestPayment = summary.payments[0];
  return {
    ...bill,
    rc,
    rv,
    due,
    cash,
    pay: latestPayment ? latestPayment.method : bill.pay,
  };
}

export interface CustomerCreditBillRow {
  bill: BillRecord;
  summary: BillPaymentSummary;
}

function sortBillsChronological(list: BillRecord[]): BillRecord[] {
  return [...list].sort(
    (a, b) => a.date.localeCompare(b.date) || N(a.no) - N(b.no) || a.id.localeCompare(b.id),
  );
}

export function getCustomerEarliestBill(
  customerName: string,
  allSales: BillRecord[],
): BillRecord | null {
  const nameLower = customerName.trim().toLowerCase();
  if (!nameLower) return null;
  const custBills = sortBillsChronological(
    allSales.filter((s) => s.cust.trim().toLowerCase() === nameLower),
  );
  return custBills[0] || null;
}

export function getCustomerOpeningBalance(
  customerName: string,
  allSales: BillRecord[],
): number {
  const first = getCustomerEarliestBill(customerName, allSales);
  return first ? R(Math.max(0, N(first.prev))) : 0;
}

export interface CustomerCreditSummary {
  totalPurchases: number;
  totalPaid: number;
  pendingCheques: number;
  openingBalance: number;
  outstanding: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  bills: CustomerCreditBillRow[];
  payments: CustomerPayment[];
}

export function computeCustomerCreditSummary(
  customer: Pick<Customer, 'id' | 'name'> | { id?: string; name: string },
  sales: BillRecord[],
  allPayments: CustomerPayment[],
): CustomerCreditSummary {
  const nameLower = customer.name.trim().toLowerCase();
  const custBills = [...sales]
    .filter((s) => s.cust.trim().toLowerCase() === nameLower)
    .sort((a, b) => b.date.localeCompare(a.date) || N(b.no) - N(a.no));

  const billIdSet = new Set(custBills.map((b) => b.id));
  const bills: CustomerCreditBillRow[] = [];

  let totalPurchases = 0;
  let totalPaid = 0;
  let pendingCheques = 0;
  let outstanding = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;

  for (const bill of custBills) {
    const summary = computeBillPaymentSummary(bill, allPayments);
    bills.push({ bill, summary });
    totalPurchases += summary.total;
    totalPaid += summary.confirmedPaid;
    pendingCheques += summary.pendingCheque;
    outstanding += summary.balance;
    if (summary.status === 'paid') paidCount += 1;
    else if (summary.status === 'partial') partialCount += 1;
    else unpaidCount += 1;
  }

  const openingBalance = getCustomerOpeningBalance(customer.name, sales);
  outstanding += openingBalance;

  const payments = sortPaymentsNewestFirst(
    allPayments.filter(
      (p) =>
        billIdSet.has(p.billId) ||
        (customer.id && p.customerId === customer.id) ||
        p.customerName.trim().toLowerCase() === nameLower,
    ),
  );

  return {
    totalPurchases: R(totalPurchases),
    totalPaid: R(totalPaid),
    pendingCheques: R(pendingCheques),
    openingBalance,
    outstanding: R(outstanding),
    paidCount,
    partialCount,
    unpaidCount,
    bills,
    payments,
  };
}

/**
 * Computes a customer's live previous balance strictly before `targetBill`
 * (or across all existing bills for an unsaved new bill), using confirmed
 * payments only so pending/uncleared cheques are excluded until cleared.
 */
export function computePreviousBalanceForBill(
  targetBill: Pick<BillRecord, 'id' | 'cust' | 'date' | 'no' | 'prev'>,
  allSales: BillRecord[],
  allPayments: CustomerPayment[],
  overrideOpeningBalance?: number,
): number {
  const nameLower = targetBill.cust.trim().toLowerCase();
  if (!nameLower) {
    return R(Math.max(0, overrideOpeningBalance ?? N(targetBill.prev)));
  }

  const custBills = sortBillsChronological(
    allSales.filter((s) => s.cust.trim().toLowerCase() === nameLower),
  );

  const targetIdx = custBills.findIndex((s) => s.id === targetBill.id);
  const priorBills = targetIdx >= 0 ? custBills.slice(0, targetIdx) : custBills;

  // First bill for this customer uses its own manual opening balance (or override).
  if (priorBills.length === 0) {
    return R(Math.max(0, overrideOpeningBalance ?? N(targetBill.prev)));
  }

  let prev = Math.max(0, overrideOpeningBalance ?? N(priorBills[0].prev));
  for (const s of priorBills) {
    prev += computeBillPaymentSummary(s, allPayments).balance;
  }
  return R(prev);
}

export interface PaymentAllocationEntry {
  bill: BillRecord;
  amount: number;
  kind: 'opening' | 'prior' | 'current';
}

export interface PaymentAllocationResult {
  allocations: PaymentAllocationEntry[];
  totalAllocated: number;
  openingCleared: number;
  priorCleared: number;
  currentApplied: number;
}

/**
 * Allocates a payment across a customer's dues.
 * When `amount` fits within `targetBill`'s own balance, 100% stays on `targetBill`.
 * When `amount` exceeds `targetBill`'s balance (paying previous due + this bill),
 * it allocates FIFO oldest-first: manual opening due → earlier unpaid bills → `targetBill`.
 */
export function computePaymentAllocation(
  targetBill: BillRecord,
  rawAmount: number,
  allSales: BillRecord[],
  allPayments: CustomerPayment[],
): PaymentAllocationResult {
  const amount = R(Math.max(0, N(rawAmount)));
  const targetSummary = computeBillPaymentSummary(targetBill, allPayments);

  if (amount <= 0) {
    return {
      allocations: [],
      totalAllocated: 0,
      openingCleared: 0,
      priorCleared: 0,
      currentApplied: 0,
    };
  }

  // Fits within the target bill itself — keep it as a single payment on targetBill.
  if (amount <= targetSummary.balance + 0.001) {
    return {
      allocations: [{ bill: targetBill, amount, kind: 'current' }],
      totalAllocated: amount,
      openingCleared: 0,
      priorCleared: 0,
      currentApplied: amount,
    };
  }

  const nameLower = targetBill.cust.trim().toLowerCase();
  const custBills = sortBillsChronological(
    allSales.filter((s) => s.cust.trim().toLowerCase() === nameLower),
  );
  const targetIdx = custBills.findIndex((s) => s.id === targetBill.id);
  const priorBills = targetIdx >= 0 ? custBills.slice(0, targetIdx) : [];
  const earliestBill = priorBills[0] || targetBill;
  const openingDue = R(Math.max(0, N(earliestBill.prev)));

  let remaining = amount;
  const allocations: PaymentAllocationEntry[] = [];
  let openingCleared = 0;
  let priorCleared = 0;
  let currentApplied = 0;

  // 1. Clear manual opening / previous due on earliest bill first
  if (openingDue > 0 && remaining > 0) {
    const take = R(Math.min(openingDue, remaining));
    if (take > 0) {
      allocations.push({ bill: earliestBill, amount: take, kind: 'opening' });
      openingCleared = take;
      remaining = R(remaining - take);
    }
  }

  // 2. Clear earlier unpaid bills chronologically
  for (const prior of priorBills) {
    if (remaining <= 0.001) break;
    const priorBal = computeBillPaymentSummary(prior, allPayments).balance;
    if (priorBal <= 0) continue;
    const take = R(Math.min(priorBal, remaining));
    if (take > 0) {
      allocations.push({ bill: prior, amount: take, kind: 'prior' });
      priorCleared = R(priorCleared + take);
      remaining = R(remaining - take);
    }
  }

  // 3. Apply remainder to the current target bill
  if (remaining > 0.001 && targetSummary.balance > 0) {
    const take = R(Math.min(targetSummary.balance, remaining));
    if (take > 0) {
      allocations.push({ bill: targetBill, amount: take, kind: 'current' });
      currentApplied = take;
      remaining = R(remaining - take);
    }
  }

  const totalAllocated = R(openingCleared + priorCleared + currentApplied);
  return {
    allocations,
    totalAllocated,
    openingCleared,
    priorCleared,
    currentApplied,
  };
}

export interface CustomerBalanceRow {
  name: string;
  customerId?: string;
  phone: string;
  outstanding: number;
  pendingCheques: number;
  unpaidCount: number;
  partialCount: number;
}

export interface DashboardFinancials {
  totalCustomerPayments: number;
  totalOutstandingBalance: number;
  totalCreditSales: number;
  totalPendingCheques: number;
  pendingChequeCount: number;
  todayCollections: number;
  monthCollections: number;
  recentPayments: CustomerPayment[];
  customersWithBalance: CustomerBalanceRow[];
}

export function computeDashboardFinancials(
  sales: BillRecord[],
  customers: Customer[],
  allPayments: CustomerPayment[],
  todayStr: string,
): DashboardFinancials {
  const monthPrefix = todayStr.slice(0, 7);
  let totalCustomerPayments = 0;
  let totalOutstandingBalance = 0;
  let totalCreditSales = 0;
  let totalPendingCheques = 0;
  let pendingChequeCount = 0;
  let todayCollections = 0;
  let monthCollections = 0;

  const custByName = new Map<string, Customer>();
  for (const c of customers) custByName.set(c.name.trim().toLowerCase(), c);

  const byCustomer = new Map<string, CustomerBalanceRow>();

  for (const bill of sales) {
    const summary = computeBillPaymentSummary(bill, allPayments);
    totalCustomerPayments += summary.confirmedPaid;
    totalOutstandingBalance += summary.balance;
    totalPendingCheques += summary.pendingCheque;
    if (summary.balance > 0) {
      totalCreditSales += summary.total;
    }

    if (summary.hasRecords) {
      for (const p of summary.payments) {
        if (isConfirmedPayment(p)) {
          if (p.date === todayStr) todayCollections += N(p.amount);
          if (p.date.startsWith(monthPrefix)) monthCollections += N(p.amount);
        } else if (p.method === 'Cheque' && p.chequeStatus === 'pending') {
          pendingChequeCount += 1;
        }
      }
    } else if (summary.confirmedPaid > 0) {
      if (bill.date === todayStr) todayCollections += summary.confirmedPaid;
      if (bill.date.startsWith(monthPrefix)) monthCollections += summary.confirmedPaid;
    }

    if (summary.balance > 0 || summary.pendingCheque > 0) {
      const key = bill.cust.trim().toLowerCase();
      const matched = custByName.get(key);
      const existing = byCustomer.get(key) || {
        name: matched?.name || bill.cust,
        customerId: matched?.id,
        phone: matched?.phone || bill.cph || '',
        outstanding: 0,
        pendingCheques: 0,
        unpaidCount: 0,
        partialCount: 0,
      };
      existing.outstanding = R(existing.outstanding + summary.balance);
      existing.pendingCheques = R(existing.pendingCheques + summary.pendingCheque);
      if (summary.status === 'unpaid') existing.unpaidCount += 1;
      else if (summary.status === 'partial') existing.partialCount += 1;
      byCustomer.set(key, existing);
    }
  }

  // Add each customer's manual opening balance (stored on their earliest bill) exactly once
  const seenCustomers = new Set<string>();
  for (const bill of sortBillsChronological(sales)) {
    const key = bill.cust.trim().toLowerCase();
    if (!key || seenCustomers.has(key)) continue;
    seenCustomers.add(key);
    const opening = R(Math.max(0, N(bill.prev)));
    if (opening <= 0) continue;
    totalOutstandingBalance += opening;
    const matched = custByName.get(key);
    const existing = byCustomer.get(key) || {
      name: matched?.name || bill.cust,
      customerId: matched?.id,
      phone: matched?.phone || bill.cph || '',
      outstanding: 0,
      pendingCheques: 0,
      unpaidCount: 0,
      partialCount: 0,
    };
    existing.outstanding = R(existing.outstanding + opening);
    byCustomer.set(key, existing);
  }

  const recentPayments = sortPaymentsNewestFirst(allPayments).slice(0, 5);
  const customersWithBalance = [...byCustomer.values()]
    .filter((c) => c.outstanding > 0)
    .sort((a, b) => b.outstanding - a.outstanding);

  return {
    totalCustomerPayments: R(totalCustomerPayments),
    totalOutstandingBalance: R(totalOutstandingBalance),
    totalCreditSales: R(totalCreditSales),
    totalPendingCheques: R(totalPendingCheques),
    pendingChequeCount,
    todayCollections: R(todayCollections),
    monthCollections: R(monthCollections),
    recentPayments,
    customersWithBalance,
  };
}

export function paymentStatusLabel(status: BillPaymentStatus): string {
  if (status === 'paid') return 'Paid';
  if (status === 'partial') return 'Partially Paid';
  return 'Unpaid';
}

export function paymentStatusBadgeClass(status: BillPaymentStatus): string {
  if (status === 'paid') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
  }
  if (status === 'partial') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30';
  }
  return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30';
}

export function chequeStatusLabel(status: ChequeStatus): string {
  if (status === 'cleared') return 'Cleared';
  if (status === 'bounced') return 'Bounced';
  return 'Pending Cheque';
}

export function chequeStatusBadgeClass(status: ChequeStatus): string {
  if (status === 'cleared') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
  }
  if (status === 'bounced') {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30';
  }
  return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30';
}

export interface DailyPaymentGroup {
  date: string;
  confirmedTotal: number;
  pendingChequeTotal: number;
  count: number;
  cumulativeConfirmed: number;
  entries: CustomerPayment[];
}

export function groupPaymentsByDate(payments: CustomerPayment[]): DailyPaymentGroup[] {
  const chronological = sortPaymentsChronological(payments);
  const byDate = new Map<string, DailyPaymentGroup>();

  for (const p of chronological) {
    const key = p.date || '';
    let group = byDate.get(key);
    if (!group) {
      group = {
        date: key,
        confirmedTotal: 0,
        pendingChequeTotal: 0,
        count: 0,
        cumulativeConfirmed: 0,
        entries: [],
      };
      byDate.set(key, group);
    }
    if (isConfirmedPayment(p)) {
      group.confirmedTotal = R(group.confirmedTotal + N(p.amount));
    } else if (p.method === 'Cheque' && p.chequeStatus === 'pending') {
      group.pendingChequeTotal = R(group.pendingChequeTotal + N(p.amount));
    }
    group.count += 1;
    group.entries.push(p);
  }

  let running = 0;
  const groups = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const g of groups) {
    running = R(running + g.confirmedTotal);
    g.cumulativeConfirmed = running;
  }
  return groups.reverse();
}

export function paymentMethodBadgeClass(method: PaymentMethod): string {
  if (method === 'Cash') return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25';
  if (method === 'UPI') return 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25';
  if (method === 'Cheque') return 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25';
  if (method === 'Bank Transfer') return 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25';
  return 'bg-[var(--bg)] text-[var(--mut)] border border-[var(--line)]';
}
