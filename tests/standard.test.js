// The standard cast (src/standard.js): the clean reference stroke the demo,
// the essay's live figures and scripts/figures.mjs all cast. The old keyframed
// cast keeps its own tests in tests/cast.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRig, layOut, step, findLoop, speed, lineOutOf } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { casterCast, REFERENCE } from '../src/caster.js';
import { runCaster } from '../src/caster-run.js';
import { standardCast, standardStart, standardOptions, standardKind, oldCast, FALLBACK_BELOW, STANDARD_LENGTHS } from '../src/standard.js';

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

// Clean, by the fault gallery's measures (src/caster-run.js): the back cast
// turned over before the power comes on, the fly leg never below the rod leg,
// a tip path that dips a few centimetres at most, the line laid out straight
// and the leader turned over.
function assertClean(m, label, { layout = 0.9, loop = 115, tail = 5 } = {}) {
  assert.ok(m.backUnrollAtPower >= 0.95, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled when the power comes on`);
  assert.ok(m.tailEarlyCm < tail, `${label}: fly leg ${m.tailEarlyCm.toFixed(1)} cm below the rod leg`);
  assert.ok(m.tipDipCm < 9, `${label}: tip path dips ${m.tipDipCm.toFixed(1)} cm in the power stroke`);
  assert.ok(m.loopCm < loop, `${label}: loop ${m.loopCm.toFixed(0)} cm`);
  assert.ok(m.layout >= layout && m.flyDown === 1, `${label}: laid out ${m.layout.toFixed(2)}`);
  assert.ok(m.leaderLayout >= 0.75, `${label}: leader ${m.leaderLayout.toFixed(2)} turned over`);
}

test('standard cast at 9 m is the reference stroke, with power as a multiplier and the pause as an offset', () => {
  const hand = { x: 0, y: 1.3 };
  const a = standardCast(1, hand, { lineOut: 9 });
  const b = casterCast(1, hand, REFERENCE[9]);
  assert.equal(a.kind, 'reference');
  assert.equal(a.end, b.end);
  assert.deepEqual(a.stops, b.stops);
  for (let t = 0.9; t < a.end + 0.2; t += 0.013) assert.deepEqual(a.at(t), b.at(t));
  // The family's perturbations.
  const o = standardOptions(9, { power: 1.15, pauseAdd: 0.08 });
  assert.ok(Math.abs(o.power - REFERENCE[9].power * 1.15) < 1e-12);
  const c = standardCast(1, hand, { lineOut: 9, power: 1.15, pauseAdd: 0.08 });
  assert.ok(Math.abs(c.stroke.pause - (REFERENCE[9].pause + 0.08)) < 1e-12);
  // Less power is a longer stroke. (More power at 9 m runs into the caster's
  // rotation limit, which stretches the stroke back out: up to 1.12 times.)
  const w = standardCast(1, hand, { lineOut: 9, power: 0.85 });
  assert.ok(w.stroke.fwdTime > a.stroke.fwdTime, 'less power is a longer stroke');
  assert.ok(c.stroke.fwdTime <= a.stroke.fwdTime + 1e-9, 'more power is never a longer one');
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

test('standard cast is clean at 9 m: no tail, a near-straight tip path, across weak and early to strong and late', () => {
  for (const [power, pauseAdd] of [[1, 0], [0.85, -0.08], [1.15, 0.08]]) {
    const m = runCaster(standardOptions(9, { power, pauseAdd }));
    assertClean(m, `9 m, power x${power}, pause ${pauseAdd}`);
    assert.ok(m.tailCm < 5, `tail drop ${m.tailCm.toFixed(1)} cm`);
  }
});

// The back cast stays up. Clearance is the lowest any part of the line, leader
// or fly more than 0.5 m behind the caster gets (src/caster-run.js): from the
// back stop to the forward stop, and after the stop while the fly leg is still
// coming through. The first presets' fly touched the water in that last
// stretch on 6 of these 15 strokes. Measured with these presets at 9 m: 3.94
// to 4.09 m up to the stop and 2.02 to 2.42 m after it, with no tail, a loop
// of 70 to 86 cm and layout 0.92 to 0.94 on all fifteen.
test('standard cast keeps its back cast up at 9 m: nothing behind the caster comes below 2 m on any of the fifteen strokes', () => {
  for (const power of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) {
    const m = runCaster(standardOptions(9, { power, pauseAdd }));
    const label = `power x${power}, pause ${pauseAdd}`;
    assert.ok(m.backClear >= 3.5, `${label}: line behind ${m.backClear.toFixed(2)} m up before the forward stop`);
    assert.ok(m.backClearAfterStop >= 1.9, `${label}: fly leg ${m.backClearAfterStop.toFixed(2)} m up coming through`);
    assert.ok(m.backUnrollAtPower >= 0.95, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled when the power comes on`);
    assert.ok(m.tailEarlyCm < 5, `${label}: tail ${m.tailEarlyCm.toFixed(1)} cm`);
    assert.ok(m.layout >= 0.9 && m.leaderLayout >= 0.85, `${label}: laid out ${m.layout.toFixed(2)}, leader ${m.leaderLayout.toFixed(2)}`);
    assert.ok(m.halfCycle > 1.0 && m.halfCycle < 1.3, `${label}: half cycle ${m.halfCycle.toFixed(2)} s`);
  }
});

