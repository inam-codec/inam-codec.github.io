import {
  SUPPLY_STATES,
  TAX,
  UNITS,
  type BillRecord,
  type LineItem,
} from '../types/billing';
import { compressImage, N, R, safeId, todayIso } from './format';

export interface ScannedBillItem {
  name: string;
  hsn: string;
  qty: number;
  unit: string;
  rate: number;
  withTax: boolean;
  taxRate: number;
  discountPercent: number;
  discountAmount: number;
}

export interface ScannedBillData {
  billType: 'sale' | 'purchase';
  confidence: 'high' | 'medium' | 'low';
  prefix: string;
  billNo: string;
  date: string;
  partyName: string;
  partyPhone: string;
  partyGstin: string;
  partyAddress: string;
  eway: string;
  placeOfSupply: string;
  paymentMode: string;
  isIgst: boolean;
  total: number;
  amountPaid: number;
  isCashPaid: boolean;
  note: string;
  items: ScannedBillItem[];
}

const UNIT_ALIASES: Record<string, string> = {
  pc: 'Pcs',
  pcs: 'Pcs',
  piece: 'Pcs',
  pieces: 'Pcs',
  no: 'Pcs',
  nos: 'Pcs',
  num: 'Pcs',
  ea: 'Pcs',
  each: 'Pcs',
  unit: 'Unt',
  units: 'Unt',
  unt: 'Unt',
  kg: 'Kg',
  kgs: 'Kg',
  kilogram: 'Kg',
  kilograms: 'Kg',
  l: 'Ltr',
  ltr: 'Ltr',
  ltrs: 'Ltr',
  litre: 'Ltr',
  liter: 'Ltr',
  litres: 'Ltr',
  liters: 'Ltr',
  bag: 'Bag',
  bags: 'Bag',
  btl: 'Btl',
  bottle: 'Btl',
  bottles: 'Btl',
  box: 'Box',
  boxes: 'Box',
  bdl: 'Bdl',
  bundle: 'Bdl',
  bundles: 'Bdl',
  can: 'Can',
  cans: 'Can',
  ctn: 'Ctn',
  carton: 'Ctn',
  cartons: 'Ctn',
  cbm: 'Cbm',
  day: 'Day',
  days: 'Day',
  dzn: 'Dzn',
  doz: 'Dzn',
  dozen: 'Dzn',
  dozens: 'Dzn',
  strp: 'Strp',
  strip: 'Strp',
  strips: 'Strp',
  tin: 'Tin',
  tins: 'Tin',
};

function resolveUnit(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (UNIT_ALIASES[clean]) return UNIT_ALIASES[clean];
  const exact = UNITS.find(([code]) => code.toLowerCase() === clean);
  return exact ? exact[0] : 'Pcs';
}

