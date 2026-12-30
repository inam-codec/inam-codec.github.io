import QRCode from 'qrcode';
import type {
  BillRecord,
  BusinessProfile,
  Customer,
  CustomerPayment,
} from '../types/billing';
import {
  computeBillPaymentSummary,
  computeCustomerCreditSummary,
  paymentStatusLabel,
} from './creditHelpers';
import { loadImage, M, nice, R } from './format';

export function buildReceiptNumber(payment: CustomerPayment): string {
  const billPart = (payment.billNo || 'BILL').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
  const idPart = (payment.id || 'PAY').replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase();
  const datePart = (payment.clearedDate || payment.date || '').replace(/-/g, '').slice(-6);
  return `RCPT-${billPart || 'INV'}-${datePart || '00'}-${idPart}`;
}

export function buildReceiptQrPayload(args: {
  receiptNo: string;
  statusText: string;
  business: BusinessProfile;
  payment: CustomerPayment;
  bill: BillRecord;
  billTotal: number;
  billPaid: number;
  billDue: number;
  custTotalPaid: number;
  custUnclear: number;
  custTotalDue: number;
  custOpeningDue: number;
}): string {
  const {
    receiptNo,
    statusText,
    business,
    payment,
    bill,
    billTotal,
    billPaid,
    billDue,
    custTotalPaid,
    custUnclear,
    custTotalDue,
    custOpeningDue,
  } = args;

  const lines: string[] = [
    'PAYMENT RECEIPT',
    `Business: ${business.name || 'Business'}`,
    ...(business.phone ? [`Phone: ${business.phone}`] : []),
    ...(business.gstin ? [`GSTIN: ${business.gstin}`] : []),
    `Receipt ID: ${receiptNo}`,
    `Status: ${statusText}`,
    `Invoice No: ${payment.billNo || `${bill.pre}${bill.no}`}`,
    `Customer: ${payment.customerName || bill.cust}`,
    `Amount: ${M(payment.amount)}`,
    `Method: ${payment.method}`,
    `Payment Date: ${nice(payment.date)}`,
  ];

  if (payment.method === 'Cheque') {
    if (payment.chequeNumber) lines.push(`Cheque No: ${payment.chequeNumber}`);
    if (payment.chequeBank) lines.push(`Bank: ${payment.chequeBank}`);
    if (payment.chequeDate) lines.push(`Cheque Date: ${nice(payment.chequeDate)}`);
    if (payment.clearedDate) lines.push(`Cleared On: ${nice(payment.clearedDate)}`);
  }
  if (payment.referenceId) {
    lines.push(`Ref/UTR: ${payment.referenceId}`);
  }
  lines.push(`This Bill: ${M(billTotal)} (Paid: ${M(billPaid)}, Due: ${M(billDue)})`);
  if (custOpeningDue > 0) {
    lines.push(`Opening / Manual Prev Due: ${M(custOpeningDue)}`);
  }
  lines.push(`All Bills - Total Paid: ${M(custTotalPaid)}`);
  lines.push(`All Bills - Unclear: ${M(custUnclear)}`);
  lines.push(`All Bills - Total Due: ${M(custTotalDue)}`);
  if (payment.remarks?.trim()) {
    lines.push(`Remarks: ${payment.remarks.trim()}`);
  }

  return lines.join('\n');
}

