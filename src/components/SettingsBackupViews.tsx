import type { User } from 'firebase/auth';
import { ArrowLeft, LogOut, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  TAX,
  type AppSettings,
  type BackupPayload,
  type BillingSnapshot,
  type ThemeChoice,
} from '../types/billing';
import { downloadBlob, todayIso } from '../lib/format';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  settings: AppSettings;
  user: User;
  syncing?: boolean;
  onSync?: () => void;
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onOpenProfile: () => void;
  onOpenFirms: () => void;
  onSignOut: () => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function SettingsView({
  settings,
  user,
  syncing,
  onSync,
  onSaveSettings,
  onOpenProfile,
  onOpenFirms,
  onSignOut,
  onBack,
  onToast,
}: SettingsViewProps) {
  const [pre, setPre] = useState(settings.pre || '');
  const [terms, setTerms] = useState(settings.terms ?? 'Thank you for doing business with us.');
  const [saving, setSaving] = useState(false);

  const currentTheme: 'light' | 'dark' =
    settings.dark || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  const handleTheme = async (choice: ThemeChoice) => {
    await onSaveSettings({ ...settings, dark: choice });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({ ...settings, pre: pre.trim(), terms: terms.trim() });
      onToast('Settings saved');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="pb-12 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">Settings</h2>
      </div>

      {/* Google Account */}
      <div className="glass-card rounded-[22px] p-4 mb-3 flex items-center gap-3">
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            className="w-11 h-11 rounded-full object-cover shrink-0"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="w-11 h-11 rounded-full bg-[var(--acc)] text-[var(--on)] grid place-items-center font-bold shrink-0">
            {(user.displayName || user.email || 'G').charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="font-bold text-sm truncate">{user.displayName || 'Google Account'}</div>
          <div className="text-xs text-[var(--mut)] truncate">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3">
        <PWAInstallButton fullWidth />

        {onSync && (
          <button
            type="button"
            disabled={syncing}
            onClick={onSync}
            className="w-full py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync with Google account'}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenFirms}
          className="w-full py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          Multiple firms
        </button>

        <button
          type="button"
          onClick={onOpenProfile}
          className="w-full py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
        >
          Business profile
        </button>

        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Invoice prefix</span>
          <input
            value={pre}
            placeholder="GST/2026-27/"
            onChange={(e) => setPre(e.target.value)}
            className="field-input"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1">Default terms</span>
          <textarea
            rows={3}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            className="field-input"
          />
        </label>

        <div>
          <span className="block text-xs font-semibold text-[var(--mut)] mb-1.5">Appearance</span>
          <div className="flex gap-2">
            {(['light', 'dark'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={currentTheme === t}
                onClick={() => void handleTheme(t)}
                className={`flex-1 py-2.5 rounded-full text-sm font-semibold border cursor-pointer capitalize ${
                  currentTheme === t
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'bg-[var(--card)] text-[var(--ink)] border-[var(--line)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </section>
  );
}

interface BackupViewProps {
  snapshot: BillingSnapshot;
  onRestore: (payload: BackupPayload, onProgress: (msg: string) => void) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function validateBackupJson(rawText: string): BackupPayload | null {
  try {
    const j = JSON.parse(rawText) as Record<string, unknown>;
    const str = (v: unknown) => typeof v === 'string';
    const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const names = (a: unknown) =>
      Array.isArray(a) && a.every((x) => x && typeof x === 'object' && str((x as { name?: unknown }).name));
    const goodBill = (s: unknown) => {
      if (!s || typeof s !== 'object') return false;
      const b = s as Record<string, unknown>;
      return (
        str(b.id) &&
        str(b.pre) &&
        str(b.date) &&
        str(b.cust) &&
        num(b.total) &&
        num(b.due) &&
        Array.isArray(b.items) &&
        b.items.every((it) => {
          if (!it || typeof it !== 'object') return false;
          const li = it as Record<string, unknown>;
          return Boolean(TAX[Number(li.tx)]) && ['q', 'base', 'sub', 'da', 'ta', 'total'].every((k) => num(li[k]));
        })
      );
    };
    const profile = j.profile as Record<string, unknown> | undefined;
    if (
      j.app !== 'billing-backup' ||
      !profile ||
      !str(profile.name) ||
      !names(j.customers) ||
      !names(j.items) ||
      !Array.isArray(j.payments) ||
      !j.payments.every(str) ||
      !Array.isArray(j.sales) ||
      !j.sales.every(goodBill) ||
      !Array.isArray(j.purchases ?? []) ||
      !(j.purchases as unknown[] ?? []).every(goodBill) ||
      !names(j.suppliers ?? [])
    ) {
      return null;
    }
    const cleanProfile = {
      name: String(profile.name || ''),
      gstin: String(profile.gstin || ''),
      phone: String(profile.phone || ''),
      phone2: String(profile.phone2 || ''),
      email: String(profile.email || ''),
      address: String(profile.address || ''),
      pin: String(profile.pin || ''),
      desc: String(profile.desc || ''),
      logo: String(profile.logo || '').startsWith('data:image/') ? String(profile.logo) : '',
      sign: String(profile.sign || '').startsWith('data:image/') ? String(profile.sign) : '',
    };
    const cleanBills = (list: unknown[]) =>
      list.map((raw) => {
        const b = raw as Record<string, unknown>;
        return {
          ...b,
          pic: String(b.pic || '').startsWith('data:image/') ? String(b.pic) : '',
        };
      });
    return {
      app: 'billing-backup',
      profile: cleanProfile,
      customers: j.customers as BackupPayload['customers'],
      items: j.items as BackupPayload['items'],
      payments: j.payments as string[],
      bank: (j.bank as BackupPayload['bank']) || { bn: '', ac: '', ifsc: '', hold: '' },
      settings: (j.settings as BackupPayload['settings']) || {
        pre: '',
        terms: 'Thank you for doing business with us.',
        dark: '',
      },
      sales: cleanBills(j.sales as unknown[]) as BackupPayload['sales'],
      suppliers: (j.suppliers || []) as BackupPayload['suppliers'],
      purchases: cleanBills((j.purchases || []) as unknown[]) as BackupPayload['purchases'],
      pnl: (j.pnl || {}) as BackupPayload['pnl'],
      customerPayments: Array.isArray(j.customerPayments)
        ? (j.customerPayments.filter(
            (p) =>
              p &&
              typeof p === 'object' &&
              str((p as Record<string, unknown>).id) &&
              str((p as Record<string, unknown>).billId) &&
              num((p as Record<string, unknown>).amount),
          ) as BackupPayload['customerPayments'])
        : [],
    };
  } catch {
    return null;
  }
}

export function BackupView({ snapshot, onRestore, onBack, onToast }: BackupViewProps) {
  const [pending, setPending] = useState<BackupPayload | null>(null);
  const [info, setInfo] = useState('');
  const [restoring, setRestoring] = useState(false);

  const handleSaveBackup = () => {
    const payload: BackupPayload = {
      app: 'billing-backup',
      profile: snapshot.profile,
      customers: snapshot.customers,
      items: snapshot.items,
      payments: snapshot.payments,
      bank: snapshot.bank,
      settings: snapshot.settings,
      sales: snapshot.sales,
      suppliers: snapshot.suppliers,
      purchases: snapshot.purchases,
      pnl: snapshot.pnl,
      customerPayments: snapshot.customerPayments,
    };
    downloadBlob(`billing-backup-${todayIso()}.json`, JSON.stringify(payload));
    onToast('Backup saved. Keep the file somewhere safe.');
  };

  const handlePickFile = async (file: File | undefined) => {
    setPending(null);
    if (!file) return;
    const parsed = validateBackupJson(await file.text());
    if (!parsed) {
      setInfo('This is not a full backup file from this app.');
      return;
    }
    setPending(parsed);
    setInfo(
      `${parsed.profile.name}: ${parsed.sales.length} bills, ${parsed.customers.length} parties, ${parsed.items.length} items.`,
    );
  };

  const handleRestore = async () => {
    if (!pending) return;
    setRestoring(true);
    try {
      await onRestore(pending, setInfo);
      setInfo('Restore complete. All data is now synced to your Google account.');
      setPending(null);
      onToast('All your data is restored');
    } catch {
      setInfo('Restore stopped partway. Check your connection and tap Restore again.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <section className="pb-12 anim-rise">
      <div className="flex items-center gap-3 mb-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full grid place-items-center border border-[var(--line)] bg-[var(--card)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold">Backup and restore</h2>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3 mb-3">
        <p className="text-sm text-[var(--mut)]">
          Save a file with your profile, parties, items, bills, bank details and settings.
        </p>
        <button
          type="button"
          onClick={handleSaveBackup}
          className="w-full py-3 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
        >
          Save my data
        </button>
      </div>

      <div className="glass-card rounded-[22px] p-4 space-y-3">
        <p className="text-sm text-[var(--mut)]">
          Restore from a backup file. Bills and details in the file merge into your Google account.
        </p>
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Backup file"
          onChange={(e) => {
            void handlePickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="field-input text-xs"
        />
        {pending && (
          <button
            type="button"
            disabled={restoring}
            onClick={() => void handleRestore()}
            className="w-full py-3 rounded-full font-bold bg-[var(--acc)] text-[var(--on)] cursor-pointer disabled:opacity-60"
          >
            {restoring ? 'Restoring…' : 'Restore my data'}
          </button>
        )}
        {info && <p className="text-sm font-medium text-[var(--mut)]">{info}</p>}
      </div>
    </section>
  );
}
