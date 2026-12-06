// The key-moment detector (src/moments.js) against the measures a finished
// cast gets from src/caster-run.js. The detector only sees the rig as it
// runs; caster-run knows the script. On the standard cast they must agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, layOut, step, lineOutOf } from '../src/rodline.js';
import { makeStroker } from '../src/stroke.js';
import { runBuilt } from '../src/caster-run.js';
import { loopGeometry } from '../src/measure.js';
import { standardCast } from '../src/standard.js';
import { makeMoments, MOMENTS, backUnroll } from '../src/moments.js';
import { backUnroll as runBackUnroll } from '../src/caster-run.js';

const FRAME = 1 / 60;
const ORDER = Object.keys(MOMENTS);

// The standard cast as every caller runs it, with the detector reading it
// (or not: `detect: false` is the same run with nothing attached).
function cast(L, { detect = true, onStep = null } = {}) {
  const r = makeRig({ lineOut: L });
  const start = standardCast(0, r.o.hand, { lineOut: L }).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, FRAME, () => start);
  const t0 = r.time + 0.05;
  const c = standardCast(t0, r.o.hand, { lineOut: lineOutOf(r) });
  const det = makeMoments();
  const plain = (t) => (t < t0 ? start : c.at(t));
  const tapped = (t) => { const hp = plain(t); det.sample(t, hp, r); return hp; };
  const got = {};
  const seen = [];
  while (r.time < c.end + 1.5 || (r.y[r.n - 1] >= 0.05 && r.time < c.end + 4.5)) {
    step(r, FRAME, detect ? tapped : plain);
    if (detect) for (const e of det.step(r)) { if (e.id !== 'cast') { got[e.id] = e.t; seen.push(e.id); } }
    if (onStep) onStep(r, c);
  }
  return { r, c, got, seen, det };
}

// Every bit of the state that the next step reads.
function stateBits(r) {
  const parts = [r.x, r.y, r.vx, r.vy, r.tension].map((a) => Array.from(new BigUint64Array(a.buffer.slice(0, r.n * 8))).join(','));
  return `${r.n}|${r.time}|${parts.join('|')}`;
}

for (const L of [6, 9, 12]) {
  test(`the standard cast at ${L} m: every moment, at caster-run's times`, () => {
    const m = runBuilt((t0, hand, lo) => standardCast(t0, hand, { lineOut: lo ?? L }), { lineOut: L, record: true });
    const S = m.cast.stops;
    const rsp = S.fwd + m.straightAt;
    // The first frame the forward loop is half way out, by measure.js.
    let midRef = NaN;
    const { got } = cast(L, { onStep: (r) => { if (Number.isNaN(midRef) && r.time > rsp) { const g = loopGeometry(r); if (g && g.progress >= 0.5) midRef = r.time; } } });

    assert.deepEqual(Object.keys(got).sort(), [...ORDER].sort(), 'all twelve moments are found');
    const near = (id, ref, tol, what) => assert.ok(Math.abs(got[id] - ref) <= tol, `${what}: ${got[id].toFixed(4)} against ${ref.toFixed(4)}`);
    // Rod events, read at 480 Hz by both.
    near('rsp', rsp, 0.005, 'rod-straight');
    near('peakRot', rsp + m.lbMavT, 0.005, 'peak butt rotation (MAV)');
    near('bend', rsp + m.lbMclT, 0.005, 'deepest bend (MCL)');
    near('counter', rsp + m.lbMcfT, 0.005, 'counterflex (MCF)');
    // The script's own stops.
    near('backStop', S.back, 0.01, 'back stop');
    assert.ok(got.backStart > S.liftEnd && got.backStart < S.back, 'the back cast starts after the lift and before the back stop');
    assert.ok(got.fwdStart >= S.fwdStart - 0.005 && got.fwdStart < got.peakRot, 'the forward stroke starts between the script\'s start and its peak rotation');
    // The back cast's turnover, frame for frame.
    near('straight', S.fwdStart + m.strokeLeadsTurnover, FRAME / 2, 'back cast straight');
    near('mid', midRef, FRAME / 2, 'loop half way out');
    // Order: as listed, except that the back cast may straighten either side
    // of the forward stroke's first movement.
    // The loop finder may see the loop within a frame of the counterflex peak,
    // either side of it (at 6 m it is a frame ahead), so `loop` is ordered
    // against rod-straight and the moments after it.
    const ids = ORDER.filter((id) => id !== 'straight' && id !== 'loop');
    const timed = ids.map((id) => got[id]);
    for (let i = 1; i < timed.length; i++) assert.ok(timed[i] >= timed[i - 1], `${ids[i]} is not before the moment listed ahead of it`);
    assert.ok(got.loop > got.rsp && got.loop < got.mid && Math.abs(got.loop - got.counter) <= 2 * FRAME, 'the loop forms after rod-straight, within two frames of the counterflex peak, before mid-flight');
    assert.ok(got.straight > got.backStop && got.straight < got.rsp, 'the back cast straightens between the back stop and rod-straight');
    assert.ok(got.touchdown > got.turnover && got.touchdown - rsp < 3, 'the fly lands after the leader turns over');
  });
}

