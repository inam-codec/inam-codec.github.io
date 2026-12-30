import QRCode from 'qrcode';
import type {
  BillRecord,
  BusinessProfile,
  Customer,
  CustomerPayment,
} from '../types/billing';
import { isConfirmedPayment, paymentStatusLabel } from './creditHelpers';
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
  totalConfirmedPaid: number;
  remainingBalance: number;
}): string {
  const {
    receiptNo,
    statusText,
    business,
    payment,
    bill,
    billTotal,
    totalConfirmedPaid,
    remainingBalance,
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
  lines.push(`Bill Total: ${M(billTotal)}`);
  lines.push(`Total Paid: ${M(totalConfirmedPaid)}`);
  lines.push(`Balance Due: ${M(remainingBalance)}`);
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
  allBillPayments: CustomerPayment[],
  color = '#0b6e5f',
): Promise<void> {
  const logo = await loadImage(business.logo);

  const SCALE = 3; // 3x ultra-HD (1920px wide) for crisp mobile preview, WhatsApp shares & prints
  const W = 640;
  const maxH = 1260;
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

  // Compute payment/balance summary
  const confirmedAll = allBillPayments.filter((p) => isConfirmedPayment(p));
  const totalConfirmedPaid = R(confirmedAll.reduce((a, p) => a + p.amount, 0));
  const billTotal = R(Math.max(0, bill.total));
  const remainingBalance = R(Math.max(0, billTotal - totalConfirmedPaid));
  const billStatus =
    billTotal <= 0 || remainingBalance <= 0
      ? 'paid'
      : totalConfirmedPaid > 0
        ? 'partial'
        : 'unpaid';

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
    (c) =>
      c.id === payment.customerId ||
      c.name.toLowerCase() === (payment.customerName || bill.cust).toLowerCase(),
  );

  // Measure dynamic card height so ticket stays tight & proportional
  const hasRemarks = Boolean(payment.remarks?.trim());
  const detailLine =
    payment.method === 'Cheque'
      ? `Chq #${payment.chequeNumber || '—'}${payment.chequeBank ? ` · ${payment.chequeBank}` : ''}`
      : payment.referenceId
        ? `${payment.method} · ${payment.referenceId}`
        : `${payment.method}${cust?.phone || bill.cph ? ` · ${cust?.phone || bill.cph}` : ''}`;

  const extraChequeDate =
    payment.method === 'Cheque' && (payment.chequeDate || payment.clearedDate);

  const notchY = 300;
  let y = notchY + 56;
  y += 82; // Receipt ID & Amount row
  y += extraChequeDate ? 112 : 84; // Date & Invoice row
  const payerCardH = hasRemarks ? 124 : 96;
  y += payerCardH + 22;
  y += 80; // Mini balance strip
  const tearY = y + 22;
  const H = tearY + 314; // Real scannable QR code + scalloped bottom

  // Draw crisp ticket silhouette path with rounded top, side notches, and scalloped bottom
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
    // Right side down to notch
    x.lineTo(W, notchY - nr);
    x.arc(W, notchY, nr, -Math.PI / 2, Math.PI / 2, true);
    x.lineTo(W, H - 12);
    // Scalloped bottom edge right -> left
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

  // Top subtle accent strip
  x.fillStyle = color;
  x.fillRect(0, 0, W, 10);

  // Header emblem (Logo or crisp status circle)
  const centerX = W / 2;
  if (logo) {
    const k = Math.min(110 / logo.width, 64 / logo.height);
    x.drawImage(logo, centerX - (logo.width * k) / 2, 42, logo.width * k, logo.height * k);
  } else {
    x.fillStyle = badgeBg;
    x.beginPath();
    x.arc(centerX, 74, 34, 0, Math.PI * 2);
    x.fill();

    x.strokeStyle = badgeFg;
    x.lineWidth = 5;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.beginPath();
    if (statusText === 'BOUNCED') {
      x.moveTo(centerX - 11, 63);
      x.lineTo(centerX + 11, 85);
      x.moveTo(centerX + 11, 63);
      x.lineTo(centerX - 11, 85);
    } else if (statusText === 'PENDING') {
      x.arc(centerX, 74, 15, 0, Math.PI * 2);
      x.moveTo(centerX, 66);
      x.lineTo(centerX, 74);
      x.lineTo(centerX + 7, 78);
    } else {
      x.moveTo(centerX - 14, 74);
      x.lineTo(centerX - 4, 85);
      x.lineTo(centerX + 15, 64);
    }
    x.stroke();
  }

  T(
    statusText === 'CLEARED' || statusText === 'RECEIVED' ? 'Thank you!' : 'Payment Receipt',
    centerX,
    152,
    36,
    { b: true, a: 'center', c: '#16161c' },
  );
  T(subtitleText, centerX, 184, 17, { a: 'center', c: '#6c6e7b', w: W - 96 });

  // Compact status badge + business name
  x.font = '700 13px system-ui, sans-serif';
  const bw = Math.max(108, x.measureText(statusText).width + 30);
  x.fillStyle = badgeBg;
  x.beginPath();
  x.roundRect(centerX - bw / 2, 204, bw, 30, 15);
  x.fill();
  T(statusText, centerX, 224, 13, { b: true, c: badgeFg, a: 'center' });

  T(
    [business.name || 'Business', business.phone || ''].filter(Boolean).join(' · '),
    centerX,
    264,
    15,
    { a: 'center', c: '#6c6e7b', w: W - 96 },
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

  // Body content
  const padX = 52;
  let cy = notchY + 56;

  // Row 1: RECEIPT ID | Amount
  T('RECEIPT ID', padX, cy, 13, { b: true, c: '#5c5f6e' });
  T('AMOUNT', W - padX, cy, 13, { b: true, c: '#5c5f6e', a: 'right' });
  T(receiptNo, padX, cy + 32, 20, { b: true, w: 300 });
  T(M(payment.amount), W - padX, cy + 34, 28, { b: true, c: color, a: 'right', w: 220 });
  cy += 82;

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
    cy += 112;
  } else {
    cy += 84;
  }

  // Soft rounded payer & method card (matching reference ticket style)
  x.fillStyle = '#f4f6fa';
  x.beginPath();
  x.roundRect(padX, cy, W - padX * 2, payerCardH, 20);
  x.fill();

  const avX = padX + 40;
  const avY = cy + 48;
  x.fillStyle = color;
  x.beginPath();
  x.arc(avX, avY, 22, 0, Math.PI * 2);
  x.fill();
  T((payment.customerName || bill.cust || 'C').charAt(0).toUpperCase(), avX, avY + 7, 20, {
    b: true,
    c: '#ffffff',
    a: 'center',
  });

  T(payment.customerName || bill.cust, padX + 78, cy + 41, 20, {
    b: true,
    w: W - padX * 2 - 96,
  });
  T(detailLine, padX + 78, cy + 68, 15, { c: '#454856', w: W - padX * 2 - 96 });
  if (hasRemarks) {
    T(`“${payment.remarks.trim()}”`, padX + 78, cy + 96, 14, {
      c: '#555866',
      w: W - padX * 2 - 96,
    });
  }
  cy += payerCardH + 22;

  // Compact Invoice Balance Strip
  const colW = (W - padX * 2) / 3;
  x.fillStyle = '#fafbfe';
  x.beginPath();
  x.roundRect(padX, cy, W - padX * 2, 74, 16);
  x.fill();
  x.strokeStyle = '#e0e3ec';
  x.lineWidth = 1.5;
  x.stroke();

  const stats: Array<[string, string, string]> = [
    ['BILL TOTAL', M(billTotal), '#16161c'],
    ['TOTAL PAID', M(totalConfirmedPaid), '#15803d'],
    [
      remainingBalance > 0 ? 'BALANCE DUE' : paymentStatusLabel(billStatus).toUpperCase(),
      M(remainingBalance),
      remainingBalance > 0 ? '#be123c' : '#15803d',
    ],
  ];
  stats.forEach(([label, val, vc], i) => {
    const sx = padX + colW * i + colW / 2;
    T(label, sx, cy + 28, 12, { b: true, c: '#5c5f6e', a: 'center' });
    T(val, sx, cy + 54, 18, { b: true, c: vc, a: 'center', w: colW - 14 });
    if (i > 0) {
      x.strokeStyle = '#e0e3ec';
      x.beginPath();
      x.moveTo(padX + colW * i, cy + 16);
      x.lineTo(padX + colW * i, cy + 58);
      x.stroke();
    }
  });

  // Lower dashed tear line
  x.save();
  x.strokeStyle = '#e4e6ef';
  x.lineWidth = 2.5;
  x.setLineDash([10, 9]);
  x.beginPath();
  x.moveTo(26, tearY);
  x.lineTo(W - 26, tearY);
  x.stroke();
  x.restore();

  // Real scannable QR code encoding full plain-text receipt details
  const qrPayload = buildReceiptQrPayload({
    receiptNo,
    statusText,
    business,
    payment,
    bill,
    billTotal,
    totalConfirmedPaid,
    remainingBalance,
  });

  const qrDrawSize = 196;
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

  // Subtle clean frame around QR code
  x.fillStyle = '#ffffff';
  x.strokeStyle = '#dfe2ec';
  x.lineWidth = 2;
  x.beginPath();
  x.roundRect(qrX - 6, qrY - 6, qrDrawSize + 12, qrDrawSize + 12, 16);
  x.fill();
  x.stroke();

  // Disable smoothing for razor-sharp crisp QR squares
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

  // Subtle light border outline around ticket silhouette for crisp white-on-white PDF export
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
