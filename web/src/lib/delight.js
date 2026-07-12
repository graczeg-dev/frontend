/**
 * Delight utilities. All generated in-browser: canvas-drawn confetti particles
 * (no images, no emoji glyphs), WebAudio-synthesized sounds (no audio files),
 * and vibration haptics where the device supports them.
 */

/* ---------------- confetti: drawn particles ---------------- */
export function burstConfetti() {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const colors = ["#C65D2E", "#E8A77C", "#5C7A4A", "#C08A2E", "#A8431C"];
  const parts = Array.from({ length: 90 }, () => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 220,
    y: canvas.height * 0.35,
    vx: (Math.random() - 0.5) * 9,
    vy: -Math.random() * 10 - 4,
    w: 5 + Math.random() * 5,
    h: 8 + Math.random() * 6,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    color: colors[(Math.random() * colors.length) | 0],
    life: 1,
  }));

  let frame = 0;
  const tick = () => {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = 0;
    for (const p of parts) {
      p.vy += 0.28; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      p.life -= 0.008;
      if (p.life <= 0 || p.y > canvas.height + 20) continue;
      alive++;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (alive > 0 && frame < 240) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}

/* ---------------- sounds: synthesized, no files ---------------- */
let audioCtx = null;
function ctx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function tone(freq, dur, gain, type = "sine", when = 0) {
  try {
    const c = ctx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, c.currentTime + when);
    g.gain.linearRampToValueAtTime(gain, c.currentTime + when + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + when + dur);
    o.connect(g).connect(c.destination);
    o.start(c.currentTime + when);
    o.stop(c.currentTime + when + dur + 0.05);
  } catch { /* audio blocked or unsupported: silently fine */ }
}
export const sounds = {
  tick(muted) { if (!muted) tone(880, 0.06, 0.03, "sine"); },
  chime(muted) {
    if (muted) return;
    tone(523.25, 0.35, 0.05); tone(659.25, 0.4, 0.045, "sine", 0.09); tone(783.99, 0.55, 0.04, "sine", 0.18);
  },
  soft(muted) { if (!muted) tone(440, 0.08, 0.02, "triangle"); },
};

/* ---------------- haptics: phones only, graceful no-op ---------------- */
export const haptics = {
  tap() { try { navigator.vibrate?.(10); } catch { /* unsupported */ } },
  success() { try { navigator.vibrate?.([15, 40, 25]); } catch { /* unsupported */ } },
};
