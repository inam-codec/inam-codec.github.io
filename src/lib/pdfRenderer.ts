import {
  TAX,
  type BankDetails,
  type BillRecord,
  type BusinessProfile,
  type Customer,
  type CustomerPayment,
  type Supplier,
} from '../types/billing';
import { computeBillPaymentSummary, computePreviousBalanceForBill } from './creditHelpers';
import { canvasToPdfBlob, eqUnit, loadImage, M, N, R, stateOf, words } from './format';

function pickSafeScale(logicalW: number, estLogicalH: number, targetScale = 2.5): number {
  const maxPixels = 14_500_000; // safely below iOS/mobile WebView ~16.7M canvas limit
  const maxByArea = Math.sqrt(maxPixels / (logicalW * Math.max(1, estLogicalH)));
  return Math.max(1.5, Math.min(targetScale, maxByArea));
}

export async function renderSaleInvoiceCanvas(
  canvas: HTMLCanvasElement,
  sale: BillRecord,
  business: BusinessProfile,
  customers: Customer[],
  bank: BankDetails,
  color: string,
  allSales: BillRecord[] = [],
  allPayments: CustomerPayment[] = [],
): Promise<void> {
  const [logo, sign] = await Promise.all([loadImage(business.logo), loadImage(business.sign)]);
  const W = 1000;
  const estH = Math.max(1414, 960 + sale.items.length * 56 + 240);
  const SCALE = pickSafeScale(W, estH, 2.5);
  const scratch = document.createElement('canvas');
  scratch.width = Math.round(W * SCALE);
  scratch.height = Math.round(estH * SCALE);
  const x = scratch.getContext('2d');
  if (!x) return;
  x.scale(SCALE, SCALE);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, estH);

  const T = (
    t: string,
    px: number,
    py: number,
    size = 18,
    o: { b?: boolean; c?: string; a?: CanvasTextAlign; w?: number } = {},
  ) => {
    x.font = `${o.b ? 'bold ' : ''}${size}px system-ui, sans-serif`;
    x.fillStyle = o.c || '#111';
    x.textAlign = o.a || 'left';
    x.fillText(t, px, py, o.w);
  };

  const P = (t: string, px: number, py: number, w: number, size = 18): number => {
    x.font = `${size}px system-ui, sans-serif`;
    for (const para of String(t || '').split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        if (line && x.measureText(`${line} ${word}`).width > w) {
          T(line, px, py, size, { w });
          py += size + 7;
          line = word;
        } else {
          line = line ? `${line} ${word}` : word;
        }
      }
      if (line) {
        T(line, px, py, size, { w });
        py += size + 7;
      }
    }
    return py;
  };

  let y = 60;
  T(business.name, 40, y, 32, { b: true, w: 700 });
  if (logo) {
    const k = Math.min(180 / logo.width, 110 / logo.height);
    x.drawImage(logo, 960 - logo.width * k, 25, logo.width * k, logo.height * k);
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
    40,
    y + 34,
    700,
  );
  y = Math.max(y, 145);
  x.fillStyle = color;
  x.fillRect(40, y, 920, 4);
  T('Tax Invoice', 500, y + 44, 28, { a: 'center', b: true, c: color });
  y += 85;

  T('Bill to', 40, y, 18, { b: true });
  T(`Invoice no: ${sale.pre}${sale.no}`, 960, y, 18, { a: 'right' });
  T(`Date: ${sale.date.split('-').reverse().join('-')}`, 960, y + 27, 18, { a: 'right' });
  if (sale.state && sale.state !== 'Select state') {
    T(`Place of supply: ${sale.state}`, 960, y + 54, 18, { a: 'right' });
  }
  if (sale.eway) {
    T(`E-way bill: ${sale.eway}`, 960, y + 81, 18, { a: 'right' });
  }

  const cust = customers.find((c) => c.name.toLowerCase() === sale.cust.toLowerCase());
  let ly = P(
    [
      sale.cust,
      sale.cph,
      cust?.addr || '',
      cust?.email || '',
      cust?.gstin ? `GSTIN: ${cust.gstin}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    40,
    y + 27,
    480,
  );
  if (sale.ship) {
    T('Ship to', 40, ly + 8, 18, { b: true });
    ly = P(sale.ship, 40, ly + 35, 480);
  }
  y = Math.max(ly, y + 100) + 10;

  const col = [48, 80, 282, 442, 530, 624, 732, 848, 952];
  const widths = [26, 195, 78, 76, 82, 88, 102, 110, 98];
  const row = (v: Array<string | number>, yy: number, o: { c?: string; b?: boolean; s?: number } = {}) => {
    v.forEach((t, i) =>
      T(String(t), col[i], yy, o.s ?? 14, {
        c: o.c,
        b: o.b,
        a: i > 2 ? 'right' : 'left',
        w: widths[i],
      }),
    );
  };

  x.fillStyle = color;
  x.fillRect(40, y, 920, 46);
  row(['#', 'Item name', 'HSN/SAC', 'Qty', '', '', 'Discount', 'GST', 'Amount'], y + 28, {
    c: '#fff',
    b: true,
    s: 14,
  });
  row(['', '', '', '', 'Price/', 'Rate', '', '', ''], y + 19, {
    c: '#fff',
    b: true,
    s: 14,
  });
  row(['', '', '', '', 'unit', '(incl. tax)', '', '', ''], y + 36, {
    c: '#fff',
    b: true,
    s: 13,
  });
  y += 72;

  let sub = 0;
  let qty = 0;
  let disc = 0;
  let tax = 0;
  const rates: Record<string, number> = {};
  sale.items.forEach((i, n) => {
    const [label, rt] = TAX[i.tx] || TAX[0];
    const inclUnit = R(i.base * (1 + rt / 100));
    sub += i.sub;
    qty += i.q;
    disc += i.da;
    tax += i.ta;
    if (rt) rates[label] = (rates[label] || 0) + i.ta;
    row(
      [
        n + 1,
        i.name,
        i.hsn || '',
        `${i.q} ${i.u}`,
        i.base.toFixed(2),
        inclUnit.toFixed(2),
        `${i.da.toFixed(2)} (${i.dp}%)`,
        `${i.ta.toFixed(2)} (${rt}%)`,
        i.total.toFixed(2),
      ],
      y,
    );
    if (i.per) {
      const e = eqUnit(i);
      if (e) {
        T(`= ${e}`, 80, y + 19, 13, { c: '#555', w: 195 });
        y += 19;
      }
    }
    y += 30;
  });

  x.fillStyle = '#999';
  x.fillRect(40, y, 920, 1);
  y += 28;
  if (sale.items.length) {
    row(
      ['', 'Total', '', String(qty), '', '', disc.toFixed(2), tax.toFixed(2), sale.total.toFixed(2)],
      y,
      { b: true, s: 15 },
    );
  }
  y += 45;

  let ry = y;
  const kv = (k: string, v: number, b?: boolean) => {
    T(k, 560, ry, 18, { b });
    T(M(v), 950, ry, 18, { a: 'right', b });
    ry += 30;
  };
  if (sale.items.length) {
    kv('Sub total', sub);
    if (disc) kv('Discount', disc);
  }
  for (const [l, a] of Object.entries(rates)) {
    const rt = parseFloat(l.split('@')[1]);
    if (l[0] === 'I') kv(l, a);
    else {
      const half = R(a / 2);
      kv(`SGST@${rt / 2}%`, half);
      kv(`CGST@${rt / 2}%`, R(a - half));
    }
  }
  const liveSummary =
    allPayments.length > 0 ? computeBillPaymentSummary(sale, allPayments) : null;
  const rec = liveSummary ? liveSummary.confirmedPaid : sale.rc ? N(sale.rv) : 0;
  const billDue = liveSummary ? liveSummary.balance : sale.due;
  const livePrev =
    allSales.length > 0
      ? computePreviousBalanceForBill(sale, allSales, allPayments)
      : N(sale.prev);
  kv('Total', sale.total, true);
  kv('Received', rec);
  kv('Balance', billDue);
  if (disc) kv('You saved', disc);
  kv('Previous balance', livePrev);
  kv('Current balance', R(billDue + livePrev), true);

  T('Invoice amount in words', 40, y, 18, { b: true });
  let a = P(words(sale.total), 40, y + 28, 470);
  T(sale.tt || 'Terms and conditions', 40, a + 16, 18, { b: true });
  a = P(sale.terms, 40, a + 44, 470);
  y = Math.max(a, ry) + 35;

  let z = y;
  if (bank.bn || bank.ac || bank.ifsc || bank.hold) {
    T('Pay to', 40, y, 18, { b: true });
    z = P(
      [
        ['Bank', bank.bn],
        ['A/C no', bank.ac],
        ['IFSC', bank.ifsc],
        ['Holder', bank.hold],
      ]
        .filter((v) => v[1])
        .map((v) => v.join(': '))
        .join('\n'),
      40,
      y + 28,
      500,
    );
  }

  T(`For: ${business.name}`, 950, y, 18, { a: 'right', w: 380 });
  if (sign) {
    const k = Math.min(220 / sign.width, 90 / sign.height);
    x.drawImage(sign, 950 - sign.width * k, y + 15, sign.width * k, sign.height * k);
  }
  T('Authorised signatory', 950, y + 135, 18, { a: 'right', b: true });

  const H = Math.min(estH, Math.ceil(Math.max(z, y + 165, 1414)));
  const outW = Math.round(W * SCALE);
  const outH = Math.round(H * SCALE);
  canvas.width = outW;
  canvas.height = outH;
  const outCtx = canvas.getContext('2d');
  if (outCtx) {
    outCtx.fillStyle = '#fff';
    outCtx.fillRect(0, 0, outW, outH);
    outCtx.drawImage(scratch, 0, 0, outW, outH, 0, 0, outW, outH);
  }
}

export async function renderPurchaseBillPdf(
  b: BillRecord,
  business: BusinessProfile,
  suppliers: Supplier[],
  purchases: BillRecord[],
): Promise<Blob> {
  const v = suppliers.find((s) => s.name.toLowerCase() === b.cust.toLowerCase());
  const g = b.gstin || v?.gstin || '';
  const [sign, logo] = await Promise.all([loadImage(business.sign), loadImage(business.logo)]);
  const W = 1000;
  const estH = Math.max(1414, 1020 + b.items.length * 76 + 260);
  const SCALE = pickSafeScale(W, estH, 2.5);
  const col = '#8f89dc';
  const scratch = document.createElement('canvas');
  scratch.width = Math.round(W * SCALE);
  scratch.height = Math.round(estH * SCALE);
  const x = scratch.getContext('2d')!;
  x.scale(SCALE, SCALE);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, estH);

  const T = (
    t: string,
    px: number,
    py: number,
    size = 17,
    o: { b?: boolean; c?: string; r?: boolean; w?: number } = {},
  ) => {
    x.font = `${o.b ? 'bold ' : ''}${size}px system-ui, sans-serif`;
    x.fillStyle = o.c || '#000';
    x.textAlign = o.r ? 'right' : 'left';
    x.fillText(t, px, py, o.w);
  };

  const wrap = (t: string, w: number, size = 17): string[] => {
    x.font = `${size}px system-ui, sans-serif`;
    const out: string[] = [];
    for (const para of String(t || '').split('\n')) {
      let l = '';
      for (const word of para.split(' ')) {
        if (l && x.measureText(`${l} ${word}`).width > w) {
          out.push(l);
          l = word;
        } else {
          l = l ? `${l} ${word}` : word;
        }
      }
      if (l) out.push(l);
    }
    return out;
  };

  const P = (t: string, px: number, py: number, w: number): number => {
    for (const l of wrap(t, w)) {
      T(l, px, py, 17, { w });
      py += 28;
    }
    return py;
  };

  T(business.name, 50, 70, 28, { b: true, w: 700 });
  if (logo) {
    const k = Math.min(180 / logo.width, 110 / logo.height);
    x.drawImage(logo, 950 - logo.width * k, 40, logo.width * k, logo.height * k);
  }
  let y = P(
    [
      [business.address, business.pin].filter(Boolean).join(' - '),
      business.phone ? `Phone no.: ${business.phone}` : '',
      business.email ? `Email: ${business.email}` : '',
      business.gstin ? `GSTIN: ${business.gstin}` : '',
      stateOf(business.gstin),
    ]
      .filter(Boolean)
      .join('\n'),
    50,
    103,
    700,
  );
  x.fillStyle = col;
  x.fillRect(45, y - 12, 910, 2);
  T('Bill', 480, y + 28, 28, { b: true, c: col });
  y += 80;

  T('Bill From', 50, y, 17, { b: true });
  T('Bill Details', 950, y, 17, { r: true, b: true });
  let dy = y + 31;
  for (const t of [
    b.no ? `Bill No.: ${b.no}` : '',
    `Date: ${b.date.split('-').reverse().join('-')}`,
    b.state && b.state !== 'Select state' ? `Place of supply: ${b.state}` : '',
    b.eway ? `E-way bill: ${b.eway}` : '',
  ].filter(Boolean)) {
    T(t, 950, dy, 17, { r: true, w: 420 });
    dy += 28;
  }

  T(b.cust, 50, y + 31, 17, { b: true, w: 480 });
  const ly = P(
    [
      v?.addr || '',
      b.cph || v?.phone ? `Contact: ${b.cph || v?.phone}` : '',
      g ? `GSTIN Number: ${g}` : '',
      stateOf(g),
    ]
      .filter(Boolean)
      .join('\n'),
    50,
    y + 61,
    480,
  );
  y = Math.max(ly, dy) + 10;

  x.fillStyle = col;
  x.fillRect(45, y, 910, 46);
  const hd = (t: string, px: number, r?: boolean, yy = y + 27, s = 14) =>
    T(t, px, yy, s, { r, c: '#fff', b: true });
  hd('#', 52);
  hd('Item Name', 84);
  hd('HSN/SAC', 280);
  hd('Qty', 434, true);
  hd('Unit', 506, true);
  hd('Price/Unit', 612, true);
  hd('Rate', 722, true, y + 20, 14);
  hd('(incl. tax)', 722, true, y + 37, 13);
  hd('GST', 836, true);
  hd('Amount', 950, true);
  y += 46;

  let sub = 0;
  let qty = 0;
  let tax = 0;
  let disc = 0;
  const rates: Record<string, number> = {};
  b.items.forEach((i, n) => {
    const [label, rt] = TAX[i.tx] || TAX[0];
    const inclUnit = R(i.base * (1 + rt / 100));
    sub += i.sub;
    qty += i.q;
    tax += i.ta;
    disc += i.da;
    if (rt) rates[label] = (rates[label] || 0) + i.ta;
    const eq = i.per ? eqUnit(i) : '';
    const nm = wrap(i.name + (eq ? `\n= ${eq}` : ''), 184, 15);
    const h = Math.max(2, nm.length) * 21 + 14;
    const m = y + h / 2 + 5;
    T(String(n + 1), 52, m, 15, { w: 26 });
    nm.forEach((l, k) => T(l, 84, m - (nm.length - 1) * 10 + k * 21, 15, { w: 188 }));
    T(i.hsn || '', 280, m, 14, { w: 82 });
    T(String(i.q), 434, m, 15, { r: true, w: 66 });
    T(i.u, 506, m, 15, { r: true, w: 66 });
    T(M(i.base), 612, m, 15, { r: true, w: 98 });
    T(M(inclUnit), 722, m, 15, { r: true, w: 102 });
    T(M(i.ta), 836, m - 9, 14, { r: true, w: 106 });
    T(`(${rt}%)`, 836, m + 11, 13, { r: true, w: 106 });
    T(M(i.total), 950, m, 15, { r: true, w: 106 });
    y += h;
  });

  const rule = () => {
    x.fillStyle = '#777';
    x.fillRect(45, y, 910, 1);
  };
  rule();
  if (b.items.length) {
    T('Total', 84, y + 26, 16, { b: true });
    T(String(qty), 434, y + 26, 16, { r: true, b: true });
    T(M(tax), 836, y + 26, 16, { r: true, b: true });
    T(M(b.total), 950, y + 26, 16, { r: true, b: true });
    y += 38;
    rule();
  }
  y += 36;

  let ry = y;
  const kv = (k: string, a: number, hi?: boolean) => {
    if (hi) {
      x.fillStyle = col;
      x.fillRect(520, ry - 21, 435, 30);
    }
    const o = { c: hi ? '#fff' : '#000' };
    T(k, 525, ry, 17, o);
    T(M(a), 950, ry, 17, { ...o, r: true });
    ry += 30;
  };
  if (b.items.length) {
    kv('Sub Total', sub);
    if (disc) kv('Discount', disc);
  }
  for (const [l, a] of Object.entries(rates)) {
    const rt = parseFloat(l.split('@')[1]);
    if (l[0] === 'I') kv(l, a);
    else {
      const half = R(a / 2);
      kv(`SGST@${rt / 2}%`, half);
      kv(`CGST@${rt / 2}%`, R(a - half));
    }
  }
  const supOwed = v
    ? R(
        purchases
          .filter((p) => p.cust.toLowerCase() === v.name.toLowerCase())
          .reduce((acc, p) => acc + p.due, (v.dir === 'recv' ? -1 : 1) * N(v.ob)),
      )
    : 0;
  const prev = R(supOwed - (purchases.some((p) => p.id === b.id) ? b.due : 0));
  kv('Total', b.total, true);
  kv('Paid', R(b.total - b.due));
  kv('Balance', b.due);
  kv('Previous Balance', prev);
  kv('Current Balance', R(prev + b.due));
  x.fillStyle = '#777';
  x.fillRect(520, ry - 18, 435, 1);

  T('Bill Amount in words', 50, y, 17, { b: true });
  let a = P(words(b.total), 50, y + 30, 440);
  if (b.terms) {
    T('Terms and Conditions', 50, a + 12, 17, { b: true });
    a = P(b.terms, 50, a + 42, 440);
  }
  y = Math.max(a, ry) + 20;
  T(`For: ${business.name}`, 620, y, 17, { w: 330 });
  if (sign) {
    const k = Math.min(200 / sign.width, 80 / sign.height);
    x.drawImage(sign, 700, y + 20, sign.width * k, sign.height * k);
  }
  T('Authorized Signatory', 700, y + 130, 17, { b: true });

  const H = Math.min(estH, Math.ceil(Math.max(y + 170, 1414)));
  const outW = Math.round(W * SCALE);
  const outH = Math.round(H * SCALE);
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const outCtx = c.getContext('2d')!;
  outCtx.fillStyle = '#fff';
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.drawImage(scratch, 0, 0, outW, outH, 0, 0, outW, outH);
  return canvasToPdfBlob(c);
}
