import QRCode from 'qrcode';
import { type ChequeItem } from '../types/billing';
import { canvasToPdfBlob, M } from './format';

export interface ReceiptData {
  receiptNo: string;
  businessName: string;
  businessPhone: string;
  businessGstin?: string;
  businessLogo?: string;
  signatureDataUrl?: string;
  customerName: string;
  customerPhone: string;
  dateLabel: string;
  timeLabel: string;
  received: number;
  previousBalance: number;
  currentBalance: number;
  invoiceNo?: string;
  billTotal?: number;
  method?: string;
  details?: string;
  cheques?: ChequeItem[];
}

function fmtChqDate(iso?: string): string {
  if (!iso) return '';
  const p = iso.split('-');
  return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : iso;
}

export function buildReceiptQrText(info: ReceiptData): string {
  const chequeLines =
    info.cheques && info.cheques.length > 1
      ? info.cheques.map((c, i) => {
          const meta = [
            c.chequeNumber ? `#${c.chequeNumber}` : '',
            c.chequeBank || '',
            fmtChqDate(c.chequeDate),
          ]
            .filter(Boolean)
            .join(', ');
          return `Cheque ${i + 1}: ${M(c.amount)}${meta ? ` (${meta})` : ''}`;
        })
      : [];

  const lines = [
    `PAYMENT RECEIPT (RECEIVED)`,
    `Receipt ID: ${info.receiptNo}`,
    info.invoiceNo ? `Invoice No.: ${info.invoiceNo}` : '',
    `Payment Date: ${info.dateLabel}${info.timeLabel ? ` ${info.timeLabel}` : ''}`,
    `Business: ${info.businessName || 'Aura Invox'}`,
    info.businessPhone ? `Phone: ${info.businessPhone}` : '',
    info.businessGstin ? `GSTIN: ${info.businessGstin}` : '',
    `Customer: ${info.customerName}`,
    info.customerPhone ? `Customer Phone: ${info.customerPhone}` : '',
    info.billTotal != null ? `Bill Total: ${M(info.billTotal)}` : `Previous Balance: ${M(info.previousBalance)}`,
    `Total Paid: ${M(info.received)}`,
    `Balance Due: ${M(info.currentBalance)}`,
    info.method
      ? `Mode: ${
          info.cheques && info.cheques.length > 1
            ? `Multi cheque (${info.cheques.length})`
            : `${info.method}${info.details ? ` (${info.details})` : ''}`
        }`
      : '',
    ...chequeLines,
  ].filter(Boolean);
  return lines.join('\n');
}

