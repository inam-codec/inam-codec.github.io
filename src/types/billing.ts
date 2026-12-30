import type { Timestamp } from 'firebase/firestore';

export const DEFAULT_FIRM_ID = 'default';

export type ThemeChoice = '' | 'light' | 'dark';

export interface FirmSummary {
  id: string;
  name: string;
  phone: string;
  gstin: string;
  logo: string;
  createdAt?: Timestamp;
}

export interface BusinessProfile {
  name: string;
  gstin: string;
  phone: string;
  phone2: string;
  email: string;
  address: string;
  pin: string;
  desc: string;
  logo: string;
  sign: string;
}

export interface AppSettings {
  pre: string;
  terms: string;
  dark: ThemeChoice;
}

export interface BankDetails {
  bn: string;
  ac: string;
  ifsc: string;
  hold: string;
}

export interface PnlAmounts {
  os: string;
  cs: string;
  de: string;
  ie: string;
  oi: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  gstin: string;
  addr: string;
  ship: string;
  email: string;
}

export interface Supplier {
  id: string;
  name: string;
  gstin: string;
  phone: string;
  ob: string;
  asof: string;
  dir: 'pay' | 'recv';
  addr: string;
  email: string;
}

export interface ProductItem {
  id: string;
  name: string;
  hsn: string;
  u: string;
  r: string;
  wt: '0' | '1';
  tx: number;
  mu: string;
  iu: string;
  per: number;
  su: string;
  oq: string;
  cp: string;
  min: string;
  cat: string;
  off: boolean;
}

export interface LineItem {
  name: string;
  hsn: string;
  q: number;
  u: string;
  r: string;
  wt: '0' | '1';
  tx: number;
  base: number;
  sub: number;
  dp: number;
  da: number;
  ta: number;
  total: number;
  mu: string;
  iu: string;
  per: number;
}

export interface AttachedFile {
  name: string;
  data: string;
}

export interface BillRecord {
  id: string;
  pre: string;
  no: string;
  date: string;
  cust: string;
  cph: string;
  gstin?: string;
  eway: string;
  ship: string;
  items: LineItem[];
  tot: string;
  total: number;
  rc: boolean;
  rv: string;
  prev: string;
  due: number;
  pay: string;
  state: string;
  note: string;
  pic: string;
  file: AttachedFile | null;
  tt: string;
  terms: string;
  cash: boolean;
  createdAt?: Timestamp;
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Cheque' | 'Bank Transfer' | 'Other';

export type ChequeStatus = '' | 'pending' | 'cleared' | 'bounced';

export type BillPaymentStatus = 'paid' | 'partial' | 'unpaid';

export const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'UPI',
  'Cheque',
  'Bank Transfer',
  'Other',
];

