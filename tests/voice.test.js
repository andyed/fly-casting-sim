// Voice casting (src/voice.js): the WUMP detector on synthetic envelopes, and
// its events mapped onto the mouse caster.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast } from '../src/standard.js';
import { makeMouseCaster, MOUSE } from '../src/mouse.js';
import { makeWumpDetector, makeVoiceControl, syntheticWhump, VOICE } from '../src/voice.js';

const DT = 0.01; // the mic's ~100 Hz frames

// An envelope from segments [seconds, dB at start, dB at end], linear in dB,
// with optional noise of +-jitter dB (a fixed-seed generator, so runs repeat).
function envelope(segs, { jitter = 0, seed = 1 } = {}) {
  let r = seed;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const out = [];
  let t = 0;
  for (const [len, a, b] of segs) {
    const n = Math.round(len / DT);
    for (let i = 0; i < n; i++) {
      out.push({ t, db: a + ((b - a) * i) / n + jitter * rand() });
      t += DT;
    }
  }
  return out;
}
const feed = (det, env) => env.flatMap((f) => det.push(f.db, f.t, DT));
const of = (evs, type) => evs.filter((e) => e.type === type);

// A WUMP: WH (a rise), U (a swell to the peak), then a P (a cut to silence in
// one frame) or a fade.
const QUIET = -70;
const wump = (peak, { swell = 0.3, cut = 'p' } = {}) => [
  [0.05, QUIET + 10, peak - 15], // WH
  [swell, peak - 15, peak], // U
  ...(cut === 'p' ? [[0.01, peak, QUIET]] : [[0.6, peak, QUIET]]),
];

test('onset: a rise well above the floor starts a WUMP, timed at the first loud frame', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], [0.3, -30, -30], [0.3, QUIET, QUIET]]));
  const on = of(evs, 'onset');
  assert.equal(on.length, 1);
  assert.ok(Math.abs(on[0].t - 0.5) < 1e-6, `onset at ${on[0].t}`);
});

test('swell: drive rises with loudness, from 0 near the floor to 1 at the top of the span', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], ...wump(-20, { swell: 0.4 })]));
  const lv = of(evs, 'level');
  assert.ok(lv.length >= 30);
  for (let i = 5; i < lv.length; i++) assert.ok(lv[i].drive >= lv[i - 1].drive - 1e-9, 'louder is never slower');
  assert.ok(lv[lv.length - 1].drive > 0.9, `full drive at 50 dB above the floor (${lv[lv.length - 1].drive})`);
  assert.ok(lv[0].drive < 0.6, `the WH is slower than the peak (${lv[0].drive})`);
});

test('a sharp P ends the stroke at the cut, kind "p"', () => {
  const det = makeWumpDetector();
  const env = envelope([[0.5, QUIET, QUIET], ...wump(-25), [0.4, QUIET, QUIET]]);
  const evs = feed(det, env);
  const stops = of(evs, 'stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].kind, 'p');
  assert.ok(Math.abs(stops[0].t - 0.85) < 0.015, `stop at ${stops[0].t}`);
});

test('a slow fade with no P still ends the stroke, kind "fade", when the level nears the floor', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], ...wump(-25, { cut: 'fade' }), [0.4, QUIET, QUIET]]));
  const stops = of(evs, 'stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].kind, 'fade');
  // 45 dB over 0.6 s is 3 dB a frame: no 15 dB drop within 40 ms.
  assert.ok(stops[0].t > 0.85 + 0.4, `stop late in the fade (${stops[0].t})`);
});

test('the U falling into the M of "whump" is not a P: the level stays well above the floor', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], [0.05, -55, -30], [0.25, -30, -22], [0.01, -22, -40], [0.1, -40, -40], [0.01, -40, QUIET], [0.3, QUIET, QUIET]]));
  const stops = of(evs, 'stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].kind, 'p');
  assert.ok(stops[0].t > 0.9, `the stop is the cut after the M (${stops[0].t})`);
});

test('two WUMPs close together are two strokes; the P release burst inside the refractory time is not', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([
    [0.5, QUIET, QUIET], ...wump(-25),
    [0.04, QUIET, QUIET], [0.03, -35, -35], // the burst of air as the P is released
    [0.15, QUIET, QUIET], ...wump(-25),
    [0.4, QUIET, QUIET],
  ]));
  assert.equal(of(evs, 'onset').length, 2);
  assert.equal(of(evs, 'stop').length, 2);
  const [a, b] = of(evs, 'onset');
  assert.ok(b.t - a.t < 0.65, 'under 0.65 s apart');
});

