// Mouse casting (src/mouse.js): the wheel is the arm, a set snap is the wrist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast } from '../src/standard.js';
import { makeMouseCaster, MOUSE } from '../src/mouse.js';

const rig = makeRig({ lineOut: 9 });
const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
const start = cast.at(cast.stops.fwdStart);
const fwdStop = cast.at(cast.stops.fwd).a;
const run = (mc, from, to, each) => { let h; for (let t = from; t <= to; t += 1 / 480) { if (each) each(t); h = mc.at(t); } return h; };

test('mouse=click: the wheel does nothing until the button is down, then moves the hand with the wrist locked', () => {
  const mc = makeMouseCaster({ ...start }, cast, { mode: 'click', snap: MOUSE.snap, snapAlong: 0 });
  mc.scroll(400, 0);
  let h = run(mc, 0, 0.3);
  assert.ok(Math.hypot(h.x - start.x, h.y - start.y) < 1e-9 && h.a === start.a, 'still before the press');
  mc.press(0.3);
  mc.scroll(-400, 0.3); // either direction is forward
  h = run(mc, 0.3, 0.7);
  assert.ok(Math.hypot(h.x - start.x, h.y - start.y) > 0.3, 'the hand has moved');
  assert.equal(h.a, start.a, 'the rod has not turned');
});

test('mouse=click: letting go snaps the wrist to the forward stop in the set time, the hand stops, and the rod is lowered', () => {
  const mc = makeMouseCaster({ ...start }, cast, { mode: 'click', snap: MOUSE.snap, snapAlong: 0 });
  mc.press(0);
  mc.scroll(800, 0);
  run(mc, 0, 0.15);
  mc.release(0.15);
  const mid = run(mc, 0.15, 0.15 + MOUSE.snap / 2);
  assert.ok(mid.a < start.a && mid.a > fwdStop, 'turning');
  const stop = run(mc, 0.15 + MOUSE.snap / 2, 0.15 + MOUSE.snap + 0.01);
  assert.ok(Math.abs(stop.a - fwdStop) < 1e-9, 'at the forward stop');
  assert.equal(mc.st.phase, 'stopped');
  mc.scroll(800, 0.41); // the hand has stopped: more wheel does nothing
  const later = run(mc, 0.41, 0.42);
  assert.ok(Math.hypot(later.x - stop.x, later.y - stop.y) < 0.01);
  const down = run(mc, 0.42, 2);
  assert.equal(mc.st.phase, 'done');
  assert.ok(down.a < (15 * Math.PI) / 180, 'lowered');
});

test('mouse=move: the wheel starts the stroke and a flick or a click snaps the wrist; the rod is then lowered', () => {
  for (const snap of ['flick', 'press']) {
    const mc = makeMouseCaster({ ...start }, cast, { mode: 'move', snap: MOUSE.snap, snapAlong: 0 });
    mc.scroll(500, 0);
    const moved = run(mc, 0, 0.2);
    assert.ok(Math.hypot(moved.x - start.x, moved.y - start.y) > 0.2);
    mc.release(0.2); // letting go of a button means nothing here
    assert.equal(mc.st.phase, 'stroke');
    mc[snap](0.2);
    const stop = run(mc, 0.2, 0.2 + MOUSE.snap + 0.01);
    assert.ok(Math.abs(stop.a - fwdStop) < 1e-9, snap);
    run(mc, 0.46, 2);
    assert.equal(mc.st.phase, 'done', snap);
  }
});

test('mouse=click: a stroke the wheel began snaps on the next press (a trackpad cannot scroll with the button held)', () => {
  const mc = makeMouseCaster({ ...start }, cast, { mode: 'click', snap: MOUSE.snap, snapAlong: 0 });
  mc.begin();
  mc.scroll(600, 0);
  const moved = run(mc, 0, 0.15);
  assert.ok(Math.hypot(moved.x - start.x, moved.y - start.y) > 0.1);
  mc.press(0.15);
  assert.equal(mc.st.phase, 'snap');
  mc.release(0.16);
  const stop = run(mc, 0.15, 0.15 + MOUSE.snap + 0.01);
  assert.ok(Math.abs(stop.a - fwdStop) < 1e-9);
});

test('mouse: left to itself the wrist keeps pace with the arm, a faster wheel a quicker snap', () => {
  const snapFor = (pxPerStep) => {
    const mc = makeMouseCaster({ ...start }, cast, { mode: 'move', snapAlong: 0 });
    let t = 0;
    for (; t < 0.15; t += 1 / 480) { mc.scroll(pxPerStep, t); mc.at(t); }
    mc.flick(t);
    return mc.st.snapDur;
  };
  const slow = snapFor(2), std = snapFor(5), fast = snapFor(12);
  assert.ok(slow > std && std > fast, `${slow} ${std} ${fast}`);
  assert.ok(fast >= MOUSE.snapMin && slow <= MOUSE.snapMax);
});

test('mouse: with no click the wrist snaps halfway along the hand\'s path, but not while the button is held', () => {
  const mc = makeMouseCaster({ ...start }, cast, { mode: 'move' });
  let t = 0;
  for (; t < 0.6 && mc.st.phase === 'stroke'; t += 1 / 480) { mc.scroll(4, t); mc.at(t); }
  assert.equal(mc.st.phase, 'snap');
  const held = makeMouseCaster({ ...start }, cast, { mode: 'click' });
  held.press(0);
  for (t = 0; t < 0.6; t += 1 / 480) { held.scroll(4, t); held.at(t); }
  assert.equal(held.st.phase, 'stroke', 'held: the release is the snap');
  held.release(t);
  assert.equal(held.st.phase, 'snap');
});

test('mouse: progressive acceleration into the stop produces a quicker snap than a flat slow stroke of the same distance', () => {
  const flat = makeMouseCaster({ ...start }, cast, { mode: 'move', snapAlong: 0 });
  const accel = makeMouseCaster({ ...start }, cast, { mode: 'move', snapAlong: 0 });
  const dur = 0.28;
  let t = 0;
  for (; t < dur; t += 1 / 480) {
    const u = t / dur;
    flat.scroll(2.5, t);
    accel.scroll(2.5 * (2 * u), t); // same total travel, accelerating late
    flat.at(t);
    accel.at(t);
  }
  flat.flick(t);
  accel.flick(t);
  assert.ok(accel.st.snapDur < flat.st.snapDur, `accel ${accel.st.snapDur} should be quicker than flat ${flat.st.snapDur}`);
});
