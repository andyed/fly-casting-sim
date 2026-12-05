import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, layOut, step, speed, lineOutOf } from '../src/rodline.js';
import { casterCast, scaleForLine, strokeProgress, clockToDeg, CASTER_DEFAULTS, HUMAN_LIMITS, KYTE_MORAN, REFERENCE_V1 as REFERENCE, REFERENCE_LEVEL } from '../src/caster.js';
import { runCaster } from '../src/caster-run.js';

const HAND = { x: 0, y: 1.3 };
const deg = (r) => (r * 180) / Math.PI;
// Velocity of the grip by central difference, in deg/s and m/s.
function vel(c, t, h = 1e-4) {
  const p = c.at(t + h);
  const q = c.at(t - h);
  return { a: deg(p.a - q.a) / (2 * h), x: (p.x - q.x) / (2 * h), y: (p.y - q.y) / (2 * h) };
}

test('clock face: 12 is vertical, 1 o\'clock is behind, 9 is level in front', () => {
  assert.equal(clockToDeg(12), 90);
  assert.equal(clockToDeg(1), 120);
  assert.equal(clockToDeg(11), 60);
  assert.equal(clockToDeg(9), 0);
  assert.equal(clockToDeg(10.5), 45);
});

test('stroke progress: runs 0 to 1, stops at the end, peaks where asked', () => {
  for (const peak of [0.5, 0.65, 0.8]) {
    assert.equal(strokeProgress(0, peak), 0);
    assert.ok(Math.abs(strokeProgress(1, peak) - 1) < 1e-12);
    let best = 0;
    let at = 0;
    for (let u = 0.005; u < 1; u += 0.005) {
      const v = strokeProgress(u + 0.001, peak) - strokeProgress(u - 0.001, peak);
      assert.ok(v >= 0, `monotonic at ${u}`);
      if (v > best) { best = v; at = u; }
    }
    assert.ok(Math.abs(at - peak) < 0.02, `peak at ${at}, asked ${peak}`);
    assert.ok(strokeProgress(1, peak) - strokeProgress(0.999, peak) < 1e-4, 'stops');
  }
  // A speed carried in: starts at that speed, still ends at 1.
  const c = 0.5;
  assert.ok(Math.abs(strokeProgress(1, 0.75, c) - 1) < 1e-12);
  assert.ok(Math.abs(strokeProgress(1e-4, 0.75, c) / 1e-4 - c) < 1e-3);
});

test('pickup: starts with the tip at the water and runs into the back cast with no stop', () => {
  const c = casterCast(1, HAND);
  const s = c.start;
  const tipY = s.y + CASTER_DEFAULTS.rodLength * Math.sin(s.a);
  assert.ok(Math.abs(tipY - CASTER_DEFAULTS.tipClear) < 1e-9, `tip ${tipY.toFixed(3)} m above the water`);
  assert.deepEqual(c.at(0), s, 'holds the start before t0');
  // Velocity is continuous across the join, in all three channels.
  const tj = c.stops.liftEnd;
  const before = vel(c, tj - 2e-4);
  const after = vel(c, tj + 2e-4);
  assert.ok(before.a > 50, `still turning at the join: ${before.a.toFixed(0)} deg/s`);
  assert.ok(Math.abs(after.a - before.a) < 0.03 * before.a, `rotation ${before.a.toFixed(1)} -> ${after.a.toFixed(1)} deg/s`);
  assert.ok(Math.abs(after.x - before.x) < 0.03 && Math.abs(after.y - before.y) < 0.03, 'hand velocity');
  // No hitch: from the middle of the lift to the back cast's fastest rotation
  // the rod never turns slower than it did in the middle of the lift.
  const tMid = (c.stops.lift + c.stops.liftEnd) / 2;
  let tPeak = tj;
  let peak = 0;
  for (let t = tj; t < c.stops.back; t += 0.001) { const w = vel(c, t).a; if (w > peak) { peak = w; tPeak = t; } }
  const wMid = vel(c, tMid).a;
  for (let t = tMid; t < tPeak; t += 0.001) assert.ok(vel(c, t).a >= wMid - 0.5, `slows to ${vel(c, t).a.toFixed(0)} deg/s at ${t.toFixed(3)}`);
  // Ask for the stop and it is there.
  const st = casterCast(1, HAND, { liftStop: true });
  assert.ok(Math.abs(vel(st, st.stops.liftEnd - 2e-4).a) < 2);
});

