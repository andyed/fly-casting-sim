// The standard cast (src/standard.js): the clean reference stroke the demo,
// the essay's live figures and scripts/figures.mjs all cast. The old keyframed
// cast keeps its own tests in tests/cast.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRig, layOut, step, findLoop, speed, lineOutOf } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { casterCast, REFERENCE_LEVEL_CONTINUOUS as REFERENCE_LEVEL, REFERENCE_HIGH_BACK_CONTINUOUS as REFERENCE_HIGH_BACK } from '../src/caster.js';
import { runCaster } from '../src/caster-run.js';
import { standardCast, standardStart, standardOptions, standardKind, standardVersion, oldCast, FALLBACK_BELOW, STANDARD_LENGTHS, STANDARD_PLAN } from '../src/standard.js';

// One cast the way every caller runs it: lay the line out from the cast's
// start pose, 90 settling frames, then the stroke at 1/60 s frames.
function run(lineOut, { power = 1, pauseAdd = 0, lineHandAt = () => 'hold', make = standardCast } = {}) {
  const r = makeRig({ lineOut });
  const start = make(0, r.o.hand, { lineOut }).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => start);
  const c = make(r.time + 0.05, r.o.hand, { lineOut: lineOutOf(r), power, pauseAdd });
  const stop = c.stops.fwd;
  let minFlyX = Infinity;
  let peakFly = 0;
  let finite = true;
  const loop = [];
  while (r.time < c.end + 1.5 || (r.y[r.n - 1] >= 0.05 && r.time < c.end + 4.5)) {
    r.lineHand = lineHandAt(r.time - stop);
    step(r, 1 / 60, c.at);
    for (let i = 0; i < r.n; i++) if (!Number.isFinite(r.x[i]) || !Number.isFinite(r.y[i])) finite = false;
    minFlyX = Math.min(minFlyX, r.x[r.n - 1]);
    if (r.time > stop - 0.4 && r.time < stop + 1.2) peakFly = Math.max(peakFly, speed(r, r.n - 1));
    if (r.time > stop && r.time < stop + 1.2) {
      const L = findLoop(r, 1);
      if (L > 0) loop.push(L);
    }
  }
  const n = r.n;
  const out = lineOutOf(r);
  // The leader at rest: its butt-to-fly reach over its length.
  let lb = n - 1;
  let ll = 0;
  while (lb > r.tip && r.lc[lb - 1] <= 1e-9) { lb--; ll += r.segLen[lb]; }
  return {
    kind: c.kind, finite, minFlyX, peakFly, loop, out,
    flyX: r.x[n - 1], flyY: r.y[n - 1],
    layout: (r.x[n - 1] - r.x[r.tip]) / (out + r.o.leader),
    leader: (r.x[n - 1] - r.x[lb]) / ll,
  };
}

const FAMILY15 = [];
for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY15.push([power, pauseAdd]);

test('standard cast at 9 m is the level stroke, with power as a multiplier and the pause as an offset', () => {
  const hand = { x: 0, y: 1.3 };
  const a = standardCast(1, hand, { lineOut: 9 });
  const b = casterCast(1, hand, REFERENCE_LEVEL[9]);
  assert.equal(a.kind, 'reference');
  assert.equal(a.id, 'cast-5-level');
  assert.equal(a.end, b.end);
  assert.deepEqual(a.stops, b.stops);
  for (let t = 0.9; t < a.end + 0.2; t += 0.013) assert.deepEqual(a.at(t), b.at(t));
  // The family's perturbations.
  const o = standardOptions(9, { power: 1.15, pauseAdd: 0.08 });
  assert.ok(Math.abs(o.power - REFERENCE_LEVEL[9].power * 1.15) < 1e-12);
  const c = standardCast(1, hand, { lineOut: 9, power: 1.15, pauseAdd: 0.08 });
  assert.ok(Math.abs(c.stroke.pause - (REFERENCE_LEVEL[9].pause + 0.08)) < 1e-12);
  assert.ok(c.stroke.fwdTime < a.stroke.fwdTime, 'more power is a shorter stroke');
  // Keys read like overheadCast's, and the stops are named.
  assert.equal(a.keys[4].t, a.stops.fwd);
  assert.equal(a.keys[2].t, a.stops.back);
  // The start pose puts the rod tip at the water.
  const s = standardStart(hand, 9);
  assert.deepEqual(s, a.start);
  assert.ok(s.y + 2.74 * Math.sin(s.a) < 0.2, 'tip near the water');
});

