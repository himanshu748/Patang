import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BreathEngine, guideHeight, closeness, correlation, RateTracker, Score } from '../src/renderer/breath.js';
import { readMetrics } from '../src/renderer/signals.js';

const wave = (t, bpm = 6) => Math.sin((2 * Math.PI * bpm * t) / 60);

test('engine normalizes a breathing wave into 0..1 and follows it', () => {
  const e = new BreathEngine({ smoothing: 1 });
  const pts = [];
  for (let i = 0; i < 30 * 20; i++) pts.push({ t: 1000 + i / 30, v: 5 + 2 * wave(i / 30) });
  e.push(pts);
  const peakT = 1000 + 2.5 + 10; // sin peaks a quarter period in (2.5 s at 6 bpm)
  const troughT = 1000 + 7.5 + 10;
  assert.ok(e.liftAt(peakT) > 0.9, 'peak near top');
  assert.ok(e.liftAt(troughT) < 0.1, 'trough near bottom');
  e.invert = true;
  assert.ok(e.liftAt(peakT) < 0.1, 'invert flips it');
});

test('engine accepts SDK-style microsecond points, ignores duplicates and out-of-order', () => {
  const e = new BreathEngine();
  e.push([{ value: 1, timestamp: 2e6 }, { value: 2, timestamp: 3e6 }]);
  e.push([{ value: 9, timestamp: 3e6 }, { value: 4, timestamp: 1e6 }, { value: 3, timestamp: 4e6 }]);
  assert.deepEqual(e.points.map((p) => p.t), [2, 3, 4]);
  assert.equal(e.rawAt(3), 9);
  assert.equal(e.rawAt(3.5), 6);
  assert.equal(e.rawAt(10), null);
});

test('engine holds the last lift through a gap instead of dropping the kite', () => {
  const e = new BreathEngine({ smoothing: 1 });
  const pts = [];
  for (let i = 0; i < 300; i++) pts.push({ t: i / 30, v: wave(i / 30, 12) });
  e.push(pts);
  const v = e.liftAt(5);
  assert.notEqual(v, null);
  assert.equal(e.liftAt(50), v);
});

test('guide is 4 s in, 6 s out and stays inside the band', () => {
  assert.ok(Math.abs(guideHeight(0) - 0.12) < 1e-9);
  assert.ok(Math.abs(guideHeight(4) - 0.88) < 1e-9);
  assert.ok(Math.abs(guideHeight(10) - 0.12) < 1e-9);
  assert.ok(guideHeight(2) > guideHeight(1) && guideHeight(6) < guideHeight(5));
  for (let t = -20; t < 40; t += 0.37) {
    const g = guideHeight(t);
    assert.ok(g >= 0.12 - 1e-9 && g <= 0.88 + 1e-9);
  }
});

test('closeness and correlation behave', () => {
  assert.equal(closeness(0.5, 0.55), 1);
  assert.equal(closeness(0.5, 0.9), 0);
  assert.equal(closeness(null, 0.5), 0);
  const xs = [1, 2, 3, 4, 5];
  assert.ok(correlation(xs, xs) > 0.99);
  assert.ok(correlation(xs, xs.map((x) => -x)) < -0.99);
});

test('rate tracker keeps first and last stable readings', () => {
  const r = new RateTracker();
  r.push([{ value: 14, stable: false, timestamp: 1e6 }, { value: 13, stable: true, timestamp: 2e6 }]);
  r.push([{ value: 8, stable: true, timestamp: 9e6 }, { value: 0, stable: true, timestamp: 10e6 }]);
  assert.equal(r.first.value, 13);
  assert.equal(r.latest.value, 8);
  assert.equal(r.delta(), -5);
});

test('score counts time in rhythm and bonuses', () => {
  const s = new Score();
  for (let i = 0; i < 10; i++) s.frame(1, 0.1);
  for (let i = 0; i < 10; i++) s.frame(0.2, 0.1);
  s.bonus(50);
  assert.equal(s.inRhythmPct(), 50);
  assert.ok(Math.abs(s.bestStreak - 1) < 1e-9);
  assert.ok(s.points > 60);
});

test('readMetrics pulls trace, rates and the happy score from a decoded packet', () => {
  const m = {
    breathing: { upperTrace: [{ value: 0.3, timestamp: 5 }], rate: [{ value: 12, stable: true, timestamp: 6 }] },
    cardio: { pulseRate: [{ value: 70, stable: false, timestamp: 7 }] },
    face: { expression: [{ scores: [{ type: 6, confidence: 90 }, { type: 5, confidence: 72 }] }] },
  };
  const r = readMetrics(m);
  assert.equal(r.trace[0].value, 0.3);
  assert.equal(r.breathRate[0].value, 12);
  assert.equal(r.pulseRate[0].value, 70);
  assert.equal(r.smile, 72);
  assert.deepEqual(readMetrics(null).trace, []);
});