test('background noise: a steady room with a few dB of wobble makes no strokes, and the floor learns it', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[3, -48, -48]], { jitter: 4 }));
  assert.equal(of(evs, 'onset').length, 0);
  assert.ok(Math.abs(det.st.floor + 48) < 4, `floor ${det.st.floor}`);
  // A WUMP over that noise still counts.
  const more = feed(det, envelope([...wump(-15).map(([l, a, b]) => [l, Math.max(a, -48), Math.max(b, -48)]), [0.3, -48, -48]], { jitter: 2, seed: 7 })
    .map((f) => ({ ...f, t: f.t + 3 })));
  assert.equal(of(more, 'onset').length, 1);
  assert.equal(of(more, 'stop').length, 1);
});

test('a noise that rises and stays is one long stroke at most, then becomes the floor', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], [6, -30, -30]], { jitter: 1 }));
  assert.equal(of(evs, 'onset').length, 1);
  assert.equal(of(evs, 'stop')[0].kind, 'long');
  assert.ok(det.st.floor > -34, `floor ${det.st.floor}`);
});

test('a mic that opens on digital silence still ends the WUMP at its P', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, -Infinity, -Infinity], [0.5, -75, -75], ...wump(-30), [0.5, -75, -75]]));
  assert.equal(of(evs, 'onset').length, 1);
  assert.equal(of(evs, 'stop')[0]?.kind, 'p');
});

test('a click (one loud frame) is not a stroke', () => {
  const det = makeWumpDetector();
  const evs = feed(det, envelope([[0.5, QUIET, QUIET], [0.01, -10, -10], [0.5, QUIET, QUIET]]));
  assert.equal(of(evs, 'onset').length, 0);
});

// ---- voice to caster ---------------------------------------------------------

const rig = makeRig({ lineOut: 9 });
const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
const backStop = cast.at(cast.stops.back);
const fwdStop = cast.at(cast.stops.fwd).a;

// A sim stand-in: the clock, the rod angle and the calls made.
function harness(handA, rate = 1) {
  const sim = { t: 0, a: handA, calls: [], mc: null };
  const ctl = makeVoiceControl({
    rate: () => rate,
    now: () => sim.t,
    rodUp: () => sim.a > (80 * Math.PI) / 180,
    backCast: () => { sim.calls.push('back'); },
    startForward: () => {
      sim.calls.push('forward');
      sim.mc = makeMouseCaster({ ...backStop }, cast, { mode: 'voice' });
      return sim.mc;
    },
  });
  return { sim, ctl };
}

test('rod low: a WUMP is the back cast; rod up: the next is the forward stroke', () => {
  const { sim, ctl } = harness(0.26);
  assert.equal(ctl.event({ type: 'onset', t: 0 }), 'back');
  ctl.event({ type: 'level', t: 0.1, dt: DT, drive: 1 }); // spent on the back cast
  ctl.event({ type: 'stop', t: 0.3, kind: 'p' });
  sim.t = 1.6;
  sim.a = backStop.a;
  assert.equal(ctl.event({ type: 'onset', t: 1.6 }), 'forward');
  assert.deepEqual(sim.calls, ['back', 'forward']);
  assert.equal(sim.mc.st.phase, 'stroke');
});

test('a WUMP with the rod still rising from the back cast is the forward stroke come early', () => {
  const { sim, ctl } = harness(0.26);
  ctl.event({ type: 'onset', t: 0 });
  ctl.event({ type: 'stop', t: 0.3, kind: 'p' });
  sim.t = 0.5;
  sim.a = 1.0; // 57°: not up yet
  assert.equal(ctl.event({ type: 'onset', t: 0.5 }), 'forward');
});

test('loudness is hand speed: a louder swell carries the hand farther before the P, wrist locked', () => {
  const travel = (drive, rate = 1) => {
    const { sim, ctl } = harness(backStop.a, rate);
    ctl.event({ type: 'onset', t: 0 });
    let h;
    for (let i = 0; i < 30; i++) {
      sim.t = i * DT;
      ctl.event({ type: 'level', t: sim.t, dt: DT, drive });
      h = sim.mc.at(sim.t);
    }
    for (let t = 0.3; t < 0.5; t += DT) h = sim.mc.at(t); // the hand catches up
    assert.equal(h.a, backStop.a, 'the rod has not turned');
    return sim.mc.st.d; // m along the forward path
  };
  const soft = travel(0.3), loud = travel(0.9);
  assert.ok(soft > 0.05, `soft ${soft}`);
  assert.ok(loud > 2 * soft, `loud ${loud} vs soft ${soft}`);
  // In slow motion the swell counts in sim time: a quarter as far at quarter speed.
  const slow = travel(0.9, 0.25);
  assert.ok(Math.abs(slow - loud / 4) < 0.02, `quarter speed ${slow} vs ${loud}`);
});