test('standard cast: the line goes back, a loop runs out along it, it lays out straight and the leader turns over', () => {
  const c = run(9);
  assert.ok(c.finite, 'every node finite through the cast');
  assert.ok(c.minFlyX < -6, `back cast reached ${c.minFlyX.toFixed(1)} m`);
  assert.ok(c.peakFly > 15 && c.peakFly < 70, `fly speed peak ${c.peakFly.toFixed(1)} m/s`);
  // The loop travels toward the fly: its node index grows through the cast.
  assert.ok(c.loop.length > 20, `loop seen in ${c.loop.length} frames`);
  const q = Math.floor(c.loop.length / 4);
  const early = c.loop.slice(0, q).reduce((a, b) => a + b) / q;
  const late = c.loop.slice(-q).reduce((a, b) => a + b) / q;
  assert.ok(late > early + 20, `loop node ${early.toFixed(0)} -> ${late.toFixed(0)}`);
  assert.ok(c.flyY < 0.05, `fly height ${c.flyY.toFixed(2)}`);
  assert.ok(c.layout >= 0.9, `laid out ${c.layout.toFixed(2)} straight`);
  assert.ok(c.leader >= 0.9, `leader ${c.leader.toFixed(2)} turned over`);
});

// The level cast at 9 m, on all fifteen strokes of scripts/figures.mjs.
// Clearance is the lowest any part of the line, leader or fly more than 0.5 m
// behind the caster gets (src/caster-run.js): from the back stop to the
// forward stop, and after the stop while the fly leg comes through. Measured
// (casts/cast-5-level/9m.json): clearance 1.94 to 2.85 m and 1.07 to 1.58 m,
// back cast launched 12.5 to 13.6 degrees up, 12 to 16 degrees off a straight
// line with the forward cast, tail 0 to 8 cm, layout 0.94, tip 21.5 to 22.6 m/s
// at rod-straight, peak rotation 293 to 333 deg/s, half cycle 1.22 to 1.43 s.
test('standard cast at 9 m, all fifteen strokes: back cast level and clear of the water, forward loop clean', () => {
  for (const [power, pauseAdd] of FAMILY15) {
    const m = runCaster(standardOptions(9, { power, pauseAdd }));
    const label = `power x${power}, pause ${pauseAdd}`;
    assert.ok(m.backClear >= 1.0 && m.backClearAfterStop >= 1.0, `${label}: clearance ${m.backClear.toFixed(2)} m before the stop, ${m.backClearAfterStop.toFixed(2)} m after`);
    assert.ok(m.backFlyLegDeg >= 0 && m.backFlyLegDeg <= 20, `${label}: back cast launched ${m.backFlyLegDeg.toFixed(1)} degrees up`);
    assert.ok(m.backApexDeg >= 0 && m.backApexDeg <= 20, `${label}: tip to loop front ${m.backApexDeg.toFixed(1)} degrees`);
    assert.ok(m.fwdFlyLegDeg >= -10 && m.fwdFlyLegDeg <= 5, `${label}: forward cast launched ${m.fwdFlyLegDeg.toFixed(1)} degrees`);
    assert.ok(Math.abs(m.oppositeDeg) <= 18, `${label}: ${m.oppositeDeg.toFixed(1)} degrees off a straight line`);
    assert.ok(m.backUnrollAtPower >= 0.95, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled when the power comes on`);
    assert.ok(m.tailEarlyCm < 12, `${label}: tail ${m.tailEarlyCm.toFixed(1)} cm`);
    assert.ok(m.tipDipCm < 14 && m.loopCm < 120, `${label}: tip dip ${m.tipDipCm.toFixed(1)} cm, loop ${m.loopCm.toFixed(0)} cm`);
    assert.ok(m.layout >= 0.9 && m.leaderLayout >= 0.9 && m.flyDown === 1, `${label}: laid out ${m.layout.toFixed(2)}, leader ${m.leaderLayout.toFixed(2)}`);
    assert.ok(m.tipSpeedAtRsp >= 20.5 && m.tipSpeedAtRsp <= 26, `${label}: tip ${m.tipSpeedAtRsp.toFixed(1)} m/s at rod-straight`);
    assert.ok(m.rotPeak < 410, `${label}: peak rotation ${m.rotPeak.toFixed(0)} deg/s`);
  }
});

test('standard cast is deterministic: two runs from scratch give the same landing and the same peak fly speed', () => {
  const a = run(9);
  const b = run(9);
  assert.equal(a.flyX, b.flyX);
  assert.equal(a.peakFly, b.peakFly);
  assert.equal(a.minFlyX, b.minFlyX);
});

test('line length: which version plays where, presets at their own lengths, interpolation between', () => {
  assert.deepEqual(STANDARD_LENGTHS, [5.25, 6, 6.75, 7.5, 8.25, 8.625, 9, 9.75, 10.5]);
  assert.deepEqual(STANDARD_PLAN.map((r) => [r.below, r.id]), [[FALLBACK_BELOW, 'cast-0-scripted'], [10.500001, 'cast-5-level'], [Infinity, 'cast-6-high-back']]);
  for (const [L, id] of [[3, 'cast-0-scripted'], [5.25, 'cast-5-level'], [6, 'cast-5-level'], [9, 'cast-5-level'], [10.5, 'cast-5-level'], [10.6, 'cast-6-high-back'], [12, 'cast-6-high-back'], [18, 'cast-6-high-back']]) {
    assert.equal(standardVersion(L), id, `${L} m`);
  }
  for (const L of STANDARD_LENGTHS) {
    const o = standardOptions(L);
    for (const [k, v] of Object.entries(REFERENCE_LEVEL[L])) assert.equal(o[k], v, `${k} at ${L} m`);
  }
  const mid = standardOptions(7.125);
  assert.ok(Math.abs(mid.pause - (REFERENCE_LEVEL[6.75].pause + REFERENCE_LEVEL[7.5].pause) / 2) < 1e-12);
  assert.ok(Math.abs(mid.travel - (REFERENCE_LEVEL[6.75].travel + REFERENCE_LEVEL[7.5].travel) / 2) < 1e-12);
  assert.equal(mid.lineOut, 7.125);
  // Past 10.5 m the high-back version takes over, its 12 m stroke as it is
  // from 12 m up.
  const low = standardOptions(5.625);
  assert.ok(Math.abs(low.pause - (REFERENCE_LEVEL[5.25].pause + REFERENCE_LEVEL[6].pause) / 2) < 1e-12);
  const far = standardOptions(11.25);
  assert.ok(Math.abs(far.pause - (REFERENCE_HIGH_BACK[10.5].pause + REFERENCE_HIGH_BACK[12].pause) / 2) < 1e-12);
  for (const L of [13, 15, 18]) {
    const o = standardOptions(L);
    assert.equal(o.pause, REFERENCE_HIGH_BACK[12].pause);
    assert.equal(o.lineOut, L);
  }
});

// The back cast stays up wherever the standard cast is a searched stroke.
// Worst of the fifteen strokes (scripts/backcast-search.mjs --check), lowest
// point behind the caster before the forward stop and after it: 5.25 m 2.01
// and 1.79 m, 6 m 2.59 and 1.69, 6.75 m 2.00 and 1.37, 7.5 m 1.98 and 1.35,
// 8.25 m 2.02 and 1.24, 9 m 1.95 and 1.05, 9.75 m 2.42 and 1.05, 10.5 m 2.85
// and 1.02, 11.25 m 3.49 and 1.12, 12 m 2.79 and 0.94.
test('standard cast keeps its back cast at least 0.9 m up, before and after the forward stop, from 5.25 to 12 m', () => {
  for (const L of [5.25, 6, 6.75, 7.5, 8.25, 9.75, 10.5, 11.25, 12]) {
    for (const [power, pauseAdd] of [[1, 0], [0.85, 0.08], [1.15, -0.08]]) {
      const m = runCaster(standardOptions(L, { power, pauseAdd }));
      const label = `${L} m, power x${power}, pause ${pauseAdd}`;
      assert.ok(m.backClear >= 1.5, `${label}: line behind ${m.backClear.toFixed(2)} m up before the forward stop`);
      assert.ok(m.backClearAfterStop >= 0.9, `${label}: fly leg ${m.backClearAfterStop.toFixed(2)} m up coming through`);
      assert.ok(m.backUnrollAtPower >= 0.85, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled when the power comes on`);
    }
  }
});

