import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, layOut, step, findLoop, speed } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';

const still = (h) => () => ({ x: h.x, y: h.y, a: h.a });

test('rod: held level, sags a few centimetres and rings at a few hertz', () => {
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false });
  r.hand.a = 0;
  layOut(r);
  const h = still(r.hand);
  for (let f = 0; f < 300; f++) step(r, 1 / 60, h);
  const sag = r.hand.y - r.y[r.tip];
  // Thin-walled graphite tube from published modulus; not a measured rod.
  assert.ok(sag > 0.02 && sag < 0.1, `sag ${sag.toFixed(3)} m`);
  const y0 = r.y[r.tip];
  r.vy[r.tip] += 0.5;
  const ys = [];
  for (let f = 0; f < 120; f++) {
    step(r, 1 / 120, h);
    ys.push(r.y[r.tip]);
  }
  const mean = ys.reduce((a, b) => a + b) / ys.length;
  const z = [];
  for (let i = 1; i < ys.length; i++) if ((ys[i - 1] - mean) * (ys[i] - mean) < 0) z.push(i);
  const hz = (z.length - 1) / 2 / ((z.at(-1) - z[0]) / 120);
  assert.ok(hz > 2 && hz < 5, `first mode ${hz.toFixed(2)} Hz`);
  assert.ok(Math.abs(y0 - mean) < 0.05);
});

test('rod: stiffness is converged, not set by the step count', () => {
  const sagAt = (rodSubsteps) => {
    const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, rodSubsteps });
    r.hand.a = 0;
    layOut(r);
    for (let f = 0; f < 300; f++) step(r, 1 / 60, still(r.hand));
    return r.hand.y - r.y[r.tip];
  };
  const a = sagAt(16);
  const b = sagAt(64);
  assert.ok(Math.abs(a - b) / b < 0.25, `sag ${a.toFixed(4)} vs ${b.toFixed(4)}`);
});

// The old keyframed cast (stroke.js overheadCast), kept for comparison. The
// standard cast, which the demo and the essay use, is guarded in
// tests/standard.test.js.
test('old overhead cast (overheadCast): the line goes back, a loop runs out along it, and it lays out forward', () => {
  const r = makeRig({ lineOut: 9 });
  const hand0 = { ...r.hand };
  for (let f = 0; f < 90; f++) step(r, 1 / 60, still(hand0));
  const t0 = r.time + 0.05;
  const c = overheadCast(t0, hand0, { lineOut: 9 });
  const at = (t) => (t < t0 ? hand0 : c.at(t));
  let minFlyX = Infinity;
  let maxFly = 0;
  const fwdLoop = []; // node index of the forward loop, after the forward stop
  const fwdStop = c.keys[4].t;
  while (r.time < c.end + 1.5) {
    step(r, 1 / 60, at);
    for (let i = 0; i < r.n; i++) assert.ok(Number.isFinite(r.x[i]) && Number.isFinite(r.y[i]), `node ${i} at ${r.time}`);
    minFlyX = Math.min(minFlyX, r.x[r.n - 1]);
    maxFly = Math.max(maxFly, speed(r, r.n - 1));
    if (r.time > fwdStop && r.time < fwdStop + 1.2) {
      const L = findLoop(r, 1);
      if (L > 0) fwdLoop.push(L);
    }
  }
  assert.ok(minFlyX < -6, `back cast reached ${minFlyX.toFixed(1)} m`);
  assert.ok(maxFly > 15 && maxFly < 70, `fly speed peak ${maxFly.toFixed(1)} m/s`);
  // The loop travels toward the fly: its node index grows through the cast.
  assert.ok(fwdLoop.length > 20, `loop seen in ${fwdLoop.length} frames`);
  const q = Math.floor(fwdLoop.length / 4);
  const early = fwdLoop.slice(0, q).reduce((a, b) => a + b) / q;
  const late = fwdLoop.slice(-q).reduce((a, b) => a + b) / q;
  assert.ok(late > early + 20, `loop node ${early.toFixed(0)} -> ${late.toFixed(0)}`);
  // Laid out on the water in front, most of the line's length away.
  const reach = r.x[r.n - 1] - r.x[r.tip];
  assert.ok(r.y[r.n - 1] < 0.05, `fly height ${r.y[r.n - 1].toFixed(2)}`);
  assert.ok(reach > 0.8 * (9 + 2.7), `laid out ${reach.toFixed(1)} m past the tip`);
});