test('the P snaps the wrist to the forward stop at the pace the hand set, the hand stops, and the rod is lowered', () => {
  const { sim, ctl } = harness(backStop.a);
  ctl.event({ type: 'onset', t: 0 });
  for (let i = 0; i < 30; i++) {
    sim.t = i * DT;
    ctl.event({ type: 'level', t: sim.t, dt: DT, drive: 0.6 });
    sim.mc.at(sim.t);
  }
  sim.t = 0.3;
  ctl.event({ type: 'stop', t: 0.3, kind: 'p' });
  assert.equal(sim.mc.st.phase, 'snap');
  let h;
  const dur = sim.mc.st.snapDur;
  assert.ok(dur >= MOUSE.snapMin && dur <= MOUSE.snapMax, `snap ${dur}`);
  for (let t = 0.3; t <= 0.3 + dur + 0.005; t += 1 / 480) h = sim.mc.at(t);
  assert.ok(Math.abs(h.a - fwdStop) < 1e-9, 'at the forward stop');
  for (let t = 0.3 + dur + 0.01; t < 2.5; t += 1 / 120) h = sim.mc.at(t);
  assert.equal(sim.mc.st.phase, 'done');
  assert.ok(h.a < (15 * Math.PI) / 180, 'lowered on its own');
});

test('a fade ends the stroke with a slower wrist', () => {
  const { sim, ctl } = harness(backStop.a);
  ctl.event({ type: 'onset', t: 0 });
  ctl.event({ type: 'stop', t: 0, kind: 'fade' });
  const fade = sim.mc.st.snapDur;
  // The same stroke ended by a P: the fade's wrist is fadeSnap times slower.
  const p = harness(backStop.a);
  p.ctl.event({ type: 'onset', t: 0 });
  p.ctl.event({ type: 'stop', t: 0, kind: 'p' });
  assert.ok(Math.abs(fade - p.sim.mc.st.snapDur * VOICE.fadeSnap) < 1e-12, `${fade} against ${p.sim.mc.st.snapDur}`);
});

test('end to end on an envelope: back WUMP, a pause, forward WUMP with a P', () => {
  const env = envelope([[0.5, QUIET, QUIET], ...wump(-25), [0.9, QUIET, QUIET], ...wump(-20), [0.5, QUIET, QUIET]]);
  const det = makeWumpDetector();
  const { sim, ctl } = harness(0.26);
  const kinds = [];
  for (const f of env) {
    sim.t = f.t;
    if (sim.t > 0.6) sim.a = backStop.a; // the back cast has carried the rod up
    for (const ev of det.push(f.db, f.t, DT)) {
      const k = ctl.event(ev);
      if (k) kinds.push(k);
    }
    if (sim.mc) sim.mc.at(sim.t);
  }
  assert.deepEqual(kinds, ['back', 'forward']);
  assert.notEqual(sim.mc.st.phase, 'stroke', 'the forward stroke was stopped');
});

test('diagnostic helpers: configure adjusts thresholds/gain, history records frames, syntheticWhump triggers onset and P-stop', () => {
  const det = makeWumpDetector();
  det.configure({ onsetDb: 8, dropDb: 10, gainDb: 6 });
  assert.equal(det.o.onsetDb, 8);
  assert.equal(det.o.dropDb, 10);
  assert.equal(det.o.gainDb, 6);
  let t = 0;
  for (let i = 0; i < 10; i++) { det.push(-64, t, DT); t += DT; }
  const frames = syntheticWhump({ floor: -64, peak: -24, swell: 0.25, dt: DT });
  const evs = [];
  for (const f of frames) { evs.push(...det.push(f.db, t, f.dt, 0.2)); t += f.dt; }
  assert.equal(of(evs, 'onset').length, 1);
  assert.equal(of(evs, 'stop')[0]?.kind, 'p');
  assert.ok(det.history.length >= frames.length, 'history captured diagnostic frames');
  assert.ok(det.history.some((h) => h.ev === 'onset') && det.history.some((h) => h.ev === 'p'));
});