export async function generateReceiptQrDataUrl(info: ReceiptData): Promise<string> {
  return QRCode.toDataURL(buildReceiptQrText(info), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 360,
    color: {
      dark: '#14151a',
      light: '#ffffff',
    },
  });
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function renderPaymentReceiptCanvas(info: ReceiptData): Promise<HTMLCanvasElement> {
  const hasLogo = Boolean(info.businessLogo && info.businessLogo.startsWith('data:image/'));
  const hasGstin = Boolean(info.businessGstin && info.businessGstin.trim());
  const multiCheques = info.cheques && info.cheques.length > 1 ? info.cheques : [];
  const multiH = multiCheques.length > 0 ? 22 + multiCheques.length * 30 : 0;
  const gstH = hasGstin ? 18 : 0;
  const W = 400;
  const H = 696 + multiH + gstH;
  const SCALE = 3; // Print-grade crisp HD output
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(SCALE, SCALE);

  const font = "'Urbanist', system-ui, -apple-system, sans-serif";
  const ink = '#14151a';
  const mut = '#6b7280';
  const line = '#e5e7eb';
  const pillBg = '#f4f6fa';
  const emeraldDark = '#0b6b57';
  const ok = '#059669';
  const okBg = '#dcfce7';
  const okText = '#047857';
  const dueRed = '#dc2626';

  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, W, H);

  const x0 = 24;
  const y0 = 22;
  const tw = W - 48;
  const th = H - 44;
  const r = 20;
  const notchY = y0 + 210;
  const notchR = 11;
  const scallopCount = 6;
  const scallopR = 11;

  const traceTicket = () => {
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.lineTo(x0 + tw - r, y0);
    ctx.quadraticCurveTo(x0 + tw, y0, x0 + tw, y0 + r);
    // Right mid-notch
    ctx.lineTo(x0 + tw, notchY - notchR);
    ctx.arc(x0 + tw, notchY, notchR, -Math.PI / 2, Math.PI / 2, true);
    // Right bottom corner
    ctx.lineTo(x0 + tw, y0 + th);

    // Scalloped bottom cutouts
    const step = tw / scallopCount;
    for (let i = scallopCount - 1; i >= 0; i--) {
      const centerX = x0 + (i + 0.5) * step;
      ctx.lineTo(centerX + scallopR, y0 + th);
      ctx.arc(centerX, y0 + th, scallopR, 0, Math.PI, true);
      ctx.lineTo(centerX - scallopR, y0 + th);
    }

    ctx.lineTo(x0, y0 + th);
    // Left mid-notch
    ctx.lineTo(x0, notchY + notchR);
    ctx.arc(x0, notchY, notchR, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(x0, y0 + r);
    ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
    ctx.closePath();
  };

  // Drop shadow
  ctx.save();
  traceTicket();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Clip to ticket so top emerald bar follows rounded corners
  ctx.save();
  traceTicket();
  ctx.clip();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, y0, tw, th);

  // Top deep emerald accent strip matching reference receipt
  ctx.fillStyle = emeraldDark;
  ctx.fillRect(x0, y0, tw, 8);
  ctx.restore();

  const cx = x0 + tw / 2;
  const lx = x0 + 24;
  const rx = x0 + tw - 24;
  const innerW = tw - 48;

  // Top centered business logo or emerald check badge
  let drewLogo = false;
  if (hasLogo && info.businessLogo) {
    const logoImg = await loadImage(info.businessLogo);
    if (logoImg && logoImg.width && logoImg.height) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, y0 + 50, 24, 0, Math.PI * 2);
      ctx.clip();
      const k = Math.max(48 / logoImg.width, 48 / logoImg.height);
      const dw = logoImg.width * k;
      const dh = logoImg.height * k;
      ctx.drawImage(logoImg, cx - dw / 2, y0 + 50 - dh / 2, dw, dh);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(cx, y0 + 50, 24, 0, Math.PI * 2);
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      drewLogo = true;
    }
  }

  if (!drewLogo) {
    ctx.beginPath();
    ctx.arc(cx, y0 + 50, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.strokeStyle = ok;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 7, y0 + 50.5);
    ctx.lineTo(cx - 2, y0 + 55.5);
    ctx.lineTo(cx + 8, y0 + 44.5);
    ctx.stroke();
  }

  // Heading, subtitle, RECEIVED pill, business info line
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = `800 24px ${font}`;
  ctx.fillText('Thank you!', cx, y0 + 104);

  ctx.fillStyle = mut;
  ctx.font = `500 12.5px ${font}`;
  ctx.fillText('Your payment receipt has been issued', cx, y0 + 126);

  // RECEIVED pill badge
  const pillW = 86;
  const pillHTop = 22;
  ctx.fillStyle = okBg;
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, y0 + 140, pillW, pillHTop, 11);
  ctx.fill();
  ctx.fillStyle = okText;
  ctx.font = `800 10px ${font}`;
  ctx.fillText('RECEIVED', cx, y0 + 154.5);

  // Business name · phone
  const bizLine = [info.businessName || 'Aura Invox', info.businessPhone || '']
    .filter(Boolean)
    .join(' · ');
  ctx.fillStyle = mut;
  ctx.font = `500 11.5px ${font}`;
  ctx.fillText(bizLine.slice(0, 44), cx, y0 + 186);

  // Dashed mid divider with semicircular side cutouts
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x0 + 22, notchY);
  ctx.lineTo(x0 + tw - 22, notchY);
  ctx.stroke();
  ctx.restore();

  // Row 1: RECEIPT ID | AMOUNT
  let cy = notchY + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `700 10px ${font}`;
  ctx.fillText('RECEIPT ID', lx, cy);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', rx, cy);

  cy += 21;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(info.receiptNo.slice(0, 22), lx, cy);
  ctx.textAlign = 'right';
  ctx.fillStyle = ok;
  ctx.font = `800 19px ${font}`;
  ctx.fillText(M(info.received), rx, cy);

  // Row 2: PAYMENT DATE | INVOICE NO.
  cy += 31;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `700 10px ${font}`;
  ctx.fillText('PAYMENT DATE', lx, cy);
  ctx.textAlign = 'right';
  ctx.fillText(info.invoiceNo ? 'INVOICE NO.' : 'TIME', rx, cy);

  cy += 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(info.dateLabel, lx, cy);
  ctx.textAlign = 'right';
  ctx.fillText((info.invoiceNo || info.timeLabel || 'Payment-In').slice(0, 22), rx, cy);

  // Customer pill card with emerald circular initial badge
  cy += 26;
  const custPillH = 66 + multiH;
  ctx.fillStyle = pillBg;
  ctx.beginPath();
  ctx.roundRect(lx, cy, innerW, custPillH, 14);
  ctx.fill();

  const avX = lx + 30;
  const avY = cy + 33;
  ctx.beginPath();
  ctx.arc(avX, avY, 17, 0, Math.PI * 2);
  ctx.fillStyle = emeraldDark;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 14px ${font}`;
  ctx.fillText((info.customerName || 'C').trim().charAt(0).toUpperCase(), avX, avY + 5);

  const tx = lx + 58;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 14px ${font}`;
  ctx.fillText(info.customerName.slice(0, 28), tx, cy + 28);

  const modeLabel =
    multiCheques.length > 0
      ? `Multi cheque (${multiCheques.length})`
      : info.method
        ? info.details
          ? `${info.method} · ${info.details}`
          : info.method
        : 'Payment';
  ctx.fillStyle = mut;
  ctx.font = `500 12px ${font}`;
  ctx.fillText(modeLabel.slice(0, 36), tx, cy + 47);

  // Multi-cheque breakdown rows inside customer pill
  if (multiCheques.length > 0) {
    let ry = cy + 62;
    ctx.strokeStyle = '#e1e5ef';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(lx + 14, ry);
    ctx.lineTo(rx - 14, ry);
    ctx.stroke();

    ry += 15;
    ctx.textAlign = 'left';
    ctx.fillStyle = mut;
    ctx.font = `700 9.5px ${font}`;
    ctx.fillText('CHEQUE BREAKDOWN', lx + 14, ry);

    for (let i = 0; i < multiCheques.length; i++) {
      const chq = multiCheques[i];
      ry += 16;
      ctx.textAlign = 'left';
      ctx.fillStyle = ink;
      ctx.font = `700 11px ${font}`;
      const title = chq.chequeNumber ? `Chq ${i + 1} · #${chq.chequeNumber}` : `Chq ${i + 1}`;
      ctx.fillText(title.slice(0, 24), lx + 14, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = ok;
      ctx.font = `700 11.5px ${font}`;
      ctx.fillText(M(chq.amount), rx - 14, ry);

      ry += 13;
      ctx.textAlign = 'left';
      ctx.fillStyle = mut;
      ctx.font = `500 9.5px ${font}`;
      const meta = [chq.chequeBank || '', fmtChqDate(chq.chequeDate)].filter(Boolean).join(' · ');
      ctx.fillText((meta || 'Details not entered').slice(0, 40), lx + 14, ry);
    }
  }

  // Bordered 3-column summary card: BILL TOTAL | TOTAL PAID | BALANCE DUE
  cy += custPillH + 16;
  const sumH = 58;
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(lx, cy, innerW, sumH, 12);
  ctx.stroke();

  const colW = innerW / 3;
  // Vertical dividers
  ctx.beginPath();
  ctx.moveTo(lx + colW, cy + 12);
  ctx.lineTo(lx + colW, cy + sumH - 12);
  ctx.moveTo(lx + colW * 2, cy + 12);
  ctx.lineTo(lx + colW * 2, cy + sumH - 12);
  ctx.stroke();

  const leftVal = info.billTotal != null ? info.billTotal : info.previousBalance;
  const leftLabel = info.billTotal != null ? 'BILL TOTAL' : 'PREV BAL';
  const isDue = info.currentBalance > 0;

  const cols = [
    { label: leftLabel, val: M(leftVal), color: ink },
    { label: 'TOTAL PAID', val: M(info.received), color: ok },
    { label: 'BALANCE DUE', val: M(info.currentBalance), color: isDue ? dueRed : ok },
  ];

  cols.forEach((c, idx) => {
    const colCx = lx + colW * idx + colW / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = mut;
    ctx.font = `700 9.5px ${font}`;
    ctx.fillText(c.label, colCx, cy + 22);
    ctx.fillStyle = c.color;
    ctx.font = `800 13.5px ${font}`;
    ctx.fillText(c.val, colCx, cy + 43);
  });

  // Lower subtle dashed divider
  const divY = cy + sumH + 20;
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lx, divY);
  ctx.lineTo(rx, divY);
  ctx.stroke();
  ctx.restore();

  // Framed crisp QR code
  const qrBoxSize = 128;
  const qrPad = 8;
  const qrSize = qrBoxSize - qrPad * 2;
  const qrBoxY = divY + 18;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - qrBoxSize / 2, qrBoxY, qrBoxSize, qrBoxSize, 12);
  ctx.fill();
  ctx.stroke();

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, buildReceiptQrText(info), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: qrSize * SCALE,
    color: {
      dark: ink,
      light: '#ffffff',
    },
  });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, cx - qrSize / 2, qrBoxY + qrPad, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#374151';
  ctx.font = `600 11px ${font}`;
  ctx.fillText('Scan QR to view receipt details', cx, qrBoxY + qrBoxSize + 19);

  if (hasGstin && info.businessGstin) {
    ctx.fillStyle = mut;
    ctx.font = `500 10.5px ${font}`;
    ctx.fillText(`GSTIN: ${info.businessGstin}`, cx, qrBoxY + qrBoxSize + 36);
  }

  return canvas;
}

export async function receiptCanvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not create receipt image'))),
      'image/png',
    );
  });
}

export function receiptCanvasToPdfBlob(canvas: HTMLCanvasElement): Blob {
  return canvasToPdfBlob(canvas);
}
