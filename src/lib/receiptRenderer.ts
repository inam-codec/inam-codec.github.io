import QRCode from 'qrcode';
import { type ChequeItem } from '../types/billing';
import { canvasToPdfBlob, M } from './format';

export interface ReceiptData {
  receiptNo: string;
  businessName: string;
  businessPhone: string;
  businessLogo?: string;
  signatureDataUrl?: string;
  customerName: string;
  customerPhone: string;
  dateLabel: string;
  timeLabel: string;
  received: number;
  previousBalance: number;
  currentBalance: number;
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
    `PAYMENT RECEIPT (PAYMENT-IN)`,
    `Receipt ID: ${info.receiptNo}`,
    `Date: ${info.dateLabel}${info.timeLabel ? ` ${info.timeLabel}` : ''}`,
    `For: ${info.businessName || 'Authorized Business'}`,
    info.businessPhone ? `Phone: ${info.businessPhone}` : '',
    `Party: ${info.customerName}`,
    info.customerPhone ? `Party Phone: ${info.customerPhone}` : '',
    `Received: ${M(info.received)}`,
    `Previous Balance: ${M(info.previousBalance)}`,
    `Current Balance: ${M(info.currentBalance)}`,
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
  const hasSign = Boolean(info.signatureDataUrl && info.signatureDataUrl.startsWith('data:image/'));
  const hasLogo = Boolean(info.businessLogo && info.businessLogo.startsWith('data:image/'));
  const multiCheques = info.cheques && info.cheques.length > 1 ? info.cheques : [];
  const multiH = multiCheques.length > 0 ? 22 + multiCheques.length * 30 : 0;
  const sigH = hasSign ? 54 : 30;
  const W = 400;
  const H = 640 + sigH + multiH;
  const SCALE = 3; // Print-grade crisp HD output
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(SCALE, SCALE);

  const font = "'Urbanist', system-ui, -apple-system, sans-serif";
  const ink = '#14151a';
  const mut = '#7a7e8c';
  const line = '#e7eaf1';
  const pillBg = '#f4f6fa';
  const ok = '#059669';
  const gold = '#b45309';