test('standard cast is deterministic: two runs from scratch give the same landing and the same peak fly speed', () => {
  const a = run(9);
  const b = run(9);
  assert.equal(a.flyX, b.flyX);
  assert.equal(a.peakFly, b.peakFly);
  assert.equal(a.minFlyX, b.minFlyX);
});

test('line length: presets at their own lengths, interpolation between, the 12 m stroke beyond', () => {
  assert.deepEqual(STANDARD_LENGTHS, [6, 6.75, 7.5, 9, 10.5, 12]);
  for (const L of STANDARD_LENGTHS) {
    const o = standardOptions(L);
    for (const [k, v] of Object.entries(REFERENCE[L])) assert.equal(o[k], v, `${k} at ${L} m`);
  }
  const mid = standardOptions(8.25);
  assert.ok(Math.abs(mid.pause - (REFERENCE[7.5].pause + REFERENCE[9].pause) / 2) < 1e-12);
  assert.ok(Math.abs(mid.travel - (REFERENCE[7.5].travel + REFERENCE[9].travel) / 2) < 1e-12);
  assert.equal(mid.lineOut, 8.25);
  for (const L of [13, 15, 18]) {
    const o = standardOptions(L);
    assert.equal(o.pause, REFERENCE[12].pause);
    assert.equal(o.power, REFERENCE[12].power);
    assert.equal(o.lineOut, L);
  }
});

