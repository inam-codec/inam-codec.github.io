import type { User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  EMAIL_PATTERN,
  EMPTY_PROFILE,
  GSTIN_PATTERN,
  PHONE_PATTERN,
  PIN_PATTERN,
  type BusinessProfile,
} from '../types/billing';
import { compressImage } from '../lib/format';
import { GstinBadge } from './GstinBadge';

const FIELDS: Array<{
  key: keyof BusinessProfile;
  label: string;
  type?: 'text' | 'tel' | 'email' | 'area';
  maxLength?: number;
}> = [
  { key: 'name', label: 'Business name' },
  { key: 'gstin', label: 'GSTIN', maxLength: 15 },
  { key: 'phone', label: 'Phone number', type: 'tel', maxLength: 15 },
  { key: 'phone2', label: 'Phone number 2 (optional)', type: 'tel', maxLength: 15 },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'address', label: 'Business address', type: 'area' },
  { key: 'pin', label: 'Pincode', maxLength: 6 },
  { key: 'desc', label: 'Business description', type: 'area' },
];

interface ProfileViewProps {
  mode: 'view' | 'form';
  profile: BusinessProfile;
  user: User;
  isNewFirm?: boolean;
  onSave: (p: BusinessProfile) => Promise<void>;
  onEdit: () => void;
  onCancel: () => void;
  onBackHome: () => void;
  onSignOut: () => Promise<void>;
  onDownloadBackup: () => void;
  onRestoreFile: (file: File) => void;
  onToast: (msg: string) => void;
}