// Forward loop at the other lengths, plain stroke. Over the fifteen strokes
// the tail reaches 17 cm (7.5 and 8.25 m) on the strokes farthest from plain.
test('standard cast lays out and turns the leader over from 6 to 12 m, with at most a small tail', () => {
  for (const L of [6, 6.75, 7.5, 8.25, 9.75, 10.5, 11.25, 12]) {
    const m = runCaster(standardOptions(L));
    assert.ok(m.tailEarlyCm < 12, `${L} m: tail ${m.tailEarlyCm.toFixed(1)} cm`);
    assert.ok(m.layout >= 0.86 && m.flyDown === 1, `${L} m: laid out ${m.layout.toFixed(2)}`);
    assert.ok(m.leaderLayout >= 0.8, `${L} m: leader ${m.leaderLayout.toFixed(2)}`);
    assert.ok(m.tipDipCm < 14 && m.loopCm < 120, `${L} m: tip dip ${m.tipDipCm.toFixed(1)} cm, loop ${m.loopCm.toFixed(0)} cm`);
  }
});

// Off the plain stroke: the worst of the fifteen strokes at every length the
// level cast has a preset for, and at 8.25 m, which is interpolated. Measured
// leader turnover and layout, worst of fifteen: 6 m 0.93 and 0.85, 6.75 m 0.94
// and 0.88, 7.5 m 1.00 and 0.91, 8.25 m 1.00 and 0.93, 9 m 1.00 and 0.94,
// 10.5 m 0.87 and 0.92. At 6 m the line and leader are too short to lay out
// 0.88 straight on any stroke (0.85 to 0.87).
// The pickup is one motion at every preset length, on all fifteen strokes.
// From the lift's end to the back stroke's fastest rotation: the butt's
// rotation never falls below the rate the lift ended on, the tip's speed
// never falls back more than 0.3 m/s from a value it had reached, and the
// tip's path does not turn back on its own curve by more than 16 degrees.
// Measured (casts/cast-5-level): rotation dip 0 everywhere; tip speed dip at
// most 0.27 m/s (6 m); tip-path wiggle at most 15 degrees (9 m), under 8
// elsewhere. cast-4-level, for scale: 95 to 119 deg/s, 2.4 to 6.9 m/s and up
// to 110 degrees.
test('standard cast, all fifteen strokes at every preset length: the pickup is one continuous motion', () => {
  for (const L of STANDARD_LENGTHS) {
    for (const [power, pauseAdd] of FAMILY15) {
      const c = casterCast(1, { x: 0, y: 1.3 }, standardOptions(L, { power, pauseAdd }));
      const rate = (t) => (c.at(t + 1e-4).a - c.at(t - 1e-4).a) / 2e-4;
      const label = `${L} m, power x${power}, pause ${pauseAdd}`;
      // Rotation: continuous through the join, and never slower before the peak.
      const v0 = rate(c.stops.liftEnd - 3e-4);
      assert.ok(Math.abs(rate(c.stops.liftEnd + 3e-4) - v0) < 0.02 * v0 + 1e-3, `${label}: rotation rate jumps at the join`);
      let tPk = c.stops.liftEnd, wPk = -Infinity;
      for (let t = c.stops.liftEnd; t <= c.stops.back; t += 1 / 960) { const w = rate(t); if (w > wPk) { wPk = w; tPk = t; } }
      for (let t = c.stops.liftEnd + 3e-4; t <= tPk; t += 1 / 960) assert.ok(rate(t) >= v0 - 1e-3 * v0 - 1e-6, `${label}: rotation falls below the lift's rate at ${(t - c.stops.liftEnd).toFixed(3)} s`);
      // Hand velocity: continuous through the join.
      const hv = (t) => [(c.at(t + 1e-4).x - c.at(t - 1e-4).x) / 2e-4, (c.at(t + 1e-4).y - c.at(t - 1e-4).y) / 2e-4];
      const [ax, ay] = hv(c.stops.liftEnd - 3e-4), [bx, by] = hv(c.stops.liftEnd + 3e-4);
      assert.ok(Math.hypot(bx - ax, by - ay) < 0.05, `${label}: hand velocity jumps at the join`);
    }
    for (const [power, pauseAdd] of FAMILY15) {
      const m = runCaster(standardOptions(L, { power, pauseAdd }));
      const label = `${L} m, power x${power}, pause ${pauseAdd}`;
      assert.ok(m.pickupRotDip <= 0.5, `${label}: rotation dips ${m.pickupRotDip.toFixed(1)} deg/s in the pickup`);
      assert.ok(m.pickupTipDip <= 0.3, `${label}: tip speed falls back ${m.pickupTipDip.toFixed(2)} m/s in the pickup`);
      assert.ok(m.pickupTipWiggleDeg <= 16, `${label}: tip path wiggles ${m.pickupTipWiggleDeg.toFixed(1)} degrees in the pickup`);
    }
  }
});

