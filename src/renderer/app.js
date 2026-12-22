// Patang renderer: screens, the SmartSpectra session and the game loop.
import { SmartSpectraSDK, breathingMetrics, cardioMetrics, MetricType, ValidationCode, SmartSpectraErrorCode } from '@smartspectra/node-sdk/renderer';
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { BreathEngine, RateTracker, Score, closeness, correlation, guideHeight } from './breath.js';
import { readMetrics, DemoSignal } from './signals.js';
import { Scene } from './game.js';

const $ = (id) => document.getElementById(id);
const ROUND_SEC = 120;
const CAL_SEC = 20; // two 10-second breaths
const RHYTHM = { inhale: 4, exhale: 6 }; // 6 breaths a minute
const SMILE_THRESHOLD = 60;
const SMILE_COOLDOWN = 8;

const HINTS = {
  [ValidationCode.kNoFaceFound]: 'I can’t see your face. Sit in front of the camera.',
  [ValidationCode.kMultipleFacesFound]: 'One player at a time, please.',
  [ValidationCode.kFaceNotCentered]: 'Move to the middle of the frame.',
  [ValidationCode.kFaceTooClose]: 'Lean back a little so your shoulders show.',
  [ValidationCode.kFaceTooFar]: 'Come a little closer.',
  [ValidationCode.kTooDark]: 'It’s a bit dark. Turn on a light in front of you.',
  [ValidationCode.kTooBright]: 'Too much light behind or on you.',
  [ValidationCode.kChestNotVisible]: 'Let the camera see your chest and shoulders.',
  [ValidationCode.kExcessiveMotion]: 'Try to sit still. Only your breath moves the kite.',
  [ValidationCode.kFaceNotForward]: 'Face the screen.',
  [ValidationCode.kFrameRateTooLow]: 'The camera is running slowly. Close other camera apps.',
};

const state = {
  config: null,
  sdk: null,
  demo: null,
  phase: 'welcome', // welcome | calibrating | playing | results
  engine: new BreathEngine(),
  breath: new RateTracker(),
  pulse: new RateTracker(),
  score: new Score(),
  lanterns: 0,
  t0: 0,
  lagSec: 1.5,
  lastSmileT: -99,
  smile: null,
};

const scene = new Scene($('sky'));
scene.onLantern = () => {
  state.lanterns++;
  state.score.bonus(20);
};

const nowSec = () => Date.now() / 1000;
const gameT = () => nowSec() - state.t0;

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === id);
}
function setHint(text) {
  $('hint').textContent = text || '';
  $('hint').classList.toggle('hidden', !text);
}

// ---------- incoming signal ----------
function onPacket(p) {
  state.engine.push(p.trace);
  state.breath.push(p.breathRate);
  state.pulse.push(p.pulseRate);
  if (p.smile !== null) state.smile = p.smile;
  // Keep the kite a little behind the newest sample so batches play back smoothly.
  const behind = nowSec() - state.engine.latestTime();
  if (Number.isFinite(behind) && state.engine.latestTime() > 0) {
    const target = Math.min(4, Math.max(1.2, behind + 0.35));
    state.lagSec += (target - state.lagSec) * 0.2;
  }
}

async function startSignal() {
  if (state.config.demo) {
    state.demo = new DemoSignal(onPacket);
    state.demo.start();
    $('demoPill').classList.remove('hidden');
    return;
  }
  const sdk = new SmartSpectraSDK({
    apiKey: state.apiKey,
    requestedMetrics: [...breathingMetrics, ...cardioMetrics, MetricType.EXPRESSIONS],
    enableTelemetry: $('telemetry').checked,
  });
  sdk.on('streamAvailable', (stream) => {
    $('preview').srcObject = stream;
    $('preview').classList.remove('hidden');
  });
  sdk.on('metrics', (buf) => {
    try { onPacket(readMetrics(decodeMetrics(buf))); } catch (e) { console.warn('metrics decode failed', e); }
  });
  sdk.on('validationStatus', (code) => setHint(code === ValidationCode.kOk ? '' : HINTS[code] || ''));
  sdk.on('error', (code, message, retryable) => {
    console.error('SmartSpectra error', code, message);
    if (code === SmartSpectraErrorCode.kAuthenticationFailed) {
      setHint('Presage did not accept the API key. Check it on the start screen.');
      stopRound(true);
    } else if (!retryable) {
      setHint('The camera session stopped: ' + message);
    }
  });
  state.sdk = sdk;
  await sdk.start();
}