function resolveTaxIndex(taxRate: number, isIgst: boolean): number {
  const r = N(taxRate);
  if (r <= 0) return 0; // None
  const preferredPrefix = isIgst ? 'IGST@' : 'GST@';
  let bestIdx = 0;
  let bestDiff = Infinity;
  TAX.forEach(([label, rate], idx) => {
    if (!label.startsWith(preferredPrefix)) return;
    const diff = Math.abs(rate - r);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function resolveState(raw: string): string {
  const q = raw.trim().toLowerCase();
  if (!q) return 'Select state';
  const found = SUPPLY_STATES.find(
    (s) => s !== 'Select state' && (s.toLowerCase() === q || s.toLowerCase().includes(q)),
  );
  return found || 'Select state';
}

export function buildLineItemFromScan(item: ScannedBillItem, isIgst: boolean): LineItem {
  const tx = resolveTaxIndex(item.taxRate, isIgst);
  const t = (TAX[tx]?.[1] ?? 0) / 100;
  const qty = item.qty > 0 ? item.qty : 1;
  const wt: '0' | '1' = item.withTax ? '1' : '0';
  const base = N(item.rate) / (wt === '1' ? 1 + t : 1);
  const sub = R(base * qty);

  let da = 0;
  let dp = 0;
  if (item.discountAmount > 0) {
    da = Math.min(R(item.discountAmount), sub);
    dp = sub ? R((da / sub) * 100) : 0;
  } else if (item.discountPercent > 0) {
    dp = Math.min(R(item.discountPercent), 100);
    da = R((sub * dp) / 100);
  }

  const ta = R((sub - da) * t);
  const total = R(sub - da + ta);
  const unit = resolveUnit(item.unit);

  return {
    name: item.name.trim(),
    hsn: item.hsn.trim(),
    q: qty,
    u: unit,
    r: String(R(item.rate)),
    wt,
    tx,
    base,
    sub,
    dp,
    da,
    ta,
    total,
    mu: unit,
    iu: '',
    per: 0,
  };
}

export function buildBillRecordFromScan(
  scanned: ScannedBillData,
  mode: 'sale' | 'purchase',
  settings: { pre: string; terms: string },
  sales: BillRecord[],
  attachedPic: string,
): BillRecord {
  const isPurchase = mode === 'purchase';
  const items = scanned.items.map((it) => buildLineItemFromScan(it, scanned.isIgst));
  const itemsTotal = R(items.reduce((a, i) => a + N(i.total), 0));
  const total = items.length > 0 ? itemsTotal : R(N(scanned.total));

  const lastSale = [...sales].sort((a, b) => N(b.no) - N(a.no))[0];
  const fallbackNo = isPurchase ? '' : String((N(lastSale?.no) || 0) + 1);
  const billNo = scanned.billNo || fallbackNo;
  const prefix = isPurchase ? '' : scanned.prefix || settings.pre || lastSale?.pre || 'GST/2026-27/';

  const paid = scanned.isCashPaid ? total : Math.min(total, N(scanned.amountPaid));
  const hasPayment = scanned.isCashPaid || paid > 0;
  const due = R(Math.max(0, total - paid));

  return {
    id: safeId(isPurchase ? 'p' : 's'),
    pre: prefix,
    no: billNo,
    date: scanned.date || todayIso(),
    cust: scanned.partyName,
    cph: scanned.partyPhone,
    gstin: isPurchase ? scanned.partyGstin : undefined,
    eway: scanned.eway,
    ship: isPurchase ? '' : scanned.partyAddress,
    items,
    tot: total > 0 ? total.toFixed(2) : '',
    total,
    rc: hasPayment,
    rv: hasPayment ? paid.toFixed(2) : '',
    prev: '',
    due,
    pay: scanned.paymentMode || 'Cash',
    state: resolveState(scanned.placeOfSupply),
    note: scanned.note,
    pic: attachedPic,
    file: null,
    tt: isPurchase ? 'Terms and conditions' : 'Sale invoice',
    terms: isPurchase ? '' : settings.terms ?? 'Thank you for doing business with us.',
    cash: scanned.isCashPaid && due === 0,
  };
}

export async function prepareFileForScan(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewDataUrl: string;
  attachPic: string;
}> {
  if (file.type === 'application/pdf') {
    if (file.size > 6 * 1024 * 1024) {
      throw new Error('PDF is over 6 MB. Please upload a smaller bill PDF.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read PDF file.'));
      reader.readAsDataURL(file);
    });
    return {
      base64: dataUrl.replace(/^data:[^;]+;base64,/, ''),
      mimeType: 'application/pdf',
      previewDataUrl: '',
      attachPic: '',
    };
  }

  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a photo (JPG/PNG/WebP) or PDF bill.');
  }

  // Keep high clarity for AI text extraction, plus a lighter thumbnail for saving inside Firestore.
  const scanDataUrl = await compressImage(file, 1600, 0.85, 2_500_000);
  const attachPic = await compressImage(file, 600, 0.6, 95_000);
  return {
    base64: scanDataUrl.replace(/^data:[^;]+;base64,/, ''),
    mimeType: 'image/jpeg',
    previewDataUrl: scanDataUrl,
    attachPic,
  };
}

export async function scanBillWithAI(params: {
  base64: string;
  mimeType: string;
  modeHint: 'auto' | 'sale' | 'purchase';
  businessName?: string;
  businessGstin?: string;
}): Promise<ScannedBillData> {
  let baseUrl = String(import.meta.env.VITE_SCAN_API_URL || '').trim().replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
    baseUrl = `https://${baseUrl}`;
  }
  const endpoint = `${baseUrl}/api/scan-bill`;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: params.base64,
        mimeType: params.mimeType,
        modeHint: params.modeHint,
        businessName: params.businessName || '',
        businessGstin: params.businessGstin || '',
      }),
    });
  } catch {
    throw new Error('Could not reach the bill scanner service. Check your connection.');
  }

  if (res.status === 404 || res.status === 405) {
    throw new Error(
      'Bill scanning needs the full-stack server URL (it is not available on static GitHub Pages).',
    );
  }

  let data: { bill?: ScannedBillData; error?: string } = {};
  try {
    data = (await res.json()) as { bill?: ScannedBillData; error?: string };
  } catch {
    // ignore JSON parse failure
  }

  if (!res.ok || !data.bill) {
    throw new Error(data.error || 'Could not scan this bill. Please try a clearer photo.');
  }

  return data.bill;
}
