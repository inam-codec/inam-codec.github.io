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
  master.gain.value = 0.98;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-3, ctx.currentTime);
  limiter.knee.setValueAtTime(6, ctx.currentTime);
  limiter.ratio.setValueAtTime(12, ctx.currentTime);
  limiter.attack.setValueAtTime(0.002, ctx.currentTime);
  limiter.release.setValueAtTime(0.08, ctx.currentTime);

  master.connect(limiter);
  limiter.connect(ctx.destination);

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

    // 1. Loud crisp digital wake chirp (0.00s - 0.11s)
    playTone(1046.5, 1046.5, base, 0.06, 0.26); // C6
    playTone(1318.5, 1318.5, base + 0.045, 0.085, 0.30); // E6
    playTone(2637.0, 2637.0, base + 0.045, 0.06, 0.10); // crisp octave sparkle

    // 2. Smooth loud high-register electric digital data/print stream (0.12s - 1.54s)
    // Pure crystal sine shimmer gliding upward — unmistakably digital & electric, zero rumble
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(1180, base + 0.12);
    shimmer.frequency.exponentialRampToValueAtTime(1960, base + 1.52);

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.0001, base + 0.12);
    shimmerGain.gain.linearRampToValueAtTime(0.11, base + 0.26);
    shimmerGain.gain.setValueAtTime(0.095, base + 1.32);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, base + 1.54);

    shimmer.connect(shimmerGain);
    shimmerGain.connect(master);
    shimmer.start(base + 0.12);
    shimmer.stop(base + 1.56);
    activeNodes.push(shimmer);

    // Subtle upper harmonic shimmer for clear presence on phone speakers
    const shimmerOver = ctx.createOscillator();
    shimmerOver.type = 'sine';
    shimmerOver.frequency.setValueAtTime(2360, base + 0.12);
    shimmerOver.frequency.exponentialRampToValueAtTime(3920, base + 1.52);

    const shimmerOverGain = ctx.createGain();
    shimmerOverGain.gain.setValueAtTime(0.0001, base + 0.12);
    shimmerOverGain.gain.linearRampToValueAtTime(0.04, base + 0.26);
    shimmerOverGain.gain.setValueAtTime(0.032, base + 1.32);
    shimmerOverGain.gain.exponentialRampToValueAtTime(0.0001, base + 1.54);

    shimmerOver.connect(shimmerOverGain);
    shimmerOverGain.connect(master);
    shimmerOver.start(base + 0.12);
    shimmerOver.stop(base + 1.56);
    activeNodes.push(shimmerOver);

    // Bright crystalline digital pulse notes evenly paced along the smooth glide
    const scaleNotes = [1318.5, 1568.0, 1760.0, 1975.5, 2093.0, 1975.5, 2093.0, 2349.3];
    for (let i = 0; i < scaleNotes.length; i++) {
      const t = base + 0.18 + i * 0.165;
      playTone(scaleNotes[i], scaleNotes[i], t, 0.095, 0.14);
    }

    // 3. Loud bright digital completion chime (1.55s - 1.98s)
    playTone(1046.5, 1046.5, base + 1.55, 0.22, 0.24); // C6
    playTone(1318.5, 1318.5, base + 1.61, 0.24, 0.28); // E6
    playTone(1568.0, 1568.0, base + 1.67, 0.28, 0.30); // G6
    playTone(2093.0, 2093.0, base + 1.72, 0.32, 0.24); // C7 sparkle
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
