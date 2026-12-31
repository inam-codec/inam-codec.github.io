import { useEffect, useState } from 'react';
import invoxLogoUrl from '../assets/invox-logo.webp';

interface InvoxSplashProps {
  onDone: () => void;
}

const LETTERS = ['I', 'n', 'v', 'o', 'x'];

/**
 * Single 1.50s launch splash:
 * - Logo is bundled inline (zero network delay, paints at frame 0 in exact center)
 * - 0.00s - 0.30s: Logo pops crisp in center
 * - 0.30s - 0.64s: Logo glides smoothly to the left side
 * - 0.38s - 0.88s: Bold "Invox" animates in beside/above via crisp letter reveals
 * - 0.62s - 0.96s: Thin "by Xotific" animates in below "Invox"
 * - 1.24s - 1.50s: Crisp fade out revealing the already-rendered app immediately underneath
 */
export function InvoxSplash({ onDone }: InvoxSplashProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setExiting(true), 1240);
    const doneTimer = window.setTimeout(() => onDone(), 1500);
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
      <div className="flex items-center gap-3.5 select-none">
        <img
          src={invoxLogoUrl}
          alt="Invox"
          decoding="sync"
          fetchPriority="high"
          className="invox-splash-logo w-[76px] h-[76px] rounded-[20px] shrink-0 shadow-[0_12px_28px_rgba(91,33,182,0.18)]"
        />
        <div className="flex flex-col items-start justify-center w-[126px]">
          <div className="flex items-baseline leading-[0.94] overflow-hidden pr-1">
            {LETTERS.map((ch, idx) => (
              <span
                key={ch + idx}
                className="invox-splash-letter inline-block text-[44px] font-extrabold tracking-[-0.03em] text-[#13022c]"
                style={{ animationDelay: `${0.38 + idx * 0.05}s` }}
              >
                {ch}
              </span>
            ))}
          </div>
          <span className="invox-splash-sub text-[15px] font-light tracking-[0.14em] text-[#5e5c70] mt-1 pl-[2px] whitespace-nowrap">
            by Xotific
          </span>
        </div>
      </div>
    </div>
  );
}
