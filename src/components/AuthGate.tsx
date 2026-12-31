import { Cloud, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { PWAInstallButton } from './PWAInstallButton';
import invoxLogoUrl from '../assets/invox-logo.webp';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  errorMsg: string;
}

const TILES = ['🧾', '📦', '💰', '🛒', '📊', '🖨️', '🤝', '📱', '✅'];

export function AuthGate({ onSignIn, errorMsg }: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);

  const handleClick = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-[var(--card)] text-center overflow-auto pb-8">
      <div
        className="flex-1 min-h-[280px] relative overflow-hidden"
        style={{ WebkitMask: 'linear-gradient(#000 72%, transparent)' }}
        aria-hidden="true"
      >
        <div className="absolute -inset-x-14 -inset-y-20 grid grid-cols-3 gap-3.5 -rotate-[24deg]">
          {TILES.map((emoji, i) => (
            <span
              key={i}
              className="anim-pop grid place-items-center text-5xl rounded-[28px]"
              style={{
                background: i % 2 === 0 ? 'var(--sky)' : 'var(--peach)',
                animationDelay: `${i * 45}ms`,
              }}
            >
              {emoji}
            </span>
          ))}
        </div>
      </div>

      <div className="max-w-[440px] w-full mx-auto px-6 pt-2">
        <img
          src={invoxLogoUrl}
          alt="Aura Invox"
          decoding="sync"
          className="w-16 h-16 rounded-[18px] mx-auto mb-3 shadow-[0_10px_28px_rgba(91,33,182,0.22)]"
        />
        <h1 className="text-4xl font-extrabold tracking-tight leading-none text-[#13022c] dark:text-white">
          Aura Invox
        </h1>
        <p className="text-[13px] font-light tracking-[0.08em] text-[var(--mut)] mt-1 mb-4">
          by Xotific
        </p>
        <p className="text-[var(--mut)] text-base mb-6">
          Sign in with your Google account so your invoices, parties, stock, and GST reports stay safely backed up across devices.
        </p>

        <div className="flex items-center justify-center gap-5 text-xs font-semibold text-[var(--mut)] mb-6">
          <span className="flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-[var(--acc)]" />
            Cloud synced
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[var(--acc)]" />
            Private to your account
          </span>
        </div>

        {errorMsg && (
          <p className="text-sm font-medium text-[var(--err)] mb-4 px-3 py-2 rounded-xl bg-[var(--bg)]">
            {errorMsg}
          </p>
        )}

        <button
          type="button"
          onClick={handleClick}
          disabled={signingIn}
          className="w-full py-4 px-6 rounded-full bg-[var(--ink)] text-[var(--bg)] font-bold text-base flex items-center justify-center gap-3 shadow-lg active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8.7 12 .7 7.4.7 3.4 3.3 1.5 7.2l3.7 2.8C6 7.1 8.8 5 12 5z"
            />
            <path
              fill="#4285F4"
              d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
            />
            <path
              fill="#FBBC05"
              d="M5.2 14c-.2-.6-.4-1.3-.4-2s.1-1.4.4-2L1.5 7.2C.5 9 0 11 0 12s.5 3 1.5 4.8l3.7-2.8z"
            />
            <path
              fill="#34A853"
              d="M12 23.3c3.2 0 6-1.1 7.9-2.9l-3.7-2.9c-1.1.7-2.5 1.2-4.2 1.2-3.2 0-6-2.1-6.9-5l-3.7 2.8c1.9 3.9 5.9 6.8 10.6 6.8z"
            />
          </svg>
          {signingIn ? 'Signing in…' : 'Continue with Google'}
        </button>

        <div className="mt-3">
          <PWAInstallButton fullWidth />
        </div>
      </div>
    </div>
  );
}