  // Soft airy backdrop for clean exported ticket image (matches reference)
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, W, H);

  const x0 = 26;
  const y0 = 24;
  const tw = W - 52;
  const th = H - 48;
  const r = 22;
  const notchY = y0 + 168;
  const notchR = 12;
  const scallopCount = 6;
  const scallopR = 12;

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

    // Bottom scalloped semicircle cutouts (matching reference ticket)
    const step = tw / scallopCount;
    for (let i = scallopCount - 1; i >= 0; i--) {
      const centerX = x0 + (i + 0.5) * step;
      const rightEdge = centerX + scallopR;
      const leftEdge = centerX - scallopR;
      ctx.lineTo(rightEdge, y0 + th);
      ctx.arc(centerX, y0 + th, scallopR, 0, Math.PI, true);
      ctx.lineTo(leftEdge, y0 + th);
    }

    ctx.lineTo(x0, y0 + th);
    // Left mid-notch
    ctx.lineTo(x0, notchY + notchR);
    ctx.arc(x0, notchY, notchR, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(x0, y0 + r);
    ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
    ctx.closePath();
  };

  // Soft modern drop shadow
  ctx.save();
  traceTicket();
  ctx.shadowColor = 'rgba(20, 26, 44, 0.08)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Pure crisp white ticket fill
  ctx.save();
  traceTicket();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  const cx = x0 + tw / 2;
  const lx = x0 + 28;
  const rx = x0 + tw - 28;

  // Top centered icon (business logo or clean emerald check badge)
  let drewLogo = false;
  if (hasLogo && info.businessLogo) {
    const logoImg = await loadImage(info.businessLogo);
    if (logoImg && logoImg.width && logoImg.height) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, y0 + 52, 26, 0, Math.PI * 2);
      ctx.clip();
      const k = Math.max(52 / logoImg.width, 52 / logoImg.height);
      const dw = logoImg.width * k;
      const dh = logoImg.height * k;
      ctx.drawImage(logoImg, cx - dw / 2, y0 + 52 - dh / 2, dw, dh);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(cx, y0 + 52, 26, 0, Math.PI * 2);
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      drewLogo = true;
    }
  }

  if (!drewLogo) {
    ctx.beginPath();
    ctx.arc(cx, y0 + 52, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.strokeStyle = ok;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 8, y0 + 52.5);
    ctx.lineTo(cx - 2.5, y0 + 58);
    ctx.lineTo(cx + 9, y0 + 46);
    ctx.stroke();
  }

  // Bold centered heading & 2-line clean confirmation
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = `800 22px ${font}`;
  ctx.fillText('Thank you!', cx, y0 + 105);

  ctx.fillStyle = mut;
  ctx.font = `500 12.5px ${font}`;
  ctx.fillText('Your payment has been received', cx, y0 + 127);
  ctx.fillText('successfully', cx, y0 + 144);

  // Clean mid dashed perforation divider
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#dfe3ec';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(x0 + 26, notchY);
  ctx.lineTo(x0 + tw - 26, notchY);
  ctx.stroke();
  ctx.restore();

  // Row 1: RECEIPT ID | Amount
  let cy = notchY + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `600 10.5px ${font}`;
  ctx.fillText('RECEIPT ID', lx, cy);

  ctx.textAlign = 'right';
  ctx.fillText('Amount', rx, cy);

  cy += 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 14.5px ${font}`;
  ctx.fillText(info.receiptNo, lx, cy);

  ctx.textAlign = 'right';
  ctx.fillStyle = ok;
  ctx.font = `800 16px ${font}`;
  ctx.fillText(M(info.received), rx, cy);

  // Row 2: DATE & TIME | PREVIOUS BAL
  cy += 30;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `600 10.5px ${font}`;
  ctx.fillText('DATE & TIME', lx, cy);

  ctx.textAlign = 'right';
  ctx.fillText('PREVIOUS BAL', rx, cy);

  cy += 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(`${info.dateLabel}${info.timeLabel ? ` · ${info.timeLabel}` : ''}`, lx, cy);

  ctx.textAlign = 'right';
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(M(info.previousBalance), rx, cy);

  // Soft rounded party & balance box (matches reference card pill!)
  cy += 22;
  const pillH = 66 + multiH;
  ctx.fillStyle = pillBg;
  ctx.beginPath();
  ctx.roundRect(lx, cy, tw - 56, pillH, 14);
  ctx.fill();

  // Overlapping gold + emerald circles mark on left (sleek reference emblem)
  const markX = lx + 26;
  const markY = cy + 33;
  ctx.beginPath();
  ctx.arc(markX - 5, markY, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#eab308';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(markX + 6, markY, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.90)';
  ctx.fill();

  // Customer name & current balance + mode inside pill
  const textX = lx + 52;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText(info.customerName.slice(0, 26), textX, cy + 28);

  const modeLabel =
    multiCheques.length > 0
      ? `Multi cheque (${multiCheques.length})`
      : info.method
        ? info.details
          ? `${info.method} · ${info.details}`
          : info.method
        : '';
  const balText =
    info.currentBalance > 0
      ? `Bal. ${M(info.currentBalance)}`
      : 'Settled';
  ctx.fillStyle = info.currentBalance > 0 ? gold : ok;
  ctx.font = `600 11.5px ${font}`;
  const subLine = modeLabel ? `${balText}  •  ${modeLabel}` : balText;
  ctx.fillText(subLine.slice(0, 34), textX, cy + 47);

  // Multi-cheque breakdown rows inside the pill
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

  cy += pillH + 22;

  // Compact business name + signature
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = `700 12px ${font}`;
  ctx.fillText(`For: ${info.businessName || 'Authorized Business'}`.slice(0, 38), cx, cy);

  if (hasSign && info.signatureDataUrl) {
    const sigImg = await loadImage(info.signatureDataUrl);
    if (sigImg) {
      const ratio = sigImg.width && sigImg.height ? sigImg.width / sigImg.height : 2.5;
      const sh = 30;
      const swSig = Math.min(118, sh * ratio);
      ctx.drawImage(sigImg, cx - swSig / 2, cy + 5, swSig, sh);
    }
    cy += 42;
  } else {
    cy += 18;
  }

  ctx.fillStyle = mut;
  ctx.font = `500 10px ${font}`;
  ctx.fillText(
    info.businessPhone ? `Authorized Signatory · ${info.businessPhone}` : 'Authorized Signatory',
    cx,
    cy,
  );

  // Lower subtle dashed perforation divider
  const qrTopY = cy + 20;
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = '#eceff5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, qrTopY);
  ctx.lineTo(x0 + tw, qrTopY);
  ctx.stroke();
  ctx.restore();

  // Centered crisp QR code (replaces barcode from reference image)
  const qrSize = 112;
  const qrY = qrTopY + 18;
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
  ctx.drawImage(qrCanvas, cx - qrSize / 2, qrY, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  ctx.textAlign = 'center';
  ctx.fillStyle = mut;
  ctx.font = `500 10.5px ${font}`;
  ctx.fillText('Scan QR to verify receipt', cx, qrY + qrSize + 18);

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
