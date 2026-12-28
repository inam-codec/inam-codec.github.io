import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5 MB binary after base64 decoding
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GSTIN_CLEAN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]{3}$/;

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

const BILL_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    billType: {
      type: 'string',
      enum: ['sale', 'purchase'],
      description:
        'Whether this document is a sale invoice issued by the user business or a purchase bill from a supplier.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence in extracted fields based on image legibility.',
    },
    prefix: {
      type: 'string',
      description: 'Invoice number prefix if present (e.g. GST/2026-27/ or INV-), else empty string.',
    },
    billNo: {
      type: 'string',
      description: 'Bill or invoice number without prefix (or full bill number if no clear prefix).',
    },
    date: {
      type: 'string',
      description: 'Bill date in YYYY-MM-DD format. Empty string if unreadable.',
    },
    partyName: {
      type: 'string',
      description: 'Counterparty name (customer for sale bills, supplier/vendor for purchase bills).',
    },
    partyPhone: {
      type: 'string',
      description: 'Counterparty phone number if printed, else empty string.',
    },
    partyGstin: {
      type: 'string',
      description: 'Counterparty 15-character GSTIN in uppercase if printed, else empty string.',
    },
    partyAddress: {
      type: 'string',
      description: 'Counterparty address if printed, else empty string.',
    },
    eway: {
      type: 'string',
      description: 'E-way bill number if printed, else empty string.',
    },
    placeOfSupply: {
      type: 'string',
      description: 'Indian state name for place of supply if printed, else empty string.',
    },
    paymentMode: {
      type: 'string',
      description: 'Payment mode if printed (Cash, UPI, Cheque, Bank transfer), else Cash.',
    },
    isIgst: {
      type: 'boolean',
      description: 'True if tax is charged as IGST instead of CGST/SGST.',
    },
    total: {
      type: 'number',
      description: 'Final printed grand total amount on the bill.',
    },
    amountPaid: {
      type: 'number',
      description: 'Amount paid or received printed on the bill (0 if not stated).',
    },
    isCashPaid: {
      type: 'boolean',
      description: 'True if the bill explicitly indicates fully paid / cash sale.',
    },
    note: {
      type: 'string',
      description: 'Any brief useful note printed on the bill (e.g. PO number, vehicle no).',
    },
    items: {
      type: 'array',
      description: 'Line items detected on the bill.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Item or service description.' },
          hsn: { type: 'string', description: 'HSN/SAC code if printed, else empty string.' },
          qty: { type: 'number', description: 'Quantity (> 0).' },
          unit: {
            type: 'string',
            description: 'Unit (e.g. Pcs, Kg, Box, Bag, Btl, Ltr, Dzn, Ctn, Unt).',
          },
          rate: { type: 'number', description: 'Unit price as printed on the bill.' },
          withTax: {
            type: 'boolean',
            description: 'True if the printed unit rate already includes GST/tax.',
          },
          taxRate: {
            type: 'number',
            description: 'Total GST/IGST percentage (e.g. 0, 5, 12, 18, 28, 40).',
          },
          discountPercent: {
            type: 'number',
            description: 'Line discount percentage if printed (0 if none).',
          },
          discountAmount: {
            type: 'number',
            description: 'Line discount currency amount if printed (0 if none).',
          },
        },
        required: ['name', 'qty', 'rate', 'taxRate', 'withTax'],
      },
    },
  },
  required: ['billType', 'confidence', 'partyName', 'total', 'items'],
};

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '')
    .trim()
    .slice(0, maxLen);
}

function cleanNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function sanitizeScannedBill(raw: Record<string, unknown>, modeHint: string) {
  const rawType = raw.billType === 'purchase' ? 'purchase' : 'sale';
  const billType =
    modeHint === 'sale' || modeHint === 'purchase' ? modeHint : rawType;

  const rawDate = cleanStr(raw.date, 10);
  const date = DATE_RE.test(rawDate) ? rawDate : '';

  const rawGstin = cleanStr(raw.partyGstin, 20).toUpperCase().replace(/\s+/g, '');
  const partyGstin = GSTIN_CLEAN_RE.test(rawGstin) ? rawGstin : '';

  const confidence =
    raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low'
      ? raw.confidence
      : 'medium';

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems
    .slice(0, 200)
    .map((entry) => {
      const i = (entry || {}) as Record<string, unknown>;
      const name = cleanStr(i.name, 160);
      const qty = cleanNum(i.qty, 1);
      const rate = cleanNum(i.rate, 0);
      if (!name || qty <= 0) return null;
      return {
        name,
        hsn: cleanStr(i.hsn, 16).replace(/[^\d]/g, ''),
        qty,
        unit: cleanStr(i.unit, 20) || 'Pcs',
        rate,
        withTax: Boolean(i.withTax),
        taxRate: Math.min(100, cleanNum(i.taxRate, 0)),
        discountPercent: Math.min(100, cleanNum(i.discountPercent, 0)),
        discountAmount: cleanNum(i.discountAmount, 0),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    billType,
    confidence,
    prefix: cleanStr(raw.prefix, 40),
    billNo: cleanStr(raw.billNo, 60),
    date,
    partyName: cleanStr(raw.partyName, 150),
    partyPhone: cleanStr(raw.partyPhone, 25),
    partyGstin,
    partyAddress: cleanStr(raw.partyAddress, 300),
    eway: cleanStr(raw.eway, 40),
    placeOfSupply: cleanStr(raw.placeOfSupply, 60),
    paymentMode: cleanStr(raw.paymentMode, 30) || 'Cash',
    isIgst: Boolean(raw.isIgst),
    total: cleanNum(raw.total, 0),
    amountPaid: cleanNum(raw.amountPaid, 0),
    isCashPaid: Boolean(raw.isCashPaid),
    note: cleanStr(raw.note, 300),
    items,
  };
}

const DEFAULT_ALLOWED_ORIGINS = ['https://inam-codec.github.io'];
const ALLOWED_ORIGINS = new Set(
  [
    ...DEFAULT_ALLOWED_ORIGINS,
    ...(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ],
);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.use('/api/scan-bill', (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(origin && ALLOWED_ORIGINS.has(origin) ? 204 : 403);
      return;
    }
    next();
  });

  app.post('/api/scan-bill', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const modeHint =
        body.modeHint === 'sale' || body.modeHint === 'purchase' ? body.modeHint : 'auto';
      const businessName = cleanStr(body.businessName, 120);
      const businessGstin = cleanStr(body.businessGstin, 20).toUpperCase().replace(/\s+/g, '');

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported file type. Please upload a JPG, PNG, WebP image, or PDF bill.',
        });
        return;
      }

      const cleanedBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!cleanedBase64 || cleanedBase64.length > MAX_BASE64_LENGTH) {
        res.status(400).json({
          error: 'Image or PDF is empty or too large. Please use a smaller file (under 7 MB).',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Bill scanner key is not configured. Check Settings > Secrets.',
        });
        return;
      }

      const contextLines: string[] = [];
      if (businessName) contextLines.push(`User business name: "${businessName}".`);
      if (businessGstin) contextLines.push(`User business GSTIN: "${businessGstin}".`);
      if (modeHint === 'sale' || modeHint === 'purchase') {
        contextLines.push(`User indicated this is a "${modeHint}" bill.`);
      } else if (businessName || businessGstin) {
        contextLines.push(
          'If the seller/issuer matches the user business, set billType="sale" and extract the buyer as partyName. If the buyer/recipient matches the user business, or the issuer is a different vendor/store, set billType="purchase" and extract the seller/issuer as partyName.',
        );
      } else {
        contextLines.push(
          'Detect whether this is most likely a purchase receipt/vendor bill ("purchase") or a sales invoice ("sale").',
        );
      }

      const systemInstruction = [
        'You are an accurate Indian GST billing and receipt OCR assistant.',
        'Extract every readable field from the attached bill, receipt, or invoice.',
        'Keep item names concise and accurate. Convert dates strictly to YYYY-MM-DD.',
        'For taxRate, combine CGST+SGST into the total GST percentage (e.g. 9% CGST + 9% SGST = 18).',
        'Set withTax=true if the printed unit rate already includes tax (MRP/tax-inclusive), otherwise false.',
        'Never invent items or numbers that are not visible on the bill. If the bill is blurry or not a bill at all, set confidence="low" and return empty items or 0 totals rather than guessing.',
        ...contextLines,
      ].join(' ');

      const inputBlock =
        mimeType === 'application/pdf'
          ? { type: 'document' as const, mime_type: 'application/pdf', data: cleanedBase64 }
          : { type: 'image' as const, mime_type: mimeType, data: cleanedBase64 };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: [
          inputBlock,
          {
            type: 'text',
            text: 'Scan this bill/invoice and return all detected fields in the required JSON structure.',
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: BILL_SCAN_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'The scanner returned an empty response. Please try again.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Could not read structured bill data. Try a clearer photo.' });
        return;
      }

      res.json({ bill: sanitizeScannedBill(parsed, modeHint) });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = (err as { message?: string })?.message || 'Could not scan bill right now.';
      console.error('[scan-bill] error:', status, msg);

      if (status === 403 || status === 400) {
        res.status(status).json({
          error: 'Bill scanner could not authenticate or read this file. Check Settings > Secrets or try a clearer photo.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Scanner quota reached for now. Please try again shortly.',
        });
        return;
      }
      res.status(500).json({ error: 'Could not scan bill right now. Please try again.' });
    }
  });

  const httpServer = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) return next();
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        if (!fs.existsSync(indexPath)) return next();
        const template = fs.readFileSync(indexPath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Xotific Billing server running on http://localhost:${PORT}`);
  });
}

void startServer();
