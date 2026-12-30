import type {
  BillRecord,
  BusinessProfile,
  Customer,
  CustomerPayment,
} from '../types/billing';
import {
  isConfirmedPayment,
  paymentStatusLabel,
  sortPaymentsChronological,
} from './creditHelpers';
import { loadImage, M, nice, R, words } from './format';

export function buildReceiptNumber(payment: CustomerPayment): string {
  const billPart = (payment.billNo || 'BILL').replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const idPart = (payment.id || 'PAY').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase();
  const datePart = (payment.clearedDate || payment.date || '').replace(/-/g, '').slice(-6);
  return `RCPT-${billPart || 'INV'}-${datePart || '00'}-${idPart}`;
}

export async function renderPaymentReceiptCanvas(
  canvas: HTMLCanvasElement,
  payment: CustomerPayment,
  bill: BillRecord,
  business: BusinessProfile,
  customers: Customer[],
  allBillPayments: CustomerPayment[],
  color = '#0b6e5f',
): Promise<void> {
  const [logo, sign] = await Promise.all([loadImage(business.logo), loadImage(business.sign)]);
  const W = 1000;
  canvas.width = W;
  canvas.height = 2400;
  const x = canvas.getContext('2d');
  if (!x) return;

  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, 2400);

  const T = (
    t: string,
    px: number,
    py: number,
    size = 18,
    o: { b?: boolean; c?: string; a?: CanvasTextAlign; w?: number } = {},
  ) => {
    x.font = `${o.b ? 'bold ' : ''}${size}px system-ui, sans-serif`;
    x.fillStyle = o.c || '#16161c';
    x.textAlign = o.a || 'left';
    x.fillText(t, px, py, o.w);
  };

  const P = (
    t: string,
    px: number,
    py: number,
    w: number,
    size = 17,
    c = '#333642',
  ): number => {
    x.font = `${size}px system-ui, sans-serif`;
    for (const para of String(t || '').split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        if (line && x.measureText(`${line} ${word}`).width > w) {
          T(line, px, py, size, { w, c });
          py += size + 7;
          line = word;
        } else {
          line = line ? `${line} ${word}` : word;
        }
      }
      if (line) {
        T(line, px, py, size, { w, c });
        py += size + 7;
      }
    }
    return py;
  };

  // Top color accent bar
  x.fillStyle = color;
  x.fillRect(0, 0, W, 14);

  // Business header
  let y = 62;
  T(business.name || 'Business', 44, y, 32, { b: true, w: 680 });
  if (logo) {
    const k = Math.min(170 / logo.width, 96 / logo.height);
    x.drawImage(logo, 956 - logo.width * k, 32, logo.width * k, logo.height * k);
  }
  y = P(
    [
      [business.address, business.pin].filter(Boolean).join(' - '),
      [business.phone, business.phone2].filter(Boolean).join(', '),
      business.email,
      business.gstin ? `GSTIN: ${business.gstin}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    44,
    y + 32,
    680,
    16,
    '#525563',
  );
  y = Math.max(y, 148) + 12;

  // Banner
  x.fillStyle = color;
  x.fillRect(44, y, 912, 4);
  y += 42;
  T('PAYMENT RECEIPT', 44, y, 28, { b: true, c: color });

  const statusText =
    payment.method === 'Cheque'
      ? payment.chequeStatus === 'cleared'
        ? 'CLEARED'
        : payment.chequeStatus === 'bounced'
          ? 'BOUNCED'
          : 'PENDING CLEARANCE'
      : 'RECEIVED';
  const badgeBg =
    statusText === 'CLEARED' || statusText === 'RECEIVED'
      ? '#dcfce7'
      : statusText === 'BOUNCED'
        ? '#fee2e2'
        : '#e0e7ff';
  const badgeFg =
    statusText === 'CLEARED' || statusText === 'RECEIVED'
      ? '#166534'
      : statusText === 'BOUNCED'
        ? '#991b1b'
        : '#3730a3';

  x.font = 'bold 16px system-ui, sans-serif';
  const badgeW = Math.max(130, x.measureText(statusText).width + 36);
  x.fillStyle = badgeBg;
  x.beginPath();
  x.roundRect(956 - badgeW, y - 26, badgeW, 34, 17);
  x.fill();
  T(statusText, 956 - badgeW / 2, y - 3, 15, { b: true, c: badgeFg, a: 'center' });
  y += 28;

  // Receipt Meta + Customer info side by side
  const receiptNo = buildReceiptNumber(payment);
  const cust = customers.find(
    (c) => c.id === payment.customerId || c.name.toLowerCase() === (payment.customerName || bill.cust).toLowerCase(),
  );

  // Left card: Received From
  x.fillStyle = '#f6f7fb';
  x.beginPath();
  x.roundRect(44, y, 444, 168, 16);
  x.fill();
  x.strokeStyle = '#e5e7ef';
  x.lineWidth = 1.5;
  x.stroke();

  T('RECEIVED FROM', 64, y + 30, 13, { b: true, c: '#6c6e7b' });
  T(payment.customerName || bill.cust, 64, y + 60, 21, { b: true, w: 404 });
  P(
    [
      cust?.phone || bill.cph || '',
      cust?.addr || '',
      cust?.email || '',
      cust?.gstin ? `GSTIN: ${cust.gstin}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    64,
    y + 88,
    404,
    15,
    '#525563',
  );

  // Right card: Receipt & Invoice Meta
  x.fillStyle = '#f6f7fb';
  x.beginPath();
  x.roundRect(512, y, 444, 168, 16);
  x.fill();
  x.strokeStyle = '#e5e7ef';
  x.stroke();

  const metaRows: Array<[string, string]> = [
    ['Receipt No.', receiptNo],
    ['Payment Date', nice(payment.date)],
    ['Invoice No.', payment.billNo || `${bill.pre}${bill.no}`],
    ['Invoice Date', nice(bill.date)],
  ];
  if (payment.method === 'Cheque' && payment.clearedDate) {
    metaRows.push(['Cleared Date', nice(payment.clearedDate)]);
  }
  let my = y + 34;
  for (const [label, val] of metaRows) {
    T(label, 532, my, 15, { c: '#6c6e7b' });
    T(val, 936, my, 15, { b: true, a: 'right', w: 260 });
    my += 29;
  }
  y += 192;

  // Big Amount Highlight Box
  x.fillStyle = color;
  x.beginPath();
  x.roundRect(44, y, 912, 114, 18);
  x.fill();
  T('AMOUNT RECEIVED', 70, y + 34, 14, { b: true, c: 'rgba(255,255,255,0.85)' });
  T(M(payment.amount), 70, y + 76, 40, { b: true, c: '#ffffff' });
  T(words(payment.amount), 70, y + 100, 15, { c: 'rgba(255,255,255,0.92)', w: 860 });
  y += 140;

  // Payment Details Grid
  T('Payment Details', 44, y, 18, { b: true });
  y += 14;
  const detailRows: Array<[string, string]> = [
    ['Payment Method', payment.method],
    ['Recording Date', nice(payment.recordedDate || payment.date)],
  ];
  if (payment.method === 'Cheque') {
    detailRows.push(['Cheque Number', payment.chequeNumber || '—']);
    detailRows.push(['Bank Name', payment.chequeBank || '—']);
    detailRows.push(['Cheque Date', payment.chequeDate ? nice(payment.chequeDate) : '—']);
    detailRows.push(['Cheque Status', statusText]);
    if (payment.clearedDate) {
      detailRows.push(['Cleared On', nice(payment.clearedDate)]);
    }
  }
  if (payment.referenceId) {
    detailRows.push([
      payment.method === 'UPI' ? 'UPI / UTR ID' : 'Transaction / Ref ID',
      payment.referenceId,
    ]);
  }
  if (payment.remarks) {
    detailRows.push(['Remarks', payment.remarks]);
  }

  x.strokeStyle = '#e5e7ef';
  x.lineWidth = 1.5;
  for (const [idx, [k, v]] of detailRows.entries()) {
    const ry = y + idx * 42;
    x.fillStyle = idx % 2 === 0 ? '#fafbfe' : '#ffffff';
    x.fillRect(44, ry, 912, 42);
    x.strokeRect(44, ry, 912, 42);
    T(k, 64, ry + 27, 16, { c: '#525563' });
    T(v, 936, ry + 27, 16, { b: true, a: 'right', w: 580 });
  }
  y += detailRows.length * 42 + 28;

  // Compute accurate balance breakdown up to and including all confirmed payments on this bill
  const chronological = sortPaymentsChronological(allBillPayments);
  const confirmedAll = chronological.filter((p) => isConfirmedPayment(p));
  const totalConfirmedPaid = R(confirmedAll.reduce((a, p) => a + p.amount, 0));
  const thisIsConfirmed = isConfirmedPayment(payment);
  const previouslyPaid = R(
    Math.max(0, totalConfirmedPaid - (thisIsConfirmed ? payment.amount : 0)),
  );
  const billTotal = R(Math.max(0, bill.total));
  const remainingBalance = R(Math.max(0, billTotal - totalConfirmedPaid));
  const billStatus =
    billTotal <= 0 || remainingBalance <= 0
      ? 'paid'
      : totalConfirmedPaid > 0
        ? 'partial'
        : 'unpaid';

  T('Invoice Balance Summary', 44, y, 18, { b: true });
  y += 14;
  const sumRows: Array<[string, string, boolean?]> = [
    ['Original Bill Amount', M(billTotal)],
    ['Previously Paid (Confirmed)', M(previouslyPaid)],
    [
      thisIsConfirmed ? 'This Payment (Cleared)' : 'This Payment (Not Yet Cleared)',
      M(payment.amount),
      true,
    ],
    ['Total Paid Till Date', M(totalConfirmedPaid)],
    ['Remaining Balance Due', M(remainingBalance), true],
    ['Invoice Status', paymentStatusLabel(billStatus).toUpperCase(), true],
  ];

  for (const [idx, [k, v, bold]] of sumRows.entries()) {
    const ry = y + idx * 42;
    const isHighlight = k === 'Remaining Balance Due';
    x.fillStyle = isHighlight ? '#f1f5f9' : '#ffffff';
    x.fillRect(44, ry, 912, 42);
    x.strokeStyle = '#e5e7ef';
    x.strokeRect(44, ry, 912, 42);
    T(k, 64, ry + 27, 16, { b: bold, c: isHighlight ? '#16161c' : '#525563' });
    T(v, 936, ry + 27, 16, {
      b: true,
      a: 'right',
      c: isHighlight ? (remainingBalance > 0 ? '#be123c' : '#15803d') : '#16161c',
    });
  }
  y += sumRows.length * 42 + 28;

  // Mini Day-by-Day Confirmed Payment History Table
  if (confirmedAll.length > 0) {
    T('Payment History (Day-by-Day)', 44, y, 18, { b: true });
    y += 14;
    x.fillStyle = color;
    x.fillRect(44, y, 912, 38);
    T('Date', 64, y + 25, 14, { b: true, c: '#fff' });
    T('Method', 240, y + 25, 14, { b: true, c: '#fff' });
    T('Reference / Cheque', 420, y + 25, 14, { b: true, c: '#fff' });
    T('Amount', 780, y + 25, 14, { b: true, c: '#fff', a: 'right' });
    T('Total Paid', 936, y + 25, 14, { b: true, c: '#fff', a: 'right' });
    y += 38;

    let running = 0;
    const shown = confirmedAll.slice(-12);
    if (confirmedAll.length > 12) {
      for (const skipped of confirmedAll.slice(0, confirmedAll.length - 12)) {
        running = R(running + skipped.amount);
      }
    }
    for (const [idx, hp] of shown.entries()) {
      running = R(running + hp.amount);
      const isCurrent = hp.id === payment.id;
      x.fillStyle = isCurrent ? '#eefbf3' : idx % 2 === 0 ? '#fafbfe' : '#ffffff';
      x.fillRect(44, y, 912, 36);
      x.strokeStyle = '#e5e7ef';
      x.strokeRect(44, y, 912, 36);
      const refText =
        hp.method === 'Cheque'
          ? `Chq #${hp.chequeNumber || '—'}${hp.clearedDate ? ` (Clrd ${nice(hp.clearedDate)})` : ''}`
          : hp.referenceId || hp.remarks || '—';
      T(nice(hp.date), 64, y + 24, 14, { b: isCurrent });
      T(hp.method, 240, y + 24, 14, { b: isCurrent });
      T(refText, 420, y + 24, 13, { c: '#525563', w: 240 });
      T(M(hp.amount), 780, y + 24, 14, { b: isCurrent, a: 'right' });
      T(M(running), 936, y + 24, 14, { b: true, a: 'right' });
      y += 36;
    }
    y += 28;
  }

  // Signatory & Footer
  const sigTop = y + 10;
  T('Thank you for your payment!', 44, sigTop + 34, 16, { b: true, c: color });
  T('This is a computer-generated payment receipt.', 44, sigTop + 60, 14, { c: '#6c6e7b' });

  T(`For ${business.name || 'Business'}`, 956, sigTop + 18, 16, { b: true, a: 'right', w: 320 });
  if (sign) {
    const k = Math.min(180 / sign.width, 72 / sign.height);
    x.drawImage(sign, 956 - sign.width * k, sigTop + 26, sign.width * k, sign.height * k);
  }
  T('Authorized Signatory', 956, sigTop + 114, 14, { c: '#6c6e7b', a: 'right' });

  const finalHeight = sigTop + 150;

  // Crop canvas tightly to content height
  const snapshot = x.getImageData(0, 0, W, Math.min(2400, finalHeight));
  canvas.height = Math.min(2400, finalHeight);
  x.putImageData(snapshot, 0, 0);
}
