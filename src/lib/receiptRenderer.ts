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
    `Receipt No.: ${info.receiptNo}`,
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

/** Crisp modern matte thermal paper texture (clean white with ultra-subtle micro-grain). */
function drawModernThermalTexture(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  tw: number,
  th: number,
): void {
  const grad = ctx.createLinearGradient(x0, y0, x0, y0 + th);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.5, '#fbfcfe');
  grad.addColorStop(0.88, '#f6f7fa');
  grad.addColorStop(1, '#eef0f5');
  ctx.fillStyle = grad;
  ctx.fillRect(x0, y0, tw, th);

  // Subtle modern satin diagonal highlight
  const sheen = ctx.createLinearGradient(x0, y0, x0 + tw, y0 + th * 0.45);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  sheen.addColorStop(0.5, 'rgba(241, 243, 248, 0.25)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x0, y0, tw, th);

  // Ultra-fine matte thermal coating grain (deterministic)
  let seed = 48271;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 360; i++) {
    const px = x0 + rand() * tw;
    const py = y0 + rand() * th;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(20, 21, 26, 0.018)' : 'rgba(100, 108, 128, 0.02)';
    ctx.fillRect(px, py, 1, 1);
  }
}

export async function renderPaymentReceiptCanvas(info: ReceiptData): Promise<HTMLCanvasElement> {
  const hasSign = Boolean(info.signatureDataUrl && info.signatureDataUrl.startsWith('data:image/'));
  const hasLogo = Boolean(info.businessLogo && info.businessLogo.startsWith('data:image/'));
  const hasMode = Boolean(info.method);
  const multiCheques = info.cheques && info.cheques.length > 1 ? info.cheques : [];
  const multiH = multiCheques.length > 0 ? 22 + multiCheques.length * 32 : 0;
  const W = 392;
  const H = 708 + (hasSign ? 38 : 0) + (hasMode ? 22 : 0) + multiH;
  const SCALE = 3; // Print-grade crisp HD output
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(SCALE, SCALE);

  const font = "'Urbanist', system-ui, -apple-system, sans-serif";
  const ink = '#14151a';
  const mut = '#646878';
  const line = '#e5e7ef';
  const ok = '#15803d';
  const err = '#dc2626';

  // Sleek dark graphite backdrop for exported HD image
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#1e2028');
  bgGrad.addColorStop(1, '#121318');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const x0 = 24;
  const y0 = 22;
  const tw = W - 48;
  const th = H - 48;
  const r = 16;
  const notchY = y0 + 158;
  const notchR = 10;
  const teeth = 20;
  const toothH = 8;

  const traceTicket = () => {
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.lineTo(x0 + tw - r, y0);
    ctx.quadraticCurveTo(x0 + tw, y0, x0 + tw, y0 + r);
    ctx.lineTo(x0 + tw, notchY - notchR);
    ctx.arc(x0 + tw, notchY, notchR, -Math.PI / 2, Math.PI / 2, true);
    ctx.lineTo(x0 + tw, y0 + th);

    const toothW = tw / teeth;
    for (let i = teeth - 1; i >= 0; i--) {
      const midX = x0 + (i + 0.5) * toothW;
      const leftX = x0 + i * toothW;
      ctx.lineTo(midX, y0 + th + toothH);
      ctx.lineTo(leftX, y0 + th);
    }

    ctx.lineTo(x0, notchY + notchR);
    ctx.arc(x0, notchY, notchR, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(x0, y0 + r);
    ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
    ctx.closePath();
  };

  // Ticket drop shadow
  ctx.save();
  traceTicket();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Clip crisp modern white thermal paper inside ticket silhouette
  ctx.save();
  traceTicket();
  ctx.clip();
  drawModernThermalTexture(ctx, x0, y0, tw, th + toothH + 2);

  // Clean subtle hairline accent stripe across top (subtle nod to golden printer)
  const topBar = ctx.createLinearGradient(x0, y0, x0 + tw, y0);
  topBar.addColorStop(0, '#c79a2e');
  topBar.addColorStop(0.5, '#f0d383');
  topBar.addColorStop(1, '#b88922');
  ctx.fillStyle = topBar;
  ctx.fillRect(x0, y0, tw, 4);
  ctx.restore();

  const cx = x0 + tw / 2;
  const lx = x0 + 26;
  const rx = x0 + tw - 26;

  // Modern circular logo badge (or emerald check seal fallback)
  ctx.beginPath();
  ctx.arc(cx, y0 + 48, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#f4f5f9';
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  let drewLogo = false;
  if (hasLogo && info.businessLogo) {
    const logoImg = await loadImage(info.businessLogo);
    if (logoImg && logoImg.width && logoImg.height) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, y0 + 48, 22, 0, Math.PI * 2);
      ctx.clip();
      const k = Math.max(44 / logoImg.width, 44 / logoImg.height);
      const dw = logoImg.width * k;
      const dh = logoImg.height * k;
      ctx.drawImage(logoImg, cx - dw / 2, y0 + 48 - dh / 2, dw, dh);
      ctx.restore();
      drewLogo = true;
    }
  }

  if (!drewLogo) {
    ctx.beginPath();
    ctx.arc(cx, y0 + 48, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#ecfdf3';
    ctx.fill();

    ctx.strokeStyle = ok;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 7, y0 + 48.5);
    ctx.lineTo(cx - 2, y0 + 53.5);
    ctx.lineTo(cx + 8, y0 + 42.5);
    ctx.stroke();
  }

  // Modern crisp header typography
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = `700 21px ${font}`;
  ctx.fillText('Payment Receipt', cx, y0 + 96);

  ctx.fillStyle = mut;
  ctx.font = `500 11px ${font}`;
  ctx.fillText('Payment-In · Official Receipt', cx, y0 + 114);

  ctx.fillStyle = ink;
  ctx.font = `700 14px ${font}`;
  ctx.fillText(info.customerName.slice(0, 34), cx, y0 + 138);

  // Clean dashed tear perforation line
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#d4d7e2';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0 + 20, notchY);
  ctx.lineTo(x0 + tw - 20, notchY);
  ctx.stroke();
  ctx.restore();

  // 2-column metadata row
  let cy = notchY + 26;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `500 10.5px ${font}`;
  ctx.fillText('Receipt No.', lx, cy);

  ctx.textAlign = 'right';
  ctx.fillText('Date', rx, cy);

  cy += 17;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13px ${font}`;
  ctx.fillText(info.receiptNo, lx, cy);

  ctx.textAlign = 'right';
  ctx.font = `600 12px ${font}`;
  ctx.fillText(`${info.dateLabel}${info.timeLabel ? ` · ${info.timeLabel}` : ''}`, rx, cy);

  // Clean modern rounded ledger card
  cy += 18;
  const boxH = (hasMode ? 128 : 102) + multiH;
  ctx.fillStyle = '#f5f6fa';
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(lx - 4, cy, tw - 44, boxH, 12);
  ctx.fill();
  ctx.stroke();

  const rowX1 = lx + 12;
  const rowX2 = rx - 12;
  let ry = cy + 28;

  // Received
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `600 13px ${font}`;
  ctx.fillText('Received', rowX1, ry);
  ctx.textAlign = 'right';
  ctx.fillStyle = ok;
  ctx.font = `800 15px ${font}`;
  ctx.fillText(M(info.received), rowX2, ry);

  // Previous Balance
  ry += 28;
  ctx.textAlign = 'left';
  ctx.fillStyle = mut;
  ctx.font = `500 12.5px ${font}`;
  ctx.fillText('Previous Balance', rowX1, ry);
  ctx.textAlign = 'right';
  ctx.fillStyle = ink;
  ctx.font = `700 13px ${font}`;
  ctx.fillText(M(info.previousBalance), rowX2, ry);

  // Hairline divider
  ry += 12;
  ctx.strokeStyle = '#dfe2ec';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rowX1, ry);
  ctx.lineTo(rowX2, ry);
  ctx.stroke();

  // Current Balance
  ry += 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `700 13px ${font}`;
  ctx.fillText('Current Balance', rowX1, ry);
  ctx.textAlign = 'right';
  ctx.fillStyle = info.currentBalance > 0 ? err : ok;
  ctx.font = `800 15px ${font}`;
  ctx.fillText(M(info.currentBalance), rowX2, ry);

  if (hasMode) {
    ry += 23;
    ctx.textAlign = 'left';
    ctx.fillStyle = mut;
    ctx.font = `500 11px ${font}`;
    const modeText =
      multiCheques.length > 0
        ? `Multi cheque (${multiCheques.length})`
        : info.details
          ? `${info.method} · ${info.details}`
          : String(info.method);
    ctx.fillText(`Mode: ${modeText}`.slice(0, 40), rowX1, ry);
  }

  if (multiCheques.length > 0) {
    ry += 14;
    ctx.strokeStyle = '#dfe2ec';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(rowX1, ry);
    ctx.lineTo(rowX2, ry);
    ctx.stroke();

    ry += 14;
    ctx.textAlign = 'left';
    ctx.fillStyle = mut;
    ctx.font = `700 9.5px ${font}`;
    ctx.fillText('Cheque Breakdown', rowX1, ry);

    for (let i = 0; i < multiCheques.length; i++) {
      const chq = multiCheques[i];
      ry += 16;
      ctx.textAlign = 'left';
      ctx.fillStyle = ink;
      ctx.font = `700 11px ${font}`;
      const title = chq.chequeNumber ? `Chq ${i + 1} · #${chq.chequeNumber}` : `Chq ${i + 1}`;
      ctx.fillText(title.slice(0, 26), rowX1, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = ok;
      ctx.font = `700 11.5px ${font}`;
      ctx.fillText(M(chq.amount), rowX2, ry);

      ry += 13;
      ctx.textAlign = 'left';
      ctx.fillStyle = mut;
      ctx.font = `500 9.5px ${font}`;
      const meta = [chq.chequeBank || '', fmtChqDate(chq.chequeDate)].filter(Boolean).join(' · ');
      ctx.fillText((meta || 'Details not entered').slice(0, 44), rowX1, ry);
    }
  }

  cy += boxH + 22;

  // For: Business Name + Signature + Authorized Signatory
  ctx.textAlign = 'center';
  ctx.fillStyle = ink;
  ctx.font = `700 12.5px ${font}`;
  ctx.fillText(`For: ${info.businessName || 'Authorized Business'}`.slice(0, 38), cx, cy);

  if (hasSign && info.signatureDataUrl) {
    const sigImg = await loadImage(info.signatureDataUrl);
    if (sigImg) {
      const ratio = sigImg.width && sigImg.height ? sigImg.width / sigImg.height : 2.5;
      const sh = 34;
      const swSig = Math.min(130, sh * ratio);
      ctx.drawImage(sigImg, cx - swSig / 2, cy + 7, swSig, sh);
    }
    cy += 46;
  } else {
    cy += 22;
  }

  ctx.strokeStyle = '#d4d7e2';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx - 64, cy - 11);
  ctx.lineTo(cx + 64, cy - 11);
  ctx.stroke();

  ctx.fillStyle = mut;
  ctx.font = `500 10.5px ${font}`;
  ctx.fillText('Authorized Signatory', cx, cy + 2);

  // Lower dashed perforation line
  const qrTopY = cy + 19;
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#d4d7e2';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0 + 20, qrTopY);
  ctx.lineTo(x0 + tw - 20, qrTopY);
  ctx.stroke();
  ctx.restore();

  // Framed crisp QR code
  const qrSize = 98;
  const framePad = 6;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(
    cx - qrSize / 2 - framePad,
    qrTopY + 13,
    qrSize + framePad * 2,
    qrSize + framePad * 2,
    10,
  );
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
  ctx.drawImage(qrCanvas, cx - qrSize / 2, qrTopY + 13 + framePad, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  ctx.textAlign = 'center';
  ctx.fillStyle = mut;
  ctx.font = `500 10.5px ${font}`;
  ctx.fillText('Scan to verify receipt details', cx, qrTopY + 140);

  // Modern closing greeting
  ctx.fillStyle = ink;
  ctx.font = `700 12px ${font}`;
  ctx.fillText('Thank you for your payment!', cx, qrTopY + 166);
  ctx.fillStyle = mut;
  ctx.font = `500 10px ${font}`;
  ctx.fillText('We appreciate your business.', cx, qrTopY + 181);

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
