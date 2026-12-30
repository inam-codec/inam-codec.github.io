let sharedCtx: AudioContext | null = null;

/** Shared duration kept in exact sync with .anim-receipt-print in src/index.css */
export const PRINT_DURATION_MS = 1800;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

/**
 * Pure crystal-clear digital electric receipt printer sound (ZERO noise, ZERO low frequencies):
 * 1) Crisp digital wake chirp (C6 -> E6)
 * 2) Clean high-register electronic print sweep (soft sparkling pure sine pulses, >1000Hz)
 * 3) Refined Apple-Pay-style confirmation chime as the receipt finishes gliding out (1.56s - 1.88s)
 */
export function playThermalPrinterSound(): () => void {
  const ctx = getAudioContext();
  if (!ctx) return () => {};

  const activeNodes: AudioScheduledSourceNode[] = [];
  const master = ctx.createGain();
  master.gain.value = 0.65;
  master.connect(ctx.destination);

  const playTone = (
    freqStart: number,
    freqEnd: number,
    startTime: number,
    dur: number,
    peak: number,
    type: OscillatorType = 'sine',
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + Math.min(0.008, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(g);
    g.connect(master);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);
    activeNodes.push(osc);
  };

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore if autoplay policy blocks audio before user gesture
      });
    }

    const base = ctx.currentTime + 0.01;

    // 1. Crisp digital wake chirp (0.00s - 0.11s)
    playTone(1046.5, 1046.5, base, 0.055, 0.055); // C6
    playTone(1318.5, 1318.5, base + 0.045, 0.075, 0.065); // E6

    // 2. Smooth high-register electric digital data/print stream (0.14s - 1.50s)
    // Pure crystal sine shimmer gliding upward — unmistakably digital & electric, zero rumble
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(1180, base + 0.12);
    shimmer.frequency.exponentialRampToValueAtTime(1960, base + 1.52);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.0001, base + 0.12);
    shimmerGain.gain.linearRampToValueAtTime(0.018, base + 0.28);
    shimmerGain.gain.setValueAtTime(0.016, base + 1.32);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, base + 1.54);

    shimmer.connect(shimmerGain);
    shimmerGain.connect(master);
    shimmer.start(base + 0.12);
    shimmer.stop(base + 1.56);
    activeNodes.push(shimmer);

    // Subtle crystalline digital pulse notes evenly paced along the smooth glide
    const scaleNotes = [1318.5, 1568.0, 1760.0, 1975.5, 2093.0, 1975.5, 2093.0, 2349.3];
    for (let i = 0; i < scaleNotes.length; i++) {
      const t = base + 0.18 + i * 0.165;
      playTone(scaleNotes[i], scaleNotes[i], t, 0.085, 0.022);
    }

    // 3. Clean bright digital completion chime (1.55s - 1.90s)
    playTone(1046.5, 1046.5, base + 1.55, 0.18, 0.055); // C6
    playTone(1318.5, 1318.5, base + 1.61, 0.20, 0.062); // E6
    playTone(1568.0, 1568.0, base + 1.67, 0.24, 0.068); // G6
    playTone(2093.0, 2093.0, base + 1.72, 0.28, 0.048); // C7 sparkle
  } catch {
    // Ignore audio errors on restricted devices
  }

  return () => {
    try {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0.0001, t + 0.02);
      window.setTimeout(() => {
        for (const node of activeNodes) {
          try {
            node.stop();
          } catch {
            // Node already stopped
          }
        }
        try {
          master.disconnect();
        } catch {
          // Already disconnected
        }
      }, 30);
    } catch {
      // Ignore cleanup errors
    }
  };
}
