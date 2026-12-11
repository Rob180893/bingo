let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function beepTone(freq: number, durationSec: number, startOffset = 0, type: OscillatorType = 'sine', gainVal = 0.2) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec);
}

export function feedbackSucesso(somAtivo: boolean): void {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(60);
  }
  if (somAtivo) {
    beepTone(1320, 0.08, 0, 'triangle', 0.24);
    beepTone(1760, 0.11, 0.075, 'triangle', 0.24);
  }
}

export function feedbackDuplicada(somAtivo: boolean): void {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate([45, 45, 45]);
  }
  if (somAtivo) {
    beepTone(520, 0.1, 0, 'sine', 0.2);
    beepTone(520, 0.12, 0.13, 'sine', 0.2);
  }
}

export function feedbackErro(somAtivo: boolean): void {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate([120, 60, 120]);
  }
  if (somAtivo) {
    beepTone(240, 0.18, 0, 'sawtooth', 0.16);
    beepTone(180, 0.22, 0.16, 'sawtooth', 0.16);
  }
}

export function feedbackBingo(somAtivo: boolean): void {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate([120, 60, 120, 60, 220]);
  }
  if (somAtivo) {
    beepTone(880, 0.12, 0, 'triangle', 0.28);
    beepTone(1174.66, 0.12, 0.12, 'triangle', 0.28);
    beepTone(1567.98, 0.26, 0.24, 'triangle', 0.3);
  }
}