export async function renderPaymentReceiptCanvas(
  canvas: HTMLCanvasElement,
  payment: CustomerPayment,
  bill: BillRecord,
  business: BusinessProfile,
  customers: Customer[],
  allSales: BillRecord[],
  allPayments: CustomerPayment[],
  color = '#0b6e5f',
): Promise<void> {
  const logo = await loadImage(business.logo);

  const SCALE = 3; // 3x ultra-HD (1920px wide) for crisp mobile preview, WhatsApp shares & prints
  const W = 640;
  const maxH = 1360;
  const scratch = document.createElement('canvas');
  scratch.width = W * SCALE;
  scratch.height = maxH * SCALE;
  const x = scratch.getContext('2d');
  if (!x) return;
  x.scale(SCALE, SCALE);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';

  // Transparent outer canvas so rounded corners, side notches & scalloped bottom look authentic
  x.clearRect(0, 0, W, maxH);

  const T = (
    t: string,
    px: number,
    py: number,
    size = 18,
    o: { b?: boolean; c?: string; a?: CanvasTextAlign; w?: number } = {},
  ) => {
    x.font = `${o.b ? '700 ' : '500 '}${size}px system-ui, -apple-system, sans-serif`;
    x.fillStyle = o.c || '#16161c';
    x.textAlign = o.a || 'left';
    x.fillText(t, px, py, o.w);
  };

  // Single-bill numbers
  const billSummary = computeBillPaymentSummary(bill, allPayments);
  const billTotal = billSummary.total;
  const billPaid = billSummary.confirmedPaid;
  const billDue = billSummary.balance;

  // Overall customer numbers across ALL bills of this person
  const customerName = payment.customerName || bill.cust;
  const salesForCust = allSales.length > 0 ? allSales : [bill];
  const custSummary = computeCustomerCreditSummary(
    { id: payment.customerId, name: customerName },
    salesForCust,
    allPayments,
  );
  const custTotalPaid = R(custSummary.totalPaid);
  const custUnclear = R(custSummary.pendingCheques);
  const custOpeningDue = R(custSummary.openingBalance);
  const custTotalDue = R(custSummary.outstanding);

  const statusText =
    payment.method === 'Cheque'
      ? payment.chequeStatus === 'cleared'
        ? 'CLEARED'
        : payment.chequeStatus === 'bounced'
          ? 'BOUNCED'
          : 'PENDING'
      : 'RECEIVED';

  const subtitleText =
    statusText === 'CLEARED'
      ? 'Your cheque has been cleared successfully'
      : statusText === 'RECEIVED'
        ? 'Your payment receipt has been issued'
        : statusText === 'BOUNCED'
          ? 'This cheque was marked as bounced'
          : 'Awaiting cheque clearance';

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

  const receiptNo = buildReceiptNumber(payment);
  const cust = customers.find(
    (c) => c.id === payment.customerId || c.name.toLowerCase() === customerName.toLowerCase(),
  );

  // Dynamic card height so ticket stays tight & proportional
  const hasRemarks = Boolean(payment.remarks?.trim());
  const detailLine =
    payment.method === 'Cheque'
      ? `Chq #${payment.chequeNumber || '—'}${payment.chequeBank ? ` · ${payment.chequeBank}` : ''}`
      : payment.referenceId
        ? `${payment.method} · ${payment.referenceId}`
        : `${payment.method}${cust?.phone || bill.cph ? ` · ${cust?.phone || bill.cph}` : ''}`;

  const extraChequeDate =
    payment.method === 'Cheque' && (payment.chequeDate || payment.clearedDate);

  const notchY = 296;
  let y = notchY + 52;
  y += 80; // Receipt ID & Amount row
  y += extraChequeDate ? 110 : 82; // Date & Invoice row
  const payerCardH = hasRemarks ? 120 : 94;
  y += payerCardH + 20;
  // Account summary card (All-bills Total Paid, Unclear, Total Due + This-bill compact note + optional Opening Due)
  const summaryBoxH = custOpeningDue > 0 ? 150 : 128;
  y += summaryBoxH + 18;
  const tearY = y + 8;
  const H = tearY + 308; // Real scannable QR code + scalloped bottom

  // Ticket silhouette with rounded top, side notches, and scalloped bottom
  const drawTicketShape = () => {
    const r = 34;
    const nr = 20;
    const scallopCount = 6;
    const scallopStep = W / scallopCount;
    const sr = 22;

    x.beginPath();
    x.moveTo(r, 0);
    x.lineTo(W - r, 0);
    x.quadraticCurveTo(W, 0, W, r);
    x.lineTo(W, notchY - nr);
    x.arc(W, notchY, nr, -Math.PI / 2, Math.PI / 2, true);
    x.lineTo(W, H - 12);
    for (let i = scallopCount - 1; i >= 0; i--) {
      const cx = i * scallopStep + scallopStep / 2;
      x.lineTo(cx + sr, H - 12);
      x.arc(cx, H - 2, sr, 0, Math.PI, true);
      x.lineTo(i * scallopStep, H - 12);
    }
    x.lineTo(0, notchY + nr);
    x.arc(0, notchY, nr, Math.PI / 2, -Math.PI / 2, true);
    x.lineTo(0, r);
    x.quadraticCurveTo(0, 0, r, 0);
    x.closePath();
  };

  x.save();
  drawTicketShape();
  x.fillStyle = '#ffffff';
  x.fill();
  x.clip();

  // Top accent strip
  x.fillStyle = color;
  x.fillRect(0, 0, W, 10);

  // Header emblem (Logo or crisp status circle)
  const centerX = W / 2;
  if (logo) {
    const k = Math.min(110 / logo.width, 64 / logo.height);
    x.drawImage(logo, centerX - (logo.width * k) / 2, 40, logo.width * k, logo.height * k);
  } else {
    x.fillStyle = badgeBg;
    x.beginPath();
    x.arc(centerX, 72, 34, 0, Math.PI * 2);
    x.fill();

    x.strokeStyle = badgeFg;
    x.lineWidth = 5;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.beginPath();
    if (statusText === 'BOUNCED') {
      x.moveTo(centerX - 11, 61);
      x.lineTo(centerX + 11, 83);
      x.moveTo(centerX + 11, 61);
      x.lineTo(centerX - 11, 83);
    } else if (statusText === 'PENDING') {
      x.arc(centerX, 72, 15, 0, Math.PI * 2);
      x.moveTo(centerX, 64);
      x.lineTo(centerX, 72);
      x.lineTo(centerX + 7, 76);
    } else {
      x.moveTo(centerX - 14, 72);
      x.lineTo(centerX - 4, 83);
      x.lineTo(centerX + 15, 62);
    }
    x.stroke();
  }

  T(
    statusText === 'CLEARED' || statusText === 'RECEIVED' ? 'Thank you!' : 'Payment Receipt',
    centerX,
    148,
    36,
    { b: true, a: 'center', c: '#16161c' },
  );
  T(subtitleText, centerX, 180, 17, { a: 'center', c: '#5c5f6e', w: W - 96 });

  x.font = '700 13px system-ui, sans-serif';
  const bw = Math.max(108, x.measureText(statusText).width + 30);
  x.fillStyle = badgeBg;
  x.beginPath();
  x.roundRect(centerX - bw / 2, 200, bw, 30, 15);
  x.fill();
  T(statusText, centerX, 220, 13, { b: true, c: badgeFg, a: 'center' });

  T(
    [business.name || 'Business', business.phone || ''].filter(Boolean).join(' · '),
    centerX,
    260,
    15,
    { a: 'center', c: '#5c5f6e', w: W - 96 },
  );

  // Dashed divider between notches
  x.save();
  x.strokeStyle = '#d5d8e4';
  x.lineWidth = 2.5;
  x.setLineDash([8, 8]);
  x.beginPath();
  x.moveTo(46, notchY);
  x.lineTo(W - 46, notchY);
  x.stroke();
  x.restore();

  const padX = 52;
  let cy = notchY + 52;

  // Row 1: RECEIPT ID | Amount
  T('RECEIPT ID', padX, cy, 13, { b: true, c: '#5c5f6e' });
  T('AMOUNT', W - padX, cy, 13, { b: true, c: '#5c5f6e', a: 'right' });
  T(receiptNo, padX, cy + 32, 20, { b: true, w: 300 });
  T(M(payment.amount), W - padX, cy + 34, 28, { b: true, c: color, a: 'right', w: 220 });
  cy += 80;

  // Row 2: DATE | INVOICE NO.
  T('PAYMENT DATE', padX, cy, 13, { b: true, c: '#5c5f6e' });
  T('INVOICE NO.', W - padX, cy, 13, { b: true, c: '#5c5f6e', a: 'right' });
  T(nice(payment.date), padX, cy + 30, 20, { b: true });
  T(payment.billNo || `${bill.pre}${bill.no}`, W - padX, cy + 30, 20, {
    b: true,
    a: 'right',
    w: 220,
  });
  if (extraChequeDate) {
    const chqMeta = [
      payment.chequeDate ? `Chq: ${nice(payment.chequeDate)}` : '',
      payment.clearedDate ? `Cleared: ${nice(payment.clearedDate)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    T(chqMeta, padX, cy + 56, 15, { c: '#4b4e5c', w: W - padX * 2 });
    cy += 110;
  } else {
    cy += 82;
  }

  // Soft rounded payer & method card
  x.fillStyle = '#f4f6fa';
  x.beginPath();
  x.roundRect(padX, cy, W - padX * 2, payerCardH, 20);
  x.fill();

  const avX = padX + 40;
  const avY = cy + 47;
  x.fillStyle = color;
  x.beginPath();
  x.arc(avX, avY, 22, 0, Math.PI * 2);
  x.fill();
  T((customerName || 'C').charAt(0).toUpperCase(), avX, avY + 7, 20, {
    b: true,
    c: '#ffffff',
    a: 'center',
  });

  T(customerName, padX + 78, cy + 40, 20, {
    b: true,
    w: W - padX * 2 - 96,
  });
  T(detailLine, padX + 78, cy + 67, 15, { c: '#454856', w: W - padX * 2 - 96 });
  if (hasRemarks) {
    T(`“${payment.remarks.trim()}”`, padX + 78, cy + 94, 14, {
      c: '#555866',
      w: W - padX * 2 - 96,
    });
  }
  cy += payerCardH + 20;

  // Customer Overall Account Summary Box (ALL bills of this person: Total Paid, Unclear, Total Due)
  const boxW = W - padX * 2;
  const colW = boxW / 3;
  x.fillStyle = '#fafbfe';
  x.beginPath();
  x.roundRect(padX, cy, boxW, summaryBoxH, 16);
  x.fill();
  x.strokeStyle = '#dde0ea';
  x.lineWidth = 1.5;
  x.stroke();

  const billLabel =
    custSummary.bills.length > 1
      ? `ACCOUNT SUMMARY · ALL ${custSummary.bills.length} BILLS`
      : 'ACCOUNT SUMMARY · ALL BILLS';
  T(billLabel, centerX, cy + 25, 11, { b: true, c: '#5c5f6e', a: 'center' });

  const overallStats: Array<[string, string, string]> = [
    ['TOTAL PAID', M(custTotalPaid), '#15803d'],
    ['UNCLEAR', M(custUnclear), custUnclear > 0 ? '#4338ca' : '#5c5f6e'],
    ['TOTAL DUE', M(custTotalDue), custTotalDue > 0 ? '#be123c' : '#15803d'],
  ];
  overallStats.forEach(([label, val, vc], i) => {
    const sx = padX + colW * i + colW / 2;
    T(label, sx, cy + 54, 11, { b: true, c: '#5c5f6e', a: 'center' });
    T(val, sx, cy + 79, 19, { b: true, c: vc, a: 'center', w: colW - 14 });
    if (i > 0) {
      x.strokeStyle = '#e0e3ec';
      x.beginPath();
      x.moveTo(padX + colW * i, cy + 38);
      x.lineTo(padX + colW * i, cy + 84);
      x.stroke();
    }
  });

  // Compact divider + single-bill snapshot underneath
  x.strokeStyle = '#e4e7f0';
  x.beginPath();
  x.moveTo(padX + 16, cy + 94);
  x.lineTo(W - padX - 16, cy + 94);
  x.stroke();

  const singleBillLine = `This bill (${payment.billNo || `${bill.pre}${bill.no}`}): ${M(billTotal)}  ·  Paid ${M(billPaid)}  ·  ${
    billDue > 0 ? `Due ${M(billDue)}` : paymentStatusLabel(billSummary.status)
  }`;
  T(singleBillLine, centerX, cy + 115, 12, { c: '#4b4e5c', a: 'center', w: boxW - 24 });
  if (custOpeningDue > 0) {
    T(`Incl. manual opening / previous due: ${M(custOpeningDue)}`, centerX, cy + 137, 12, {
      b: true,
      c: '#be123c',
      a: 'center',
      w: boxW - 24,
    });
  }

  // Lower dashed tear line
  x.save();
  x.strokeStyle = '#e0e3ec';
  x.lineWidth = 2.5;
  x.setLineDash([10, 9]);
  x.beginPath();
  x.moveTo(26, tearY);
  x.lineTo(W - 26, tearY);
  x.stroke();
  x.restore();

  // Real scannable QR code encoding full plain-text receipt & customer account details
  const qrPayload = buildReceiptQrPayload({
    receiptNo,
    statusText,
    business,
    payment,
    bill,
    billTotal,
    billPaid,
    billDue,
    custTotalPaid,
    custUnclear,
    custTotalDue,
    custOpeningDue,
  });

  const qrDrawSize = 192;
  const qrX = centerX - qrDrawSize / 2;
  const qrY = tearY + 22;

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrPayload, {
    width: qrDrawSize * SCALE,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111116',
      light: '#ffffff',
    },
  });

  x.fillStyle = '#ffffff';
  x.strokeStyle = '#dfe2ec';
  x.lineWidth = 2;
  x.beginPath();
  x.roundRect(qrX - 6, qrY - 6, qrDrawSize + 12, qrDrawSize + 12, 16);
  x.fill();
  x.stroke();

  x.save();
  x.imageSmoothingEnabled = false;
  x.drawImage(qrCanvas, qrX, qrY, qrDrawSize, qrDrawSize);
  x.restore();

  T('Scan QR to view receipt details', centerX, qrY + qrDrawSize + 28, 14, {
    b: true,
    c: '#454856',
    a: 'center',
  });

  if (business.gstin) {
    T(`GSTIN: ${business.gstin}`, centerX, H - 38, 13, { c: '#5c5f6e', a: 'center' });
  } else {
    T(receiptNo, centerX, H - 38, 13, { c: '#5c5f6e', a: 'center' });
  }

  x.restore();

  // Subtle outline for crisp white-on-white export
  x.save();
  drawTicketShape();
  x.strokeStyle = '#e0e3ec';
  x.lineWidth = 2;
  x.stroke();
  x.restore();

  // Copy cropped ultra-HD ticket onto target canvas
  const finalLogicalH = Math.min(maxH, H);
  const outW = W * SCALE;
  const outH = Math.round(finalLogicalH * SCALE);
  canvas.width = outW;
  canvas.height = outH;
  const outCtx = canvas.getContext('2d');
  if (outCtx) {
    outCtx.clearRect(0, 0, outW, outH);
    outCtx.drawImage(scratch, 0, 0, outW, outH, 0, 0, outW, outH);
  }
}
