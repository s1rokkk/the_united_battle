// Zero-dependency Web Audio API sound engine for card flips, battles & walkouts
let audioCtx = null;
let muted = localStorage.getItem("ub_muted") === "1";

function getCtx() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isMuted() { return muted; }

export function toggleMute() {
  muted = !muted;
  localStorage.setItem("ub_muted", muted ? "1" : "0");
  return muted;
}

function tone(freq, duration, type = "sine", gainVal = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playFlip() {
  tone(320, 0.09, "triangle", 0.07, 0);
  tone(540, 0.11, "sine", 0.06, 0.045);
}

export function playGoldWalkout() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    tone(f, 0.55, "triangle", 0.09, i * 0.09);
  });
}

export function playWin() {
  tone(523.25, 0.14, "triangle", 0.08, 0);
  tone(659.25, 0.14, "triangle", 0.08, 0.1);
  tone(783.99, 0.28, "triangle", 0.09, 0.2);
}

export function playLose() {
  tone(310, 0.16, "sawtooth", 0.05, 0);
  tone(220, 0.24, "sawtooth", 0.05, 0.13);
}

export function playCoin() {
  tone(987.77, 0.09, "sine", 0.06, 0);
  tone(1318.51, 0.18, "sine", 0.07, 0.07);
}

if (typeof window !== "undefined") {
  const unlockSfxOnce = () => {
    if (!muted) getCtx();
    window.removeEventListener("pointerdown", unlockSfxOnce, true);
    window.removeEventListener("keydown", unlockSfxOnce, true);
  };
  window.addEventListener("pointerdown", unlockSfxOnce, true);
  window.addEventListener("keydown", unlockSfxOnce, true);
}

export function playUltraWalkout() {
  // Deep sub impact + dramatic rising obsidian harmonic fanfare
  tone(82.41, 0.75, "sawtooth", 0.08, 0.0);
  tone(110.0, 0.65, "triangle", 0.09, 0.08);
  tone(220.0, 0.45, "triangle", 0.07, 1.05);
  tone(329.63, 0.45, "sine", 0.08, 2.05);
  tone(440.0, 0.45, "triangle", 0.08, 3.10);
  tone(554.37, 0.50, "triangle", 0.08, 3.55);
  tone(659.25, 0.55, "triangle", 0.09, 4.00);
  tone(880.0, 0.90, "sine", 0.10, 4.45);
}