test('stops are stops, and positions are continuous through the whole cast', () => {
  const c = casterCast(0, HAND);
  for (const t of [c.stops.back, c.stops.fwd]) {
    const v = vel(c, t - 2e-4);
    assert.ok(Math.abs(v.a) < 5 && Math.hypot(v.x, v.y) < 0.02, `at ${t.toFixed(2)}: ${v.a.toFixed(1)} deg/s`);
  }
  assert.ok(Math.abs(deg(c.at(c.stops.back).a) - CASTER_DEFAULTS.back) < 1e-6);
  assert.ok(Math.abs(deg(c.at(c.stops.fwd).a) - CASTER_DEFAULTS.fwd) < 1e-6);
  let prev = c.at(0);
  for (let t = 0.0005; t < c.end + 0.1; t += 0.0005) {
    const p = c.at(t);
    assert.ok(Math.abs(p.a - prev.a) < 0.01 && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.005, `jump at ${t.toFixed(4)}`);
    prev = p;
  }
  // The keys read like overheadCast's.
  assert.equal(c.keys.length, 6);
  assert.equal(c.keys[2].t, c.stops.back);
  assert.equal(c.keys[3].t, c.stops.fwdStart);
  assert.equal(c.keys[4].t, c.stops.fwd);
  assert.equal(c.keys[5].t, c.end);
});

test('rotation has its own timing: it comes late against the hand\'s travel', () => {
  const half = (c, pick) => {
    const a = pick(c.at(c.stops.fwdStart));
    const b = pick(c.at(c.stops.fwd));
    for (let t = c.stops.fwdStart; t < c.stops.fwd; t += 0.0005) if ((pick(c.at(t)) - a) / (b - a) >= 0.5) return (t - c.stops.fwdStart) / (c.stops.fwd - c.stops.fwdStart);
    return 1;
  };
  const c = casterCast(0, HAND);
  const rot = half(c, (p) => p.a);
  const trav = half(c, (p) => p.x);
  assert.ok(Math.abs(trav - 0.5) < 0.01, `hand half way at ${trav.toFixed(2)}`);
  assert.ok(rot > trav + 0.15, `rotation half way at ${rot.toFixed(2)}`);
  // Nothing turns before the delay is up.
  const d = casterCast(0, HAND, { rotationDelay: 0.3 });
  const t = d.stops.fwdStart + 0.29 * (d.stops.fwd - d.stops.fwdStart);
  assert.ok(Math.abs(d.at(t).a - d.at(d.stops.fwdStart).a) < 1e-9);
  assert.ok(d.at(t).x > d.at(d.stops.fwdStart).x + 0.02, 'while the hand has moved');
  assert.ok(half(d, (p) => p.a) > rot);
});

test('scaling: travel-led, arc-led and the blend', () => {
  const ref = scaleForLine(9);
  assert.equal(ref.travel, CASTER_DEFAULTS.travel);
  assert.equal(ref.arc, CASTER_DEFAULTS.back - CASTER_DEFAULTS.fwd);
  const t = scaleForLine(18, { scaling: 'travel' });
  assert.ok(Math.abs(t.travel - 2 * ref.travel) < 1e-12 && t.arc === ref.arc);
  const a = scaleForLine(18, { scaling: 'arc' });
  // Kyte & Moran: 78° to 133° between 35 ft and 90 ft.
  const slope = (KYTE_MORAN.arcLong - KYTE_MORAN.arcShort) / (KYTE_MORAN.castLong - KYTE_MORAN.castShort);
  assert.ok(Math.abs(slope - 3.28) < 0.01);
  assert.ok(a.travel === ref.travel && Math.abs(a.arc - (ref.arc + 9 * slope)) < 1e-9);
  assert.ok(Math.abs((a.back + a.fwd) / 2 - (ref.back + ref.fwd) / 2) < 1e-9, 'the arc widens about its middle');
  const b = scaleForLine(18, { scaling: 'blend' });
  assert.ok(Math.abs(b.travel - (t.travel + ref.travel) / 2) < 1e-12 && Math.abs(b.arc - (a.arc + ref.arc) / 2) < 1e-9);
  const n = scaleForLine(18, { scaling: 'none' });
  assert.deepEqual(n, ref);
  assert.equal(scaleForLine(40, { scaling: 'travel' }).travel, CASTER_DEFAULTS.maxTravel, 'an arm is only so long');
  // The cast uses them.
  const c = casterCast(0, HAND, { lineOut: 15, scaling: 'arc' });
  assert.ok(Math.abs(deg(c.at(c.stops.back).a) - deg(c.at(c.stops.fwd).a) - scaleForLine(15, { scaling: 'arc' }).arc) < 1e-6);
});

