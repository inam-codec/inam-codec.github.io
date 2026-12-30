import { GST_STATES, GSTIN_PATTERN, type LineItem, type ProductItem } from '../types/billing';

export const N = (v: unknown): number => {
  const num = parseFloat(String(v ?? ''));
  return Number.isFinite(num) ? num : 0;
};

export const R = (v: number): number => Math.round(v * 100) / 100;

export const M = (v: number): string => `₹${(Number.isFinite(v) ? v : 0).toFixed(2)}`;

export const rs = (v: number): string =>
  `₹${(Number.isFinite(v) ? v : 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const nice = (d: string): string => (d ? d.split('-').reverse().join('/') : '');

export const iso = (d: Date): string => d.toLocaleDateString('en-CA');

export const todayIso = (): string => iso(new Date());

export function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function sanitizeId(raw: unknown, prefix: string): string {
  if (typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(raw)) {
    return raw;
  }
  return safeId(prefix);
}

export function gstOk(g: string): boolean {
  const upper = g.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(upper)) return false;
  if (!GST_STATES[+upper.slice(0, 2)] && !['97', '99'].includes(upper.slice(0, 2))) {
    return false;
  }
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = chars.indexOf(upper[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return chars[(36 - (sum % 36)) % 36] === upper[14];
}

export const stateOf = (g?: string): string => {
  if (!g || g.length < 2) return '';
  const idx = +g.slice(0, 2);
  return GST_STATES[idx] ? `State: ${g.slice(0, 2)}-${GST_STATES[idx]}` : '';
};

export function words(n: number): string {
  const a =
    ' One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(
      ' ',
    );
  const t = '  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
  const w = (x: number): string =>
    x < 20
      ? a[x]
      : x < 100
        ? `${t[(x / 10) | 0]} ${a[x % 10]}`
        : x < 1000
          ? `${a[(x / 100) | 0]} Hundred ${w(x % 100)}`
          : x < 1e5
            ? `${w((x / 1000) | 0)} Thousand ${w(x % 1000)}`
            : x < 1e7
              ? `${w((x / 1e5) | 0)} Lakh ${w(x % 1e5)}`
              : `${w((x / 1e7) | 0)} Crore ${w(x % 1e7)}`;
  const p = Math.round(Math.max(0, n) * 100);
  const r = (p / 100) | 0;
  return (
    (w(r) || 'Zero') +
    ' Rupees' +
    (p % 100 ? ` and ${w(p % 100)} Paise` : '') +
    ' only'
  ).replace(/\s+/g, ' ');
}

export function eqUnit(i: Pick<LineItem, 'per' | 'mu' | 'iu' | 'u' | 'q'>): string {
  if (!i.per) return '';
  if (i.u === i.mu) return `${R(i.q * i.per)} ${i.iu}`;
  if (i.u !== i.iu) return '';
  const w = Math.floor(i.q / i.per);
  const r = R(i.q - w * i.per);
  if (!w) return '';
  return `${w} ${i.mu}${r ? ` + ${r} ${i.iu}` : ''}`;
}

export const qtyText = (i: LineItem): string => {
  const eq = eqUnit(i);
  return `${i.q} ${i.u}${eq ? ` (= ${eq})` : ''}`;
};

export function sqty(p: ProductItem, u: string, qty: number, raw: number): string {
  const per = N(p.per);
  if (!per || u !== p.mu) return `${qty} ${u}`;
  const t = Math.round(raw * per * 100) / 100;
  const w = Math.trunc(t / per);
  const r = R(t - w * per);
  return `${w} ${p.mu}${r ? ` ${r} ${p.iu}` : ''} (${t} ${p.iu})`;
}

export function loadImage(src?: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    if (!src) return res(null);
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

export function compressImage(
  file: File,
  maxDim = 500,
  initialQuality = 0.82,
  maxBytesLen = 70000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      try {
        const s = Math.min(1, maxDim / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * s));
        c.height = Math.max(1, Math.round(im.height * s));
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, 0, 0, c.width, c.height);
        let q = initialQuality;
        let out = c.toDataURL('image/jpeg', q);
        while (out.length > maxBytesLen && q > 0.25) {
          q -= 0.1;
          out = c.toDataURL('image/jpeg', q);
        }
        resolve(out);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That image could not be opened. Try a JPG or PNG.'));
    };
    im.src = url;
  });
}

export function canvasToPdfBlob(c: HTMLCanvasElement): Blob {
  const j = atob(c.toDataURL('image/jpeg', 0.98).split(',')[1]);
  const w = 595;
  const h = Math.round((595 * c.height) / c.width);
  const d = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
  let out = '%PDF-1.4\n';
  const off: number[] = [];
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`,
    `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>\nstream\n${j}\nendstream`,
    `<</Length ${d.length}>>\nstream\n${d}\nendstream`,
  ];
  objs.forEach((o, i) => {
    off.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const at = out.length;
  out +=
    'xref\n0 6\n0000000000 65535 f \n' +
    off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`;
  return new Blob([Uint8Array.from(out, (ch) => ch.charCodeAt(0))], {
    type: 'application/pdf',
  });
}

export function textPdfBlob(businessName: string, title: string, lines: string[]): Blob {
  const scale = 2;
  const W = 1000;
  const H = Math.max(1414, 200 + lines.length * 32);
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = H * scale;
  const x = c.getContext('2d')!;
  x.scale(scale, scale);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#111';
  x.font = 'bold 26px system-ui, sans-serif';
  x.fillText(businessName || 'Business', 40, 60, 920);
  x.fillText(title, 40, 100, 920);
  x.font = '19px system-ui, sans-serif';
  lines.forEach((t, i) => x.fillText(t, 40, 150 + i * 32, 920));
  return canvasToPdfBlob(c);
}

export function downloadBlob(filename: string, data: Blob | string): void {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function shareOrDownload(
  blob: Blob,
  filename: string,
  fallbackMsg?: (msg: string) => void,
): Promise<void> {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
    }
  }
  downloadBlob(filename, blob);
  fallbackMsg?.(`Saved ${filename}`);
}

export function buildCsvBlob(rows: Array<Array<string | number>>): Blob {
  const q = (v: string | number) => {
    let s = String(v ?? '');
    if (/^[=+@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const body = rows.map((r) => r.map(q).join(',')).join('\r\n');
  return new Blob([`\ufeff${body}`], { type: 'text/csv' });
}

export function computeDateRange(key: string): [string, string] {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const fy = m < 3 ? y - 1 : y;
  const q = m - (m % 3);
  if (key === 'a') return ['', ''];
  if (key === 'y') return [iso(new Date(fy, 3, 1)), iso(new Date(fy + 1, 2, 31))];
  if (key === 'q') return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))];
  if (key === 'l') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
}

export function truncStr(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}