test('standard cast, all fifteen strokes at every preset length: the leader turns over and the line lays out', () => {
  for (const L of STANDARD_LENGTHS) {
    let leader = Infinity;
    let layout = Infinity;
    for (const [power, pauseAdd] of FAMILY15) {
      const m = runCaster(standardOptions(L, { power, pauseAdd }));
      assert.equal(m.flyDown, 1, `${L} m, power x${power}, pause ${pauseAdd}: the fly lands`);
      leader = Math.min(leader, m.leaderLayout);
      layout = Math.min(layout, m.layout);
    }
    assert.ok(leader >= 0.85, `${L} m: leader ${leader.toFixed(2)} turned over on the worst stroke`);
    assert.ok(layout >= (L < 6.75 ? 0.84 : 0.88), `${L} m: laid out ${layout.toFixed(2)} on the worst stroke`);
  }
});

test('short line: below the shortest useful preset the standard cast is the old overhead cast, to the bit', () => {
  assert.equal(standardKind(FALLBACK_BELOW), 'reference');
  assert.equal(standardKind(FALLBACK_BELOW - 0.01), 'old');
  assert.equal(standardOptions(3), null);
  const hand = { x: 0, y: 1.3 };
  const a = standardCast(1.55, hand, { lineOut: 3, power: 1.08, pauseAdd: -0.08 });
  const b = overheadCast(1.55, { ...hand, a: 0.26 }, { lineOut: 3, power: 1.08, pauseAdd: -0.08 });
  assert.equal(a.kind, 'old');
  assert.equal(a.end, b.end);
  assert.equal(a.stops.fwd, b.keys[4].t);
  for (let t = 1.5; t < a.end + 0.2; t += 0.011) assert.deepEqual(a.at(t), b.at(t));
  // The start is the rig's own rest pose, so laying out from it changes nothing.
  const r = makeRig({ lineOut: 3 });
  assert.deepEqual(a.start, { ...r.hand });
  // oldCast is the same thing at any length.
  const o = oldCast(0.5, hand, { lineOut: 9 });
  const p = overheadCast(0.5, { ...hand, a: 0.26 }, { lineOut: 9 });
  for (let t = 0.4; t < o.end + 0.2; t += 0.011) assert.deepEqual(o.at(t), p.at(t));
});

