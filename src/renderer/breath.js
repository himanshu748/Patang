// Pure signal logic for Patang. No DOM, no SDK: easy to unit test.

const toSec = (us) => Number(us) / 1e6;

/**
 * Turns SmartSpectra's chest breathing trace into a smooth 0..1 "lift" value.
 * Points arrive in batches with absolute timestamps, so we keep a short history
 * and read it back a little behind real time, which hides the batch jitter.
 */
export class BreathEngine {
  constructor({ windowSec = 24, latencySec = 1.5, smoothing = 0.18 } = {}) {
    this.windowSec = windowSec;
    this.latencySec = latencySec;
    this.smoothing = smoothing;
    this.points = []; // { t, v } sorted by t
    this.invert = false;
    this._ema = null;
  }

  /** Add trace points: [{ value, timestamp(us) }] or [{ t(sec), v }]. */
  push(points) {
    for (const p of points || []) {
      const t = p.t !== undefined ? p.t : toSec(p.timestamp);
      const v = p.v !== undefined ? p.v : p.value;
      if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
      const last = this.points[this.points.length - 1];
      if (last && t <= last.t) {
        if (t === last.t) last.v = v; // same sample re-sent in a later packet
        continue;
      }
      this.points.push({ t, v });
    }
    const cutoff = this.latestTime() - this.windowSec;
    while (this.points.length > 2 && this.points[0].t < cutoff) this.points.shift();
  }

  latestTime() {
    return this.points.length ? this.points[this.points.length - 1].t : 0;
  }

  /** Raw interpolated value at time t (seconds), or null with no data near t. */
  rawAt(t) {
    const pts = this.points;
    if (pts.length < 2 || t < pts[0].t || t > pts[pts.length - 1].t) return null;
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].t <= t) lo = mid; else hi = mid;
    }
    const a = pts[lo], b = pts[hi];
    const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    return a.v + (b.v - a.v) * f;
  }

  /** Robust range over the history window (5th to 95th percentile). */
  range() {
    if (this.points.length < 8) return null;
    const vals = this.points.map((p) => p.v).sort((x, y) => x - y);
    const lo = vals[Math.floor(vals.length * 0.05)];
    const hi = vals[Math.ceil(vals.length * 0.95) - 1];
    return hi - lo > 1e-9 ? { lo, hi } : null;
  }

  /** Normalized lift (0..1) at the playback time, smoothed. Null until there is signal. */
  liftAt(playbackT) {
    const raw = this.rawAt(playbackT);
    const r = this.range();
    if (raw === null || !r) return this._ema; // hold last value through short gaps
    let n = (raw - r.lo) / (r.hi - r.lo);
    n = Math.min(1, Math.max(0, n));
    if (this.invert) n = 1 - n;
    this._ema = this._ema === null ? n : this._ema + (n - this._ema) * this.smoothing;
    return this._ema;
  }

  /** Playback clock: where the game reads the trace. */
  playbackTime() {
    return this.latestTime() - this.latencySec;
  }
}

/**
 * The guide rhythm: inhale rises, exhale falls, as a smooth 0..1 curve.
 * Default is 4 s in and 6 s out, which is 6 breaths a minute.
 */
export function guideHeight(t, { inhale = 4, exhale = 6 } = {}) {
  const period = inhale + exhale;
  const p = ((t % period) + period) % period;
  const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);
  const y = p < inhale ? ease(p / inhale) : 1 - ease((p - inhale) / exhale);
  return 0.12 + 0.76 * y;
}

/** How close the kite is to the guide: 1 on it, 0 when far off. */
export function closeness(kite, guide, band = 0.14) {
  if (kite === null || kite === undefined) return 0;
  const d = Math.abs(kite - guide);
  if (d <= band) return 1;
  return Math.max(0, 1 - (d - band) / band);
}

/** Pearson correlation; used once during calibration to learn the trace direction. */
export function correlation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx, b = ys[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}

/** Keeps the latest stable reading of a rate (breaths or beats per minute). */
export class RateTracker {
  constructor() {
    this.first = null;
    this.latest = null;
    this.history = [];
  }
  push(measurements) {
    for (const m of measurements || []) {
      if (!m || !Number.isFinite(m.value) || m.value <= 0) continue;
      const reading = { value: m.value, stable: !!m.stable, t: toSec(m.timestamp || 0) };
      this.latest = reading;
      if (reading.stable) {
        if (!this.first) this.first = reading;
        this.history.push(reading);
      }
    }
  }
  /** Change since the first stable reading, or null. */
  delta() {
    const lastStable = this.history[this.history.length - 1];
    return this.first && lastStable ? lastStable.value - this.first.value : null;
  }
}

/** Score keeper for one session. */
export class Score {
  constructor() {
    this.points = 0;
    this.frames = 0;
    this.inRhythmFrames = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.bonuses = 0;
  }
  frame(c, dt) {
    this.frames++;
    this.points += c * dt * 10;
    if (c >= 0.99) {
      this.inRhythmFrames++;
      this.streak += dt;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
    } else {
      this.streak = 0;
    }
  }
  bonus(n = 50) {
    this.points += n;
    this.bonuses++;
  }
  inRhythmPct() {
    return this.frames ? Math.round((100 * this.inRhythmFrames) / this.frames) : 0;
  }
}