async function stopSignal() {
  if (state.demo) { state.demo.stop(); state.demo = null; }
  if (state.sdk) {
    const sdk = state.sdk;
    state.sdk = null;
    try { await sdk.stop(); } catch {}
    sdk.destroy();
  }
  $('preview').srcObject = null;
  $('preview').classList.add('hidden');
  $('demoPill').classList.add('hidden');
}

// ---------- flow ----------
async function beginRound() {
  state.engine = new BreathEngine();
  state.breath = new RateTracker();
  state.pulse = new RateTracker();
  state.score = new Score();
  state.lanterns = 0;
  state.smile = null;
  scene.lanterns = [];
  scene.nextLanternT = 0;
  state.phase = 'calibrating';
  show('calibrate');
  $('calStatus').textContent = 'Starting camera…';
  $('calBar').style.width = '0%';
  try {
    await startSignal();
  } catch (e) {
    console.error(e);
    $('calStatus').textContent = 'Could not start the camera: ' + (e && e.message ? e.message : e);
    return;
  }
  state.t0 = nowSec();
  state.calStart = nowSec();
  $('cue').classList.remove('hidden');
}

function finishCalibration() {
  // Learn which way the trace moves on an inhale by lining it up with the practice breaths.
  const xs = [], ys = [];
  for (let tau = state.calStart; tau < nowSec() - state.lagSec; tau += 0.1) {
    const raw = state.engine.rawAt(tau);
    if (raw === null) continue;
    xs.push(raw);
    ys.push(guideHeight(tau - state.t0, RHYTHM));
  }
  const r = correlation(xs, ys);
  state.engine.invert = r < 0;
  state.calibrationQuality = Math.abs(r);
  console.log('calibration correlation', r.toFixed(2), 'from', xs.length, 'samples');
  state.phase = 'playing';
  state.t0 = nowSec();
  state.engine._ema = null;
  scene.lanterns = [];
  scene.nextLanternT = 0;
  show(null);
  $('hud').classList.remove('hidden');
}

async function stopRound(aborted = false) {
  if (state.phase === 'results' || state.phase === 'welcome') return;
  state.phase = aborted ? 'welcome' : 'results';
  $('hud').classList.add('hidden');
  $('cue').classList.add('hidden');
  setHint(aborted ? $('hint').textContent : '');
  await stopSignal();
  if (aborted) { show('welcome'); return; }
  const s = state.score;
  $('resScore').textContent = Math.round(s.points);
  $('resRhythm').textContent = s.inRhythmPct() + '%';
  $('resStreak').textContent = Math.round(s.bestStreak) + 's';
  $('resLanterns').textContent = state.lanterns;
  $('resTitle').textContent = s.inRhythmPct() >= 60 ? 'Beautiful flying' : s.inRhythmPct() >= 30 ? 'Nice and steady' : 'Good first flight';
  const b = state.breath;
  const lastB = b.history[b.history.length - 1];
  $('resBreath').textContent = b.first && lastB
    ? `${state.config.demo ? 'Demo signal: ' : 'Your '}breathing went from about ${b.first.value.toFixed(0)} to ${lastB.value.toFixed(0)} breaths a minute. The guide paces 6.`
    : 'The camera did not get a steady breathing rate this round. Good light and a still seat help.';
  show('results');
}

