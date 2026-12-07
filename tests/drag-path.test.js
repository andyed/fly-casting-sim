// ?drag=path (makePathServo in src/stroke.js): the pointer turns the rod and
// the hand keeps to the standard cast's own path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast, standardStart } from '../src/standard.js';
import { makePathServo, makeArmDrag } from '../src/stroke.js';

const rig = makeRig({ lineOut: 9 });
const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
const start = standardStart(rig.o.hand, 9);

// Drive the follower with the cast's own rod angle and return the largest
// distance between its hand and the cast's over [a, b].
function follow(a, b, opts = {}) {
  const sv = makePathServo({ ...start }, cast, opts);
  let worst = 0;
  for (let t = 0; t <= b; t += 1 / 960) {
    sv.setTarget(cast.at(t).a);
    const h = sv.at(t);
    const c = cast.at(t);
    if (t >= a) worst = Math.max(worst, Math.hypot(h.x - c.x, h.y - c.y));
  }
  return worst;
}

test('drag=path: nothing moves until the pointer does', () => {
  const away = { a: start.a, x: start.x - 0.15, y: start.y + 0.3 };
  const sv = makePathServo(away, cast);
  for (let t = 0; t < 1; t += 1 / 480) {
    const h = sv.at(t);
    assert.ok(Math.hypot(h.x - away.x, h.y - away.y) < 1e-9 && h.a === away.a, `hand moved at ${t}`);
  }
});

test('drag=path: turning the rod as the standard cast does puts the hand where the cast has it', () => {
  // Through the power of each stroke. A stiff follower keeps the rod's angle
  // on the cast's; what is left is the hand's travel before the rod turns,
  // which a path read by angle takes in one step as the rod starts.
  const { back, fwdStart, fwd } = cast.stops;
  const backErr = follow(back - 0.2, back, { wn: 400, maxRate: 40 });
  const fwdErr = follow(fwd - 0.15, fwd, { wn: 400, maxRate: 40 });
  assert.ok(backErr < 0.03, `back stroke: ${backErr.toFixed(3)} m`);
  assert.ok(fwdErr < 0.03, `forward stroke: ${fwdErr.toFixed(3)} m`);
  assert.ok(fwdStart > back);
});

test('drag=stops: a drag of any length ends at the stop, and a forward stroke is followed through', () => {
  const sv = makePathServo({ ...start }, cast, { stops: true });
  const run = (from, to, target) => {
    let h;
    for (let t = from; t <= to; t += 1 / 480) {
      if (target != null) sv.setTarget(target);
      h = sv.at(t);
    }
    return h;
  };
  // Back, asked for far more than the arc: held at the back stop.
  assert.equal(sv.setTarget(3), sv.stops.back);
  const atBack = run(0, 1, 3);
  assert.ok(Math.abs(atBack.a - sv.stops.back) < 1e-3, `back stop: ${atBack.a}`);
  // Forward, asked for far more: held at the forward stop, not below it.
  assert.equal(sv.setTarget(-1), sv.stops.fwd);
  const atFwd = run(1, 1.2, -1);
  assert.ok(atFwd.a > sv.stops.fwd - 0.03 && atFwd.a < sv.stops.fwd + 0.03, `forward stop: ${atFwd.a}`);
  // Then lowered, with the pointer still pushing forward.
  const lowered = run(1.2, 2.4, -1);
  assert.ok(lowered.a < sv.stops.fwd - 0.6, `lowered to ${lowered.a}`);
  // A drag back takes the rod up again.
  sv.setTarget(3);
  assert.ok(Math.abs(run(2.4, 3.4, 3).a - sv.stops.back) < 1e-3);
});

test('drag=arm: back drag stops at back stop, forward drag translates arm first then snaps wrist on release', () => {
  const arm = makeArmDrag({ ...start }, cast);
  const backStopA = cast.at(cast.stops.back).a;
  const fwdStopA = cast.at(cast.stops.fwd).a;
  let t = 0;
  // Drag left for back cast
  for (; t < 0.35; t += 1 / 480) {
    arm.dragBack(t / 0.35, t);
    arm.at(t);
  }
  arm.releaseBack(t);
  let h;
  for (const end = t + 0.35; t < end; t += 1 / 480) h = arm.at(t);
  assert.ok(Math.abs(h.a - backStopA) < 1e-3, `at back stop: ${h.a} vs ${backStopA}`);

  // Drag right: arm translates forward while wrist stays mostly cocked
  const tStart = t;
  arm.beginForward(t);
  for (; t < tStart + 0.25; t += 1 / 480) {
    const u = (t - tStart) / 0.25;
    arm.dragForward(arm.fwdTotal * u * u, t); // progressive acceleration
    h = arm.at(t);
  }
  assert.ok(h.x > cast.at(cast.stops.back).x + 0.3, 'hand translated forward');
  assert.ok(h.a > fwdStopA + 0.6, `wrist stayed mostly cocked during arm travel (${h.a} vs ${fwdStopA})`);

  // Release fires crisp wrist snap to forward stop, then lowers
  arm.releaseForward(t);
  assert.equal(arm.st.phase, 'fwd-snap');
  const dur = arm.st.snapDur;
  for (const end = t + dur + 0.01; t < end; t += 1 / 480) h = arm.at(t);
  assert.ok(Math.abs(h.a - fwdStopA) < 1e-3, `at forward stop: ${h.a} vs ${fwdStopA}`);
  for (const end = t + 1.1; t < end; t += 1 / 240) h = arm.at(t);
  assert.equal(arm.st.phase, 'done');
  assert.ok(h.a < (15 * Math.PI) / 180, 'lowered after follow-through');
});