test('limits stretch time, never clip: the path is the same, slower', () => {
  const free = casterCast(0, HAND, { power: 3, limits: null });
  const held = casterCast(0, HAND, { power: 3 });
  assert.ok(held.stretch.forward > 1.2, `forward stroke stretched x${held.stretch.forward.toFixed(2)}`);
  assert.ok(free.peaks.forward.rotAccel > HUMAN_LIMITS.rotAccel);
  for (const ph of Object.values(held.peaks)) {
    assert.ok(ph.handSpeed <= HUMAN_LIMITS.handSpeed * 1.01 && ph.handAccel <= HUMAN_LIMITS.handAccel * 1.01);
    assert.ok(ph.rotSpeed <= HUMAN_LIMITS.rotSpeed * 1.01 && ph.rotAccel <= HUMAN_LIMITS.rotAccel * 1.01);
  }
  // Same poses at the same share of the forward stroke.
  for (const u of [0.25, 0.5, 0.75, 1]) {
    const p = free.at(free.stops.fwdStart + u * (free.stops.fwd - free.stops.fwdStart));
    const q = held.at(held.stops.fwdStart + u * (held.stops.fwd - held.stops.fwdStart));
    assert.ok(Math.abs(p.a - q.a) < 1e-9 && Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9);
  }
  // The default cast is inside the limits as written.
  const c = casterCast(0, HAND);
  for (const [name, f] of Object.entries(c.stretch)) assert.ok(f < 1.02, `${name} stretched x${f.toFixed(2)}`);
  // A caller's own limit is honoured.
  const slow = casterCast(0, HAND, { limits: { rotSpeed: 200 } });
  assert.ok(slow.peaks.forward.rotSpeed <= 202 && slow.stretch.forward > 1.5);
});

test('the caster casts: 9 m goes back, turns over and lays out, with no slack at the pickup', () => {
  const r = makeRig({ lineOut: 9 });
  const start = casterCast(0, r.o.hand, { lineOut: 9 }).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => start);
  const fly = () => r.n - 1;
  let len = 0;
  for (let k = r.tip; k < r.n - 1; k++) len += r.segLen[k];
  const slack = len - Math.hypot(r.x[fly()] - r.x[r.tip], r.y[fly()] - r.y[r.tip]);
  assert.ok(slack < 0.05, `slack at the pickup ${slack.toFixed(3)} m`);
  const t0 = r.time + 0.05;
  const c = casterCast(t0, r.o.hand, { lineOut: lineOutOf(r) });
  const at = (t) => (t < t0 ? start : c.at(t));
  let minFlyX = Infinity;
  let maxFly = 0;
  let turnover = 0;
  while (r.time < c.end + 1.5) {
    step(r, 1 / 60, at);
    for (let i = 0; i < r.n; i++) assert.ok(Number.isFinite(r.x[i]) && Number.isFinite(r.y[i]), `node ${i} at ${r.time}`);
    minFlyX = Math.min(minFlyX, r.x[fly()]);
    maxFly = Math.max(maxFly, speed(r, fly()));
    if (r.time > c.stops.fwd && r.y[fly()] > 0.05) turnover = Math.max(turnover, Math.hypot(r.x[fly()] - r.x[r.tip], r.y[fly()] - r.y[r.tip]) / len);
  }
  assert.ok(minFlyX < -6, `back cast reached ${minFlyX.toFixed(1)} m`);
  assert.ok(maxFly > 15 && maxFly < 70, `fly speed peak ${maxFly.toFixed(1)} m/s`);
  assert.ok(turnover > 0.93, `turned over to ${turnover.toFixed(2)} of its length`);
  const reach = r.x[fly()] - r.x[r.tip];
  assert.ok(r.y[fly()] < 0.05, `fly height ${r.y[fly()].toFixed(2)}`);
  assert.ok(reach > 0.8 * (9 + 2.7), `laid out ${reach.toFixed(1)} m past the tip`);
});