test('watching a cast does not change it', () => {
  const a = cast(9, { detect: true });
  const b = cast(9, { detect: false });
  assert.equal(stateBits(a.r), stateBits(b.r), 'the final state is the same to the bit');
  // And at fixed sim times on the way.
  const marks = (detect) => { const out = []; cast(9, { detect, onStep: (r) => { if (Math.round(r.time * 60) % 30 === 0) out.push(stateBits(r)); } }); return out; };
  const withIt = marks(true);
  assert.ok(withIt.length > 8);
  assert.deepEqual(withIt, marks(false));
});

test('five standard casts give the same moment times', () => {
  const first = JSON.stringify(cast(9).got);
  for (let i = 0; i < 4; i++) assert.equal(JSON.stringify(cast(9).got), first);
});

test('backUnroll is caster-run\'s', () => {
  const { r } = cast(9, { detect: false });
  assert.equal(backUnroll(r), runBackUnroll(r));
});

// A cast by the stroke keys: Back, a pause, Forward, as main.js drives it.
function keyed(pause) {
  const r = makeRig({ lineOut: 9 });
  for (let f = 0; f < 60; f++) step(r, FRAME, () => r.hand);
  const sk = makeStroker({ ...r.hand });
  const det = makeMoments();
  const at = (t) => { const hp = sk.at(t); det.sample(t, hp, r); return hp; };
  const seen = [];
  const got = {};
  const run = (s) => { const end = r.time + s; while (r.time < end - 1e-9) { step(r, FRAME, at); for (const e of det.step(r)) { seen.push(e.id); got[e.id] = e.t; } } };
  run(0.2);
  sk.command('back', r.time);
  run(pause);
  sk.command('forward', r.time);
  run(4);
  return { seen, got, det };
}

test('a cast made with the stroke keys is found, with rod-straight', () => {
  const { seen, got } = keyed(0.95);
  assert.equal(seen.filter((id) => id === 'cast').length, 1, 'one cast');
  for (const id of ['backStart', 'backStop', 'straight', 'fwdStart', 'peakRot', 'bend', 'rsp', 'loop']) assert.ok(id in got, `${id} is found`);
  assert.ok(got.backStart < got.backStop && got.backStop < got.fwdStart && got.fwdStart < got.peakRot && got.peakRot < got.rsp);
});

test('a slow movement of the rod is not a cast', () => {
  const r = makeRig({ lineOut: 9 });
  for (let f = 0; f < 60; f++) step(r, FRAME, () => r.hand);
  const det = makeMoments();
  const a0 = r.hand.a;
  const t0 = r.time;
  // Up to 1 o'clock and back down over four seconds: about 55 deg/s.
  const at = (t) => { const hp = { x: r.hand.x, y: r.hand.y, a: a0 + 1.9 * Math.sin((Math.PI * Math.min(4, t - t0)) / 4) ** 2 }; det.sample(t, hp, r); return hp; };
  let events = 0;
  for (let f = 0; f < 300; f++) { step(r, FRAME, at); events += det.step(r).length; }
  assert.equal(events, 0);
  assert.equal(det.cast, null);
});

test('false casting: each back stroke starts a new cast', () => {
  const r = makeRig({ lineOut: 9 });
  for (let f = 0; f < 60; f++) step(r, FRAME, () => r.hand);
  const sk = makeStroker({ ...r.hand });
  const det = makeMoments();
  const at = (t) => { const hp = sk.at(t); det.sample(t, hp, r); return hp; };
  let casts = 0;
  const run = (s) => { const end = r.time + s; while (r.time < end - 1e-9) { step(r, FRAME, at); for (const e of det.step(r)) if (e.id === 'cast') casts++; } };
  for (let i = 0; i < 3; i++) {
    sk.command('back', r.time);
    run(0.95);
    sk.command('forward', r.time);
    run(0.95);
  }
  assert.equal(casts, 3);
  assert.equal(det.cast.seq, 3);
});