// Measured over the fifteen strokes (scripts/backcast-search.mjs --check): at
// 7.5 m layout 0.89 to 0.92 and tail 0 to 9.9 cm; at 10.5 m layout 0.92 to
// 0.95, leader 0.86 to 1.00 and no tail. At 10.5 m the back cast is 0.90 to
// 1.00 unrolled when the power comes on: with more line than that turned over
// first, the fly leg comes through too low behind the caster.
test('standard cast stays clean at 7.5 and 10.5 m of line', () => {
  const clean = (m, label) => {
    assert.ok(m.tailEarlyCm < 12, `${label}: fly leg ${m.tailEarlyCm.toFixed(1)} cm below the rod leg`);
    assert.ok(m.tipDipCm < 9, `${label}: tip path dips ${m.tipDipCm.toFixed(1)} cm`);
    assert.ok(m.loopCm < 115, `${label}: loop ${m.loopCm.toFixed(0)} cm`);
    assert.ok(m.layout >= 0.88 && m.flyDown === 1, `${label}: laid out ${m.layout.toFixed(2)}`);
    assert.ok(m.leaderLayout >= 0.8, `${label}: leader ${m.leaderLayout.toFixed(2)}`);
    assert.ok(m.backUnrollAtPower >= 0.85, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled`);
  };
  for (const L of [7.5, 10.5]) {
    clean(runCaster(standardOptions(L)), `${L} m`);
    clean(runCaster(standardOptions(L, { power: 0.85, pauseAdd: -0.08 })), `${L} m, weak and early`);
    clean(runCaster(standardOptions(L, { power: 1.15, pauseAdd: 0.08 })), `${L} m, strong and late`);
  }
});

// The back cast stays up at every preset and between them. Measured over the
// fifteen strokes, lowest point behind the caster up to the forward stop and
// after it: 6 m 2.49 and 2.03 m, 6.75 m 3.34 and 2.06, 7.5 m 3.55 and 2.15,
// 9 m 3.95 and 2.02, 10.5 m 3.42 and 1.01, 12 m 2.82 and 1.00; half way
// between presets no lower than 1.17 m after the stop. From 10.5 m up the 2 m
// wanted after the stop could not be had with a cast that also turns over and
// lays out, so those presets were searched for 1 m there.
test('standard cast keeps its back cast up at every preset and half way between them', () => {
  for (const L of [6, 6.75, 7.5, 8.25, 9.75, 10.5, 11.25, 12]) {
    for (const [power, pauseAdd] of [[1, 0], [0.85, 0.08]]) {
      const m = runCaster(standardOptions(L, { power, pauseAdd }));
      const label = `${L} m, power x${power}, pause ${pauseAdd}`;
      assert.ok(m.backClear >= 2.3, `${label}: line behind ${m.backClear.toFixed(2)} m up before the forward stop`);
      assert.ok(m.backClearAfterStop >= (L > 9 ? 0.9 : 1.9), `${label}: fly leg ${m.backClearAfterStop.toFixed(2)} m up coming through`);
    }
  }
});

// Between presets the stroke is interpolated, and is a little less clean than
// at a preset. Measured over the fifteen strokes: 8.25 m layout 0.83 to 0.93
// with the leader down to 0.60 on one stroke and tail up to 5.9 cm; 9.75 m
// layout 0.92 to 0.95; 11.25 m layout 0.95 to 0.96; no tail at the last two.
test('standard cast between presets: laid out at least 0.85 half way between each pair, with at most a small tail', () => {
  for (const L of [8.25, 9.75, 11.25]) {
    const m = runCaster(standardOptions(L));
    assert.ok(m.backUnrollAtPower >= 0.85, `${L} m: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled`);
    assert.ok(m.tailCm < 8, `${L} m: tail ${m.tailCm.toFixed(1)} cm`);
    assert.ok(m.layout >= 0.85 && m.flyDown === 1, `${L} m: laid out ${m.layout.toFixed(2)}`);
    assert.ok(m.leaderLayout >= 0.75, `${L} m: leader ${m.leaderLayout.toFixed(2)}`);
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

test('every line length the sim accepts runs: 3 to 18 m, finite, and no worse laid out than the old cast', () => {
  for (const L of [3, 5.25, 15, 18]) {
    const s = run(L);
    const o = run(L, { make: oldCast });
    assert.ok(s.finite && Number.isFinite(s.flyX), `${L} m ran`);
    assert.ok(s.layout >= o.layout - 0.02, `${L} m: laid out ${s.layout.toFixed(2)}, old cast ${o.layout.toFixed(2)}`);
  }
});

test('demo shoot: letting go 0.1 to 0.4 s after the standard cast\'s forward stop shoots line and still turns the leader over', () => {
  const held = run(9);
  const shot = run(9, { lineHandAt: (dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold') });
  assert.ok(Math.abs(held.out - 9) < 1e-6, 'held line stays at 9 m');
  assert.ok(shot.out - held.out > 0.2, `shot ${(shot.out - held.out).toFixed(2)} m`);
  assert.ok(shot.flyX > held.flyX + 0.2, `fly ${held.flyX.toFixed(2)} -> ${shot.flyX.toFixed(2)} m`);
  assert.ok(shot.layout >= 0.9, `laid out ${shot.layout.toFixed(2)}`);
  assert.ok(shot.leader >= 0.85, `leader ${shot.leader.toFixed(2)} turned over`);
});

// essay/figures.json was generated with the first presets (REFERENCE_V1). It
// has to be regenerated (node scripts/figures.mjs) now that the standard cast
// is the one that keeps its back cast up; until then this is a known gap.
test('essay/figures.json is the standard cast: its base cast comes out the same here', { todo: 'regenerate essay/figures.json with the back-cast-height presets' }, () => {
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
