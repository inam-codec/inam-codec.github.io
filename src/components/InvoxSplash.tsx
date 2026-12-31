import { useEffect, useState } from 'react';
import invoxLogoUrl from '../assets/invox-logo.webp';

interface InvoxSplashProps {
  onDone: () => void;
}

const LETTERS = Array.from('Aura Invox');

/**
 * Single 3.00s launch splash:
 * - Logo is bundled inline (zero network delay, paints at frame 0 in exact center)
 * - 0.00s - 0.42s: Logo pops crisp in exact center
 * - 0.42s - 1.05s: Logo glides smoothly to the left side
 * - 0.62s - 1.38s: Bold "Aura Invox" animates in beside/above via crisp letter reveals
 * - 1.08s - 1.56s: Thin "by Xotific" animates in below "Aura Invox"
 * - 1.56s - 2.70s: Crisp hold showing the full lockup
 * - 2.70s - 3.00s: Smooth fade out revealing the already-rendered app immediately underneath
 */
export function InvoxSplash({ onDone }: InvoxSplashProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setExiting(true), 2700);
    const doneTimer = window.setTimeout(() => onDone(), 3000);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone]);

  return (
    <div
      aria-hidden="true"
      className={`invox-splash-root fixed top-0 left-0 w-[100vw] h-[100dvh] z-[120] flex items-center justify-center bg-white ${
        exiting ? 'invox-splash-exit' : ''
      }`}
    >
      <div className="flex items-center gap-3 select-none">
        <img
          src={invoxLogoUrl}
          alt="Aura Invox"
          decoding="sync"
          fetchPriority="high"
          className="invox-splash-logo w-[66px] h-[66px] rounded-[18px] shrink-0 shadow-[0_12px_28px_rgba(91,33,182,0.18)]"
        />
        <div className="flex flex-col items-start justify-center w-[208px]">
          <div className="flex items-baseline leading-[0.98] overflow-hidden pr-1 whitespace-nowrap">
            {LETTERS.map((ch, idx) =>
              ch === ' ' ? (
                <span key={`sp-${idx}`} className="inline-block w-[14px] shrink-0" />
              ) : (
                <span
                  key={`${ch}-${idx}`}
                  className="invox-splash-letter inline-block text-[36px] font-extrabold tracking-[-0.02em] text-[#13022c]"
                  style={{ animationDelay: `${0.62 + idx * 0.048}s` }}
                >
                  {ch}
                </span>
              ),
            )}
          </div>
          <span className="invox-splash-sub text-[14px] font-light tracking-[0.14em] text-[#5e5c70] mt-1 pl-[2px] whitespace-nowrap">
            by Xotific
          </span>
        </div>
      </div>
    </div>
  );
}