// The reference casts stay clean. Bounds are looser than the measured spread
// over the full 3 x 3 family (scripts/caster-reference.mjs --check), which at
// 9 m is: tail 0 cm, loop 82 to 103 cm, dip in the power stroke 1 to 7 cm,
// layout 0.90 to 0.94.
function assertClean(m, label, { loop = 115 } = {}) {
  assert.ok(m.backUnrollAtPower >= 0.95, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled when the power comes on`);
  assert.ok(m.tailEarlyCm < 5, `${label}: fly leg ${m.tailEarlyCm.toFixed(1)} cm below the rod leg`);
  assert.ok(m.tipDipCm < 9, `${label}: tip path dips ${m.tipDipCm.toFixed(1)} cm in the power stroke`);
  assert.ok(m.loopCm < loop, `${label}: loop ${m.loopCm.toFixed(0)} cm`);
  assert.ok(m.layout >= 0.88 && m.flyDown === 1, `${label}: laid out ${m.layout.toFixed(2)}`);
  assert.ok(m.leaderLayout >= 0.75, `${label}: leader ${m.leaderLayout.toFixed(2)} turned over`);
}

test('first reference cast (REFERENCE_V1) at 9 m is clean, and stays clean with less power and a shorter pause, more and longer', () => {
  const ref = REFERENCE[9];
  assertClean(runCaster(ref), '9 m');
  assertClean(runCaster({ ...ref, power: ref.power * 0.85, pauseAdd: -0.08 }), '9 m, weak and early');
  assertClean(runCaster({ ...ref, power: ref.power * 1.15, pauseAdd: 0.08 }), '9 m, strong and late');
});

test('first reference casts (REFERENCE_V1) at 6 m and 12 m are clean', () => {
  assertClean(runCaster(REFERENCE[6]), '6 m', { loop: 100 });
  assertClean(runCaster(REFERENCE[12]), '12 m', { loop: 100 });
});

// The level casts (REFERENCE_LEVEL): a back cast between level and 20 degrees
// up with the forward cast in line with it, nothing behind the caster below
// 1 m, and still a forward loop that lays out. Measured over the fifteen
// strokes at 9 m: launch 12.5 to 13.6 degrees, 12 to 16 degrees off a straight
// line, clearance 1.94 m before the stop and 1.08 m after at the lowest, tail
// 0 to 8 cm, layout 0.94, peak rotation 293 to 333 deg/s.
test('level cast at 9 m: a back cast under 20 degrees, in line with the forward cast, clear of the water, laid out', () => {
  const ref = REFERENCE_LEVEL[9];
  for (const [pm, pauseAdd] of [[1, 0], [0.85, 0.08], [1.15, -0.08]]) {
    const m = runCaster({ ...ref, power: ref.power * pm, pauseAdd });
    const label = `power x${pm}, pause ${pauseAdd}`;
    assert.ok(m.backFlyLegDeg > 0 && m.backFlyLegDeg < 20, `${label}: back cast launched ${m.backFlyLegDeg.toFixed(1)} degrees up`);
    assert.ok(Math.abs(m.oppositeDeg) < 19, `${label}: ${m.oppositeDeg.toFixed(1)} degrees off a straight line`);
    assert.ok(m.fwdFlyLegDeg > -10 && m.fwdFlyLegDeg < 5, `${label}: forward cast launched ${m.fwdFlyLegDeg.toFixed(1)} degrees`);
    assert.ok(m.backClear >= 1.5 && m.backClearAfterStop >= 0.9, `${label}: clearance ${m.backClear.toFixed(2)} and ${m.backClearAfterStop.toFixed(2)} m`);
    assert.ok(m.backUnrollAtPower >= 0.95, `${label}: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled`);
    assert.ok(m.tailEarlyCm < 12, `${label}: tail ${m.tailEarlyCm.toFixed(1)} cm`);
    assert.ok(m.layout >= 0.9 && m.leaderLayout >= 0.9, `${label}: laid out ${m.layout.toFixed(2)}`);
    assert.ok(m.rotPeak < 410, `${label}: peak rotation ${m.rotPeak.toFixed(0)} deg/s`);
  }
});