export interface CustomerPayment {
  id: string;
  billId: string;
  billNo: string;
  customerId: string;
  customerName: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  recordedDate: string;
  referenceId: string;
  remarks: string;
  chequeNumber: string;
  chequeBank: string;
  chequeDate: string;
  chequeStatus: ChequeStatus;
  clearedDate?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InitialPaymentDraft {
  amount: number;
  method: PaymentMethod;
  date: string;
  referenceId: string;
  remarks: string;
  chequeNumber: string;
  chequeBank: string;
  chequeDate: string;
  chequeStatus: ChequeStatus;
}

export type ScreenId =
  | 'home'
  | 'profileView'
  | 'profileForm'
  | 'firms'
  | 'newFirmForm'
  | 'bill'
  | 'inv'
  | 'partyForm'
  | 'statement'
  | 'paymentHistory'
  | 'saleReport'
  | 'settings'
  | 'backup'
  | 'purchaseList'
  | 'supplierForm'
  | 'genReport'
  | 'gstReport'
  | 'stockSummary'
  | 'stockItem';

export interface BillingSnapshot {
  profile: BusinessProfile;
  settings: AppSettings;
  bank: BankDetails;
  payments: string[];
  customerPayments: CustomerPayment[];
  pnl: Record<string, PnlAmounts>;
  customers: Customer[];
  suppliers: Supplier[];
  items: ProductItem[];
  sales: BillRecord[];
  purchases: BillRecord[];
}

export interface BackupPayload {
  app: 'billing-backup';
  profile: BusinessProfile;
  customers: Customer[];
  items: ProductItem[];
  payments: string[];
  customerPayments?: CustomerPayment[];
  bank: BankDetails;
  settings: AppSettings;
  sales: BillRecord[];
  suppliers: Supplier[];
  purchases: BillRecord[];
  pnl: Record<string, PnlAmounts>;
}

export const EMPTY_PROFILE: BusinessProfile = {
  name: '',
  gstin: '',
  phone: '',
  phone2: '',
  email: '',
  address: '',
  pin: '',
  desc: '',
  logo: '',
  sign: '',
};

export const DEFAULT_SETTINGS: AppSettings = {
  pre: '',
  terms: 'Thank you for doing business with us.',
  dark: '',
};

export const EMPTY_BANK: BankDetails = {
  bn: '',
  ac: '',
  ifsc: '',
  hold: '',
};

export const EMPTY_PNL: PnlAmounts = {
  os: '',
  cs: '',
  de: '',
  ie: '',
  oi: '',
};

export const BASE_PAYMENT_TYPES = ['Cash', 'UPI', 'Cheque', 'Bank transfer'];

export const UNITS: Array<[string, string]> =
  'Bags:Bag,Bottles:Btl,Box:Box,Bundles:Bdl,Cans:Can,Cartons:Ctn,Cubic meter:Cbm,Day:Day,Dozens:Dzn,Kilogram:Kg,Litre:Ltr,Pieces:Pcs,Strip:Strp,Tin:Tin,Unit:Unt'
    .split(',')
    .map((x) => {
      const [n, k] = x.split(':');
      return [k, `${n} (${k})`];
    });

export const TAX: Array<[string, number]> = (() => {
  const list: Array<[string, number]> = [
    ['None', 0],
    ['Exempted', 0],
  ];
  for (const r of [0, 0.25, 3, 5, 12, 18, 28, 40]) {
    list.push([`GST@${r}%`, r], [`IGST@${r}%`, r]);
  }
  return list;
})();

export const SUPPLY_STATES: string[] = [
  'Select state',
  ...'Andaman and Nicobar Islands,Andhra Pradesh,Arunachal Pradesh,Assam,Bihar,Chandigarh,Chhattisgarh,Dadra and Nagar Haveli and Daman and Diu,Delhi,Goa,Gujarat,Haryana,Himachal Pradesh,Jammu and Kashmir,Jharkhand,Karnataka,Kerala,Ladakh,Lakshadweep,Madhya Pradesh,Maharashtra,Manipur,Meghalaya,Mizoram,Nagaland,Odisha,Puducherry,Punjab,Rajasthan,Sikkim,Tamil Nadu,Telangana,Tripura,Uttar Pradesh,Uttarakhand,West Bengal'.split(
    ',',
  ),
];

export const GST_STATES: string[] =
  ',Jammu & Kashmir,Himachal Pradesh,Punjab,Chandigarh,Uttarakhand,Haryana,Delhi,Rajasthan,Uttar Pradesh,Bihar,Sikkim,Arunachal Pradesh,Nagaland,Manipur,Mizoram,Tripura,Meghalaya,Assam,West Bengal,Jharkhand,Odisha,Chhattisgarh,Madhya Pradesh,Gujarat,Daman & Diu,Dadra & Nagar Haveli and Daman & Diu,Maharashtra,Andhra Pradesh,Karnataka,Goa,Lakshadweep,Kerala,Tamil Nadu,Puducherry,Andaman & Nicobar,Telangana,Andhra Pradesh,Ladakh'.split(
    ',',
  );

export const INVOICE_THEME_COLORS = [
  '#0b6e5f',
  '#5b4bb7',
  '#1565a8',
  '#555555',
  '#8a6d1d',
  '#a8324a',
];

export const GST_REPORT_NAMES = [
  'GSTR-1',
  'GSTR-2',
  'GSTR-3B',
  'GST transaction report',
  'GSTR-9',
  'Sale summary by HSN',
  'SAC report',
] as const;

export type GstReportName = (typeof GST_REPORT_NAMES)[number];

export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]{3}$/;
export const PIN_PATTERN = /^\d{6}$/;
export const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;
export const PHONE_PATTERN = /^\+?[\d ]{10,15}$/;
