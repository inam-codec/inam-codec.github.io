import { Download, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
}

export function PWAInstallButton({ compact, fullWidth }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`flex items-center justify-center gap-1.5 rounded-full font-semibold bg-[var(--acc)] text-[var(--on)] shadow-sm active:scale-95 transition cursor-pointer ${
          fullWidth ? 'w-full py-3 px-4 text-sm' : compact ? 'py-2 px-3 text-xs shrink-0' : 'py-2.5 px-4 text-sm'
        }`}
      >
        <Download className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        {compact ? 'Install' : 'Install app'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center justify-center gap-1.5 rounded-full font-semibold border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] active:scale-95 transition cursor-pointer ${
            fullWidth ? 'w-full py-3 px-4 text-sm' : compact ? 'py-2 px-3 text-xs shrink-0' : 'py-2.5 px-4 text-sm'
          }`}
        >
          <Smartphone className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          {compact ? 'Install' : 'Install on iPhone / iPad'}
        </button>

        {showIOSGuide && (
          <div
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="glass-surface w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-[var(--line)]"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-bold mb-2">Install on iPhone / iPad</h3>
              <p className="text-sm text-[var(--mut)] leading-relaxed mb-4">
                1. Tap the <strong className="text-[var(--ink)]">Share</strong> button in Safari.
                <br />
                2. Scroll down and tap{' '}
                <strong className="text-[var(--ink)]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-full font-semibold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