test('every line length the sim accepts runs: 3 to 18 m, finite', () => {
  for (const L of [3, 5.25, 15, 18]) {
    const s = run(L);
    assert.ok(s.finite && Number.isFinite(s.flyX), `${L} m ran`);
  }
  // Up to its presets' reach the standard cast lays out no worse than the scripted one.
  for (const L of [3, 5.25]) {
    const s = run(L);
    const o = run(L, { make: oldCast });
    assert.ok(s.layout >= o.layout - 0.02, `${L} m: laid out ${s.layout.toFixed(2)}, old cast ${o.layout.toFixed(2)}`);
  }
});

test('demo shoot: letting go 0.1 to 0.3 s after the standard cast\'s forward stop shoots line and still turns the leader over', () => {
  const held = run(9);
  const shot = run(9, { lineHandAt: (dt) => (dt > 0.1 && dt < 0.3 ? 'shoot' : 'hold') });
  assert.ok(Math.abs(held.out - 9) < 1e-6, 'held line stays at 9 m');
  assert.ok(shot.out - held.out > 0.2, `shot ${(shot.out - held.out).toFixed(2)} m`);
  assert.ok(shot.flyX > held.flyX + 0.2, `fly ${held.flyX.toFixed(2)} -> ${shot.flyX.toFixed(2)} m`);
  assert.ok(shot.layout >= 0.9, `laid out ${shot.layout.toFixed(2)}`);
  assert.ok(shot.leader >= 0.9, `leader ${shot.leader.toFixed(2)} turned over`);
});

test('essay/figures.json is the standard cast: its base cast comes out the same here', () => {
  const F = JSON.parse(readFileSync(new URL('../essay/figures.json', import.meta.url), 'utf8'));
  assert.equal(F.cast.name, 'standard');
  // As scripts/figures.mjs runs it: to the end of the cast plus 1.5 s, no longer.
  const r = makeRig({});
  const start = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => start);
  const c = standardCast(r.time + 0.05, r.o.hand, { lineOut: lineOutOf(r) });
  while (r.time < c.end + 1.5) step(r, 1 / 60, c.at);
  assert.equal(Number((r.x[r.n - 1] - r.x[r.tip]).toFixed(2)), F.base.past);
  assert.equal(Number(r.x[r.n - 1].toFixed(2)), F.base.flyX);
  assert.equal(Number(lineOutOf(r).toFixed(2)), F.base.out);
});
