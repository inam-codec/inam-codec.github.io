import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import {
  EMAIL_PATTERN,
  GSTIN_PATTERN,
  type Customer,
  type Supplier,
} from '../types/billing';
import { safeId, todayIso } from '../lib/format';
import { GstinBadge } from './GstinBadge';

interface CustomerEditorProps {
  existing: Customer | null;
  presetName?: string;
  presetPhone?: string;
  allCustomers: Customer[];
  hideSaveNew?: boolean;
  onSave: (c: Customer, addMore: boolean) => Promise<void>;
  onDelete?: () => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function CustomerEditorView({
  existing,
  presetName = '',
  presetPhone = '',
  allCustomers,
  hideSaveNew,
  onSave,
  onDelete,
  onBack,
  onToast,
}: CustomerEditorProps) {
  const [name, setName] = useState(existing?.name || presetName);
  const [phone, setPhone] = useState(existing?.phone || presetPhone);
  const [gstin, setGstin] = useState(existing?.gstin || '');
  const [addr, setAddr] = useState(existing?.addr || '');
  const [ship, setShip] = useState(existing?.ship || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canPickContact =
    typeof navigator !== 'undefined' && 'contacts' in navigator && 'select' in (navigator.contacts as object);

  const pickContact = async () => {
    try {
      const contacts = (navigator as unknown as {
        contacts: { select: (props: string[]) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
      }).contacts;
      const [c] = await contacts.select(['name', 'tel']);
      if (c) {
        if (!existing && c.name?.[0]) setName(c.name[0]);
        if (c.tel?.[0]) setPhone(c.tel[0]);
      }
    } catch {
      onToast('Contacts could not be opened.');
    }
  };

  const handleSave = async (more: boolean) => {
    const trimmedName = name.trim();
    const cleanGstin = gstin.trim().toUpperCase().replace(/\s/g, '');
    const cleanEmail = email.trim();
    if (!trimmedName) {
      onToast('Enter the party name.');
      return;
    }
    if (cleanGstin && !GSTIN_PATTERN.test(cleanGstin)) {
      onToast('Check the GSTIN, or leave it blank.');
      return;
    }
    if (cleanEmail && !EMAIL_PATTERN.test(cleanEmail)) {
      onToast('Check the email, or leave it blank.');
      return;
    }
    if (
      allCustomers.some(
        (c) => c.id !== existing?.id && c.name.toLowerCase() === trimmedName.toLowerCase(),
      )
    ) {
      onToast('This party is already saved.');
      return;
    }
    setBusy(true);
    try {
      await onSave(
        {
          id: existing?.id || safeId('c'),
          name: trimmedName,
          phone: phone.trim(),
          gstin: cleanGstin,
          addr: addr.trim(),
          ship: ship.trim(),
          email: cleanEmail,
        },
        more,
      );
      if (more) {
        setName('');
        setPhone('');
        setGstin('');
        setAddr('');
        setShip('');
        setEmail('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pb-24 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">{existing ? 'Edit customer' : 'Add new party'}</h2>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3">
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Party name *</span>
          <input
            value={name}
            placeholder="e.g. Ram Prasad"
            onChange={(e) => setName(e.target.value)}
            className="field-input"
          />
        </label>
        {canPickContact && !existing && (
          <button
            type="button"
            onClick={() => void pickContact()}
            className="w-full py-2.5 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
          >
            Add from contacts
          </button>
        )}
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            Phone number (optional)
          </span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="field-input"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            GSTIN (optional)
          </span>
          <input
            maxLength={15}
            value={gstin}
            autoCapitalize="characters"
            onChange={(e) => setGstin(e.target.value.toUpperCase().replace(/\s/g, ''))}
            className="field-input"
          />
          <GstinBadge value={gstin} />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            Billing address
          </span>
          <textarea
            rows={2}
            value={addr}
            onChange={(e) => setAddr(e.target.value)}
            className="field-input"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            Shipping address (if different)
          </span>
          <textarea
            rows={2}
            value={ship}
            onChange={(e) => setShip(e.target.value)}
            className="field-input"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field-input"
          />
        </label>
      </div>

      {existing && onDelete && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirmDelete) {
              setConfirmDelete(true);
              return;
            }
            setBusy(true);
            try {
              await onDelete();
            } finally {
              setBusy(false);
            }
          }}
          className="w-full mt-3 py-3 rounded-full text-sm font-semibold border border-[var(--err)] text-[var(--err)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
        >
          {confirmDelete ? 'Tap again to delete customer' : 'Delete customer'}
        </button>
      )}

      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto flex gap-2">
          {!existing && !hideSaveNew && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave(true)}
              className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
            >
              Save &amp; new
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave(false)}
            className="flex-1 py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save party'}
          </button>
        </div>
      </div>
    </section>
  );
}

interface SupplierEditorProps {
  existing?: Supplier | null;
  presetName?: string;
  presetPhone?: string;
  allSuppliers: Supplier[];
  onSave: (s: Supplier) => Promise<void>;
  onDelete?: () => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function SupplierEditorView({
  existing = null,
  presetName = '',
  presetPhone = '',
  allSuppliers,
  onSave,
  onDelete,
  onBack,
  onToast,
}: SupplierEditorProps) {
  const [name, setName] = useState(existing?.name || presetName);
  const [gstin, setGstin] = useState(existing?.gstin || '');
  const [phone, setPhone] = useState(existing?.phone || presetPhone);
  const [ob, setOb] = useState(existing?.ob || '');
  const [asof, setAsof] = useState(existing?.asof || todayIso());
  const [dir, setDir] = useState<'pay' | 'recv'>(existing?.dir || 'pay');
  const [addr, setAddr] = useState(existing?.addr || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = async () => {
    const trimmed = name.trim();
    const cleanGstin = gstin.trim().toUpperCase().replace(/\s/g, '');
    if (!trimmed) {
      onToast('Enter the party name.');
      return;
    }
    if (cleanGstin && !GSTIN_PATTERN.test(cleanGstin)) {
      onToast('Check the GSTIN, or leave it blank.');
      return;
    }
    if (
      allSuppliers.some(
        (s) => s.id !== existing?.id && s.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      onToast('This party is already saved.');
      return;
    }
    setBusy(true);
    try {
      await onSave({
        id: existing?.id || safeId('v'),
        name: trimmed,
        gstin: cleanGstin,
        phone: phone.trim(),
        ob: ob.trim(),
        asof,
        dir,
        addr: addr.trim(),
        email: email.trim(),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pb-24 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">
          {existing ? 'Edit party (purchase)' : 'Add new party (purchase)'}
        </h2>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3">
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Party name *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className="field-input" />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            GSTIN (optional)
          </span>
          <input
            maxLength={15}
            value={gstin}
            autoCapitalize="characters"
            onChange={(e) => setGstin(e.target.value.toUpperCase().replace(/\s/g, ''))}
            className="field-input"
          />
          <GstinBadge value={gstin} />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            Contact number
          </span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="field-input"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
              Opening balance
            </span>
            <input
              inputMode="decimal"
              value={ob}
              onChange={(e) => setOb(e.target.value)}
              className="field-input"
            />
          </label>
          <label>
            <span className="block text-xs font-semibold text-[var(--mut)] mb-1">As of date</span>
            <input
              type="date"
              value={asof}
              onChange={(e) => setAsof(e.target.value)}
              className="field-input"
            />
          </label>
        </div>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Balance type</span>
          <select
            value={dir}
            onChange={(e) => setDir(e.target.value === 'recv' ? 'recv' : 'pay')}
            className="field-input"
          >
            <option value="pay">To pay</option>
            <option value="recv">To receive</option>
          </select>
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
            Billing address
          </span>
          <textarea
            rows={2}
            value={addr}
            onChange={(e) => setAddr(e.target.value)}
            className="field-input"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Email address</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field-input"
          />
        </label>
      </div>

      {existing && onDelete && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!confirmDelete) {
              setConfirmDelete(true);
              return;
            }
            setBusy(true);
            try {
              await onDelete();
            } finally {
              setBusy(false);
            }
          }}
          className="w-full mt-3 py-3 rounded-full text-sm font-semibold border border-[var(--err)] text-[var(--err)] bg-[var(--card)] cursor-pointer disabled:opacity-60"
        >
          {confirmDelete ? 'Tap again to delete party' : 'Delete party'}
        </button>
      )}

      <div className="fixed left-0 right-0 bottom-0 glass-surface rounded-t-[26px] p-3 z-20">
        <div className="max-w-[480px] mx-auto">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save party'}
          </button>
        </div>
      </div>
    </section>
  );
}
