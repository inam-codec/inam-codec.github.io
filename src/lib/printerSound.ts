let sharedCtx: AudioContext | null = null;

/** Shared duration kept in exact sync with .anim-receipt-print in src/index.css */
export const PRINT_DURATION_MS = 1400;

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
 * Receipt printer audio synced to 1.4s glide:
 * 1) Clean soft ascending "ti ti ti ti" sync tones matched to the receipt emergence curve (0.18s - 1.02s)
 * 2) Satisfying payment-terminal "approved / accepted" chime right as the LED turns green (1.29s)
 */
export function playThermalPrinterSound(): () => void {
  const ctx = getAudioContext();
  if (!ctx) return () => {};

  const activeNodes: AudioScheduledSourceNode[] = [];
  const master = ctx.createGain();
  master.gain.value = 1.0;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-4, ctx.currentTime);
  limiter.knee.setValueAtTime(8, ctx.currentTime);
  limiter.ratio.setValueAtTime(10, ctx.currentTime);
  limiter.attack.setValueAtTime(0.003, ctx.currentTime);
  limiter.release.setValueAtTime(0.09, ctx.currentTime);

  master.connect(limiter);
  limiter.connect(ctx.destination);

  const playTone = (
    freq: number,
    startTime: number,
    dur: number,
    peak: number,
    type: OscillatorType = 'sine',
    attack = 0.008,
    dest: AudioNode = master,
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(g);
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.015);
    activeNodes.push(osc);
  };

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore if autoplay policy blocks audio before user gesture
      });
    }

    const base = ctx.currentTime + 0.01;

    // Warm lowpass bus for silky sync tones (zero harsh piercing edge)
    const chimeFilter = ctx.createBiquadFilter();
    chimeFilter.type = 'lowpass';
    chimeFilter.frequency.setValueAtTime(1850, base);
    chimeFilter.Q.setValueAtTime(0.7, base);
    chimeFilter.connect(master);

    // 1. Clean soft ascending "ti ti ti ti" sync tones matched to cubic-bezier(0.26, 0.72, 0.34, 1) emergence
    const syncNotes = [
      { freq: 587.33, offset: 0.18, gain: 0.21 }, // D5 — header emerges
      { freq: 659.25, offset: 0.36, gain: 0.22 }, // E5 — Thank you! emerges
      { freq: 783.99, offset: 0.56, gain: 0.23 }, // G5 — amount & divider emerge
      { freq: 880.0, offset: 0.78, gain: 0.24 },  // A5 — party card emerges
      { freq: 1046.5, offset: 1.02, gain: 0.26 }, // C6 — QR code settles out
    ];
    for (let i = 0; i < syncNotes.length; i++) {
      const { freq, offset, gain } = syncNotes[i];
      const t = base + offset;
      playTone(freq, t, 0.13, gain, 'sine', 0.007, chimeFilter);
      playTone(freq * 2, t, 0.065, gain * 0.24, 'sine', 0.005, chimeFilter);
    }

    // 2. Payment-terminal "approved / accepted" two-note ascending chime right as LED turns green (92% = 1.29s)
    const okAt = base + 1.29;
    playTone(880.0, okAt, 0.24, 0.34, 'sine', 0.005);
    playTone(1760.0, okAt, 0.16, 0.11, 'sine', 0.004);
    playTone(1318.5, okAt + 0.105, 0.44, 0.38, 'sine', 0.005);
    playTone(1975.5, okAt + 0.105, 0.34, 0.14, 'sine', 0.004);
    playTone(2637.0, okAt + 0.115, 0.32, 0.10, 'sine', 0.004);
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