import { lineOutOf } from '../src/rodline.js';

function settled(opts) {
  const r = makeRig(opts);
  const h0 = { ...r.hand };
  for (let f = 0; f < 60; f++) step(r, 1 / 60, still(h0));
  return { r, h0 };
}

test('strip: line comes in through the tip at the strip speed, and stops at the leader knot', () => {
  const { r, h0 } = settled();
  const out0 = lineOutOf(r);
  r.lineHand = 'strip';
  for (let f = 0; f < 120; f++) step(r, 1 / 60, still(h0));
  const pulled = out0 - lineOutOf(r);
  // 1.5 m/s for 2 s, less the 0.08 s ramp.
  assert.ok(pulled > 2.8 && pulled < 3.0, `pulled ${pulled.toFixed(2)} m`);
  for (let k = r.tip; k < r.n - 1; k++) {
    assert.ok(r.segLen[k] >= 0.5 * r.o.seg - 1e-9 && r.segLen[k] <= 1.5 * r.o.seg + 1e-9, `segment ${k} ${r.segLen[k]}`);
  }
  for (let f = 0; f < 600; f++) step(r, 1 / 60, still(h0));
  assert.ok(Math.abs(lineOutOf(r) - r.o.lineMin) < 0.05, `stops at ${lineOutOf(r).toFixed(2)} m`);
  for (let i = 0; i < r.n; i++) assert.ok(Number.isFinite(r.x[i]) && Number.isFinite(r.y[i]));
});

// The line hand, exercised on the old overhead cast (the standard cast's shoot
// is in tests/standard.test.js).
function castWith(lineHandAt) {
  const { r, h0 } = settled();
  for (let f = 0; f < 30; f++) step(r, 1 / 60, still(h0));
  const t0 = r.time + 0.05;
  const c = overheadCast(t0, h0, { lineOut: 9 });
  const at = (t) => (t < t0 ? h0 : c.at(t));
  const stop = c.keys[4].t;
  let maxOut = 0;
  let minOut = Infinity;
  while (r.time < c.end + 1.5) {
    r.lineHand = lineHandAt(r.time - stop);
    step(r, 1 / 60, at);
    maxOut = Math.max(maxOut, lineOutOf(r));
    minOut = Math.min(minOut, lineOutOf(r));
  }
  const out = lineOutOf(r);
  const straight = (r.x[r.n - 1] - r.x[r.tip]) / (out + r.o.leader);
  return { r, out, maxOut, minOut, flyX: r.x[r.n - 1], straight };
}

test('hold (old overhead cast): the line out does not change through a whole cast', () => {
  const held = castWith(() => 'hold');
  assert.ok(held.maxOut - held.minOut < 1e-9, `${held.minOut} .. ${held.maxOut}`);
});

test('shoot (old overhead cast): letting go just after the forward stop shoots line and lands the fly farther', () => {
  const held = castWith(() => 'hold');
  const shot = castWith((dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold'));
  assert.ok(shot.out - held.out > 0.8, `shot ${(shot.out - held.out).toFixed(2)} m`);
  assert.ok(shot.flyX > held.flyX + 0.5, `fly ${held.flyX.toFixed(2)} -> ${shot.flyX.toFixed(2)} m`);
  assert.ok(shot.straight > 0.85, `turned over ${shot.straight.toFixed(2)}`);
  for (let i = 0; i < shot.r.n; i++) assert.ok(Number.isFinite(shot.r.x[i]));
});