export function ProfileView({
  mode,
  profile,
  user,
  isNewFirm = false,
  onSave,
  onEdit,
  onCancel,
  onBackHome,
  onSignOut,
  onDownloadBackup,
  onRestoreFile,
  onToast,
}: ProfileViewProps) {
  const [draft, setDraft] = useState<BusinessProfile>(isNewFirm ? { ...EMPTY_PROFILE } : { ...profile });
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  const handleImage = async (file: File | undefined, key: 'logo' | 'sign') => {
    if (!file) return;
    try {
      const data = await compressImage(file, 500, 0.82, 70000);
      setDraft((d) => ({ ...d, [key]: data }));
    } catch (e) {
      setMsg({
        text: e instanceof Error ? e.message : 'That image could not be opened. Try a JPG or PNG.',
        bad: true,
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const d: BusinessProfile = {
      ...draft,
      name: draft.name.trim(),
      gstin: draft.gstin.trim().toUpperCase().replace(/\s/g, ''),
      phone: draft.phone.trim(),
      phone2: draft.phone2.trim(),
      email: draft.email.trim(),
      address: draft.address.trim(),
      pin: draft.pin.trim(),
      desc: draft.desc.trim(),
    };
    const bad = !d.name
      ? 'Enter the business name.'
      : d.gstin && !GSTIN_PATTERN.test(d.gstin)
        ? 'GSTIN should be 15 characters, like 22AAAAA0000A1Z5.'
        : [d.phone, d.phone2].some((p) => p && !PHONE_PATTERN.test(p))
          ? 'Enter a valid phone number.'
          : d.email && !EMAIL_PATTERN.test(d.email)
            ? 'Enter a valid email.'
            : d.pin && !PIN_PATTERN.test(d.pin)
              ? 'Pincode should be 6 digits.'
              : '';
    if (bad) {
      setMsg({ text: bad, bad: true });
      window.scrollTo(0, 0);
      return;
    }
    setSaving(true);
    setMsg({ text: 'Saving…' });
    try {
      await onSave(d);
      onToast(isNewFirm ? 'New firm created with fresh inventory.' : 'Saved to your Google account.');
    } catch {
      setMsg({ text: 'Not saved. Check your connection and try again.', bad: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="pb-10 anim-rise">
      <h1 className="text-3xl font-bold tracking-tight mb-2">
        {isNewFirm ? 'Add new firm' : 'Business profile'}
      </h1>
      {isNewFirm && (
        <p className="text-sm text-[var(--mut)] mb-3">
          Enter details for your new firm. It will start with a separate, fresh inventory, parties and bills under the same Google account.
        </p>
      )}

      {/* Google Account Card */}
      {!isNewFirm && (
        <div className="glass-card rounded-[22px] p-3.5 mb-3 flex items-center gap-3">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt=""
              className="w-10 h-10 rounded-full object-cover shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[var(--acc)] text-[var(--on)] grid place-items-center font-bold shrink-0">
              {(user.displayName || user.email || 'G').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold truncate">{user.displayName || 'Google Account'}</div>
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
      )}

      {msg && (
        <div
          role="status"
          className={`text-sm font-medium mb-3 ${msg.bad ? 'text-[var(--err)]' : 'text-[var(--mut)]'}`}
        >
          {msg.text}
        </div>
      )}

      {mode === 'view' ? (
        <>
          <div className="glass-card rounded-[22px] p-4 mb-3">
            {profile.logo && (
              <img
                src={profile.logo}
                alt="Business logo"
                className="max-h-28 mx-auto mb-4 rounded-2xl bg-white"
              />
            )}
            <dl className="space-y-3">
              {FIELDS.map((f) => (
                <div key={f.key}>
                  <dt className="text-xs font-semibold text-[var(--mut)]">{f.label}</dt>
                  <dd className="text-sm font-medium whitespace-pre-wrap break-words mt-0.5">
                    {profile[f.key] || 'Not added'}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="text-xs font-semibold text-[var(--mut)]">Signature</dt>
                {profile.sign ? (
                  <img
                    src={profile.sign}
                    alt="Signature"
                    className="max-h-24 mt-2 rounded-2xl bg-white"
                  />
                ) : (
                  <dd className="text-sm text-[var(--mut)] mt-0.5">Not added</dd>
                )}
              </div>
            </dl>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="flex-1 py-3 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
            >
              Back to home
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="flex-1 py-3 rounded-full font-semibold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
            >
              Edit profile
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <div className="glass-card rounded-[22px] p-4">
            <div className="text-xs font-semibold text-[var(--mut)] mb-2">
              Business logo / photo
            </div>
            {draft.logo && (
              <img
                src={draft.logo}
                alt="Business logo preview"
                className="max-h-28 mx-auto mb-3 rounded-2xl bg-white"
              />
            )}
            <div className="flex gap-2 flex-wrap">
              <label className="flex-1 text-center py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer">
                Gallery
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleImage(e.target.files?.[0], 'logo');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="flex-1 text-center py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer">
                Upload file
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleImage(e.target.files?.[0], 'logo');
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, logo: '' }))}
                className="flex-1 py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>

          <div className="glass-card rounded-[22px] p-4 space-y-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="block">
                <span className="block text-xs font-semibold text-[var(--mut)] mb-1">
                  {f.label}
                </span>
                {f.type === 'area' ? (
                  <textarea
                    rows={3}
                    value={draft[f.key]}
                    onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                    className="field-input"
                  />
                ) : (
                  <input
                    type={f.type || 'text'}
                    maxLength={f.maxLength}
                    value={draft[f.key]}
                    autoCapitalize={f.key === 'gstin' ? 'characters' : undefined}
                    onChange={(e) => {
                      const val =
                        f.key === 'gstin'
                          ? e.target.value.toUpperCase().replace(/\s/g, '')
                          : e.target.value;
                      setDraft((d) => ({ ...d, [f.key]: val }));
                    }}
                    className="field-input"
                  />
                )}
                {f.key === 'gstin' && <GstinBadge value={draft.gstin} />}
              </label>
            ))}
          </div>

          <div className="glass-card rounded-[22px] p-4">
            <div className="text-xs font-semibold text-[var(--mut)] mb-2">Signature</div>
            {draft.sign && (
              <img
                src={draft.sign}
                alt="Signature preview"
                className="max-h-28 mx-auto mb-3 rounded-2xl bg-white"
              />
            )}
            <div className="flex gap-2 flex-wrap">
              <label className="flex-1 text-center py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer">
                Gallery
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handleImage(e.target.files?.[0], 'sign');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="flex-1 text-center py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer">
                Upload file
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleImage(e.target.files?.[0], 'sign');
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, sign: '' }))}
                className="flex-1 py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>

          <div className="flex gap-2 sticky bottom-3">
            {(isNewFirm || profile.name) && (
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 py-3.5 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-3.5 rounded-full font-bold bg-[var(--ink)] text-[var(--bg)] shadow-lg cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving…' : isNewFirm ? 'Create firm' : 'Save'}
            </button>
          </div>
        </form>
      )}

      {/* Quick Backup/Restore on Profile Screen */}
      {!isNewFirm && (
        <div className="glass-card rounded-[22px] p-4 mt-4">
          <div className="text-xs font-semibold text-[var(--mut)] mb-2">
            Backup: save all your details, bills and stock as a file
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={onDownloadBackup}
              className="flex-1 py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer"
            >
              Download backup
            </button>
            <label className="flex-1 text-center py-2.5 px-3 rounded-full text-sm font-semibold border border-[var(--line)] bg-[var(--card)] cursor-pointer">
              Restore backup
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onRestoreFile(file);
                }}
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