// ---------- loop ----------
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const t = state.phase === 'welcome' || state.phase === 'results' ? now / 1000 : gameT();
  const live = state.phase === 'calibrating' || state.phase === 'playing';
  const lift = live ? state.engine.liftAt(nowSec() - state.lagSec) : null;
  const guide = guideHeight(t - state.lagSec, RHYTHM);
  const c = closeness(lift, guide);

  if (live) {
    // Cue the real-time breath, not the delayed kite.
    const g = guideHeight(t, RHYTHM);
    const rising = guideHeight(t + 0.05, RHYTHM) > g;
    $('cueText').textContent = rising ? 'Breathe in' : 'Breathe out';
    $('cueOrb').style.transform = `scale(${0.6 + g * 0.8})`;
  }

  if (state.phase === 'calibrating') {
    const p = Math.min(1, (nowSec() - state.calStart) / CAL_SEC);
    $('calBar').style.width = (p * 100).toFixed(0) + '%';
    $('calStatus').textContent = state.engine.latestTime() ? 'Reading your breath…' : 'Waiting for the camera to find you…';
    // Calibration time only counts once the signal is flowing.
    if (!state.engine.latestTime()) state.calStart = nowSec();
    else if (p >= 1) { finishCalibration(); requestAnimationFrame(frame); return; }
  }

  if (state.phase === 'playing') {
    state.score.frame(c, dt);
    const smileT = t;
    if (state.smile !== null && state.smile >= SMILE_THRESHOLD && smileT - state.lastSmileT > SMILE_COOLDOWN) {
      state.lastSmileT = smileT;
      state.score.bonus(50);
      scene.burst(scene.w * scene.kiteXFrac, scene.kiteY || scene.h / 2, '#ffd23f', 50, 'Kai Po Che!');
    }
    state.smile = null;
    const left = Math.max(0, ROUND_SEC - t);
    $('timer').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    $('score').textContent = Math.round(state.score.points);
    $('rhythm').textContent = state.score.inRhythmPct() + '%';
    const br = state.breath.latest;
    $('breathRate').textContent = br ? br.value.toFixed(1) + (br.stable ? '' : '…') : '–';
    const pr = state.pulse.latest;
    $('pulse').textContent = pr ? Math.round(pr.value) + (pr.stable ? '' : '…') : '–';
    if (left <= 0) stopRound();
  }

  scene.draw({ t, lagSec: state.lagSec, lift, closeness: c, playing: state.phase === 'playing', rhythm: RHYTHM }, dt);
  requestAnimationFrame(frame);
}

// ---------- welcome screen ----------
function refreshStart() {
  const keyOk = state.config.demo || state.config.apiKey || $('apiKey').value.trim().length > 8;
  $('startBtn').disabled = !($('consent').checked && keyOk);
}

async function init() {
  state.config = await window.patang.config();
  $('demoBadge').classList.toggle('hidden', !state.config.demo);
  $('keyRow').classList.toggle('hidden', state.config.demo || !!state.config.apiKey);
  for (const id of ['consent', 'apiKey']) $(id).addEventListener('input', refreshStart);
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => window.patang.open(b.dataset.open));
  $('startBtn').addEventListener('click', async () => {
    state.apiKey = state.config.apiKey || $('apiKey').value.trim();
    if (!state.config.apiKey && $('rememberKey').checked) {
      const res = await window.patang.saveKey(state.apiKey);
      if (!res.saved) console.warn('key not saved:', res.reason);
    }
    setHint('');
    beginRound();
  });
  $('againBtn').addEventListener('click', beginRound);
  $('doneBtn').addEventListener('click', () => { state.phase = 'welcome'; show('welcome'); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (state.phase === 'playing' || state.phase === 'calibrating')) stopRound(); });
  refreshStart();
  requestAnimationFrame(frame);
  if (state.config.autoplay && state.config.demo) {
    setTimeout(() => { $('consent').checked = true; refreshStart(); $('startBtn').click(); }, 1500);
  }
}

init();
