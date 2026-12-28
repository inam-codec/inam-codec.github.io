import { gstOk } from '../lib/format';

export function GstinBadge({ value }: { value: string }) {
  const v = value.trim().toUpperCase();
  if (!v) return null;
  const ok = gstOk(v);
  const text = ok
    ? '✓ Verified (number check passed)'
    : v.length < 15
      ? `${v.length} of 15 characters`
      : '✗ Declined (not a valid GSTIN)';
  const color = ok ? 'var(--acc)' : v.length < 15 ? 'var(--mut)' : 'var(--err)';
  return (
    <span role="status" className="block text-xs font-semibold mt-1" style={{ color }}>
      {text}
    </span>
  );
}
