// The stroke designer (src/design.js): a forward stroke drawn as a curve of
// rod rotation speed against time, cast in place of the standard cast's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast } from '../src/standard.js';
import { runBuilt } from '../src/caster-run.js';
import { parseStroke, parseTravel, formatStroke, formatTravel, strokeCurve, fitStroke, fitTravel, designedCast, designedBack, strokeReference, parsePath, formatPath, pathSamples, fromDrag, parseCubic, formatCubic, cubicPoints, fitCubic, STROKE_PRESETS, DESIGN_LIMITS } from '../src/design.js';

const rig = makeRig({ lineOut: 9 });
const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
const DEG = 180 / Math.PI;

test('design: a stroke in the address reads back as written, and a bad one is refused', () => {
  const s = '108:41,181:158,242:279,292:328,348:219,382:0';
  assert.equal(formatStroke(parseStroke(s)), s);
  const h = '57:1.06,153:2.69,210:2.45,283:3.05,344:1.81,382:0';
  assert.equal(formatTravel(parseTravel(h)), h);
  assert.equal(parseTravel(`100:${DESIGN_LIMITS.mps + 0.1},200:0`), null);
  assert.equal(parseStroke('100:200,300:150').at(-1)[1], 0, 'the last point is the stop');
  for (const bad of ['', '100:200', '200:100,100:50', '100:x,200:0', `100:${DESIGN_LIMITS.dps + 1},200:0`, `100:50,${DESIGN_LIMITS.ms + 1}:0`, '100:50,105:0']) {
    assert.equal(parseStroke(bad), null, bad);
  }
});

test('design: the curve stays between zero and its highest point, and its area is the arc', () => {
  const pts = [[60, 300], [120, 20], [200, 640], [260, 0]];
  const c = strokeCurve(pts);
  let area = 0;
  for (let t = 0; t < c.T; t += 1e-4) {
    const w = c.w(t);
    assert.ok(w >= 0 && w <= 640 + 1e-9, `w(${t}) = ${w}`);
    area += w * 1e-4;
  }
  assert.ok(Math.abs(area - c.arc) < 0.05, `${area} against ${c.arc}`);
  assert.ok(Math.abs(c.swept(c.T) - c.arc) < 1e-9 && c.swept(0) === 0);
  assert.equal(c.w(0), 0);
  assert.equal(c.w(c.T), 0);
});

test('design: the points fitted to the standard cast draw its own forward stroke', () => {
  const d = designedCast(cast, fitStroke(cast));
  const { fwdStart, fwd } = cast.stops;
  assert.ok(Math.abs(d.stops.fwd - fwd) < 1e-3);
  let hand = 0, angle = 0;
  for (let t = fwdStart; t <= cast.end; t += 1 / 960) {
    const p = d.at(t), q = cast.at(t);
    hand = Math.max(hand, Math.hypot(p.x - q.x, p.y - q.y));
    angle = Math.max(angle, Math.abs(p.a - q.a) * DEG);
  }
  assert.ok(hand < 0.04, `hand ${hand.toFixed(3)} m from the cast's`);
  assert.ok(angle < 1, `rod ${angle.toFixed(2)} degrees from the cast's`);
  // Before the stroke it is the cast itself.
  assert.deepEqual(d.at(fwdStart - 0.3), cast.at(fwdStart - 0.3));
});

test('design: the fitted stroke casts as the standard cast does, and a slower one falls short', () => {
  const opt = { shoot: [0.1, 0.3] };
  const std = (t0, hand, L) => standardCast(t0, hand, { lineOut: L ?? 9 });
  const own = runBuilt(std, opt);
  const fitted = runBuilt((t0, hand, L) => { const c = std(t0, hand, L); return designedCast(c, fitStroke(c)); }, opt);
  assert.ok(Math.abs(fitted.flyX - own.flyX) < 0.3, `lands ${fitted.flyX.toFixed(2)} against ${own.flyX.toFixed(2)}`);
  assert.ok(Math.abs(fitted.tipSpeed - own.tipSpeed) < 0.5, `tip ${fitted.tipSpeed.toFixed(1)} against ${own.tipSpeed.toFixed(1)}`);
  // The same arc in half as long again.
  const slow = runBuilt((t0, hand, L) => { const c = std(t0, hand, L); return designedCast(c, fitStroke(c).map(([t, w]) => [t * 1.5, w / 1.5])); }, opt);
  assert.ok(Math.abs(slow.fwdArc - fitted.fwdArc) < 0.5);
  assert.ok(slow.tipSpeed < fitted.tipSpeed - 3 && slow.flyX < fitted.flyX - 2, `slow: tip ${slow.tipSpeed.toFixed(1)}, lands ${slow.flyX.toFixed(2)}`);
});

test('design: with a hand-travel curve, the arm and the wrist are timed apart', () => {
  const rot = fitStroke(cast), hand = fitTravel(cast);
  const { fwdStart, fwd } = cast.stops;
  // Both fitted: the standard cast's own stroke, hand and rod.
  const d = designedCast(cast, rot, hand);
  let worst = 0;
  for (let t = fwdStart; t <= cast.end; t += 1 / 960) { const p = d.at(t), q = cast.at(t); worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y)); }
  assert.ok(worst < 0.04, `hand ${worst.toFixed(3)} m from the cast's`);
  assert.ok(Math.abs(d.design.handTravel - d.design.pathLength) < 0.01);
  // The wrist held back to the last 150 ms: the hand has moved while the rod has not turned.
  const T = rot.at(-1)[0], s0 = rot[0][0], k = 150 / (T - s0);
  const late = designedCast(cast, rot.map(([t, w]) => [T - (T - t) * k, w / k]), hand);
  const mid = late.at(fwdStart + 0.2), from = cast.at(fwdStart);
  assert.ok(Math.abs(mid.a - from.a) < 1e-9, 'rod not yet turning');
  assert.ok(Math.hypot(mid.x - from.x, mid.y - from.y) > 0.2, 'hand well on its way');
  assert.ok(Math.abs(late.design.arcDeg - d.design.arcDeg) < 0.5, 'the same arc');
  // No travel at all: the hand stays where the stroke began.
  const still = designedCast(cast, rot, [[100, 0], [382, 0]]);
  const end = still.at(fwdStart + 0.38);
  assert.ok(Math.hypot(end.x - from.x, end.y - from.y) < 1e-9);
  // The later curve ends the stroke.
  assert.ok(Math.abs(designedCast(cast, rot, hand.map(([t, v]) => [t * 1.2, v])).stops.fwd - (fwdStart + 0.382 * 1.2)) < 2e-3 && fwd > fwdStart);
});

test('design: a drawn hand path in the address reads back, and a bad one is refused', () => {
  const p = parsePath('0:0,20:10,40:12,57:0');
  assert.deepEqual(formatPath(p), '0:0,20:10,40:12,57:0');
  for (const bad of ['', '0:0', '5:0,20:10', '0:0,0:0', '0:0,200:0', '0:0,a:1', '0:0,1:2:3']) assert.equal(parsePath(bad), null, bad);
});

test('design: dragging the standard hand path at its pace casts the standard stroke', () => {
  const { fwdStart, fwd } = cast.stops;
  const o = cast.at(fwdStart), drag = [];
  for (let t = 0; t <= fwd - fwdStart + 1e-9; t += 1 / 120) { const p = cast.at(fwdStart + t); drag.push([10 + t, p.x - o.x, p.y - o.y]); }
  const d = fromDrag(drag);
  assert.ok(d && !d.squeezed);
  assert.ok(d.path.length <= DESIGN_LIMITS.pathPoints);
  const own = pathSamples(cast).at(-1), end = d.path.at(-1);
  assert.ok(Math.hypot(own[0] - end[0], own[1] - end[1]) < 0.015, 'ends where the path of the cast ends');
  assert.ok(Math.abs(strokeCurve(d.travel).arc - d.length) < 0.03, 'the hand covers the drawn length');
  const c = designedCast(cast, fitStroke(cast), d.travel, parsePath(formatPath(d.path)));
  let worst = 0;
  for (let t = fwdStart; t <= c.stops.fwd; t += 1 / 480) {
    const p = c.at(t);
    let near = Infinity;
    for (const [x, y] of pathSamples(cast, 200)) near = Math.min(near, Math.hypot(p.x - o.x - x, p.y - o.y - y));
    worst = Math.max(worst, near);
  }
  assert.ok(worst < 0.02, `hand ${worst.toFixed(3)} m off the drawn path`);
  // Drawn three times slower it keeps its shape of speed at the standard time.
  const slow = fromDrag(drag.map(([t, x, y]) => [t * 3, x, y]), 382);
  assert.ok(slow.squeezed && slow.ms === 382);
  // A tap is not a path.
  assert.equal(fromDrag([[0, 0, 0], [0.05, 0.001, 0], [0.1, 0.001, 0]]), null);
});

test('design: a path as one Bezier reads back, and fits the standard path within 2 cm', () => {
  assert.equal(formatCubic(parseCubic('c14:27,47:26,57:-3')), 'c14:27,47:26,57:-3');
  for (const bad of ['c1:1,2:2', 'c1:1,2:2,0:0', 'c1:1,2:2,300:0', '14:27,47:26,57:-3']) assert.equal(parseCubic(bad), null, bad);
  const own = pathSamples(cast), c = fitCubic(own), on = cubicPoints(c, 400);
  let worst = 0;
  for (const [x, y] of own) worst = Math.max(worst, Math.min(...on.map((q) => Math.hypot(q[0] - x, q[1] - y))));
  assert.ok(worst < 0.025, `${worst.toFixed(3)} m`);
  // In the address it is a path the engine casts along.
  const p = parsePath(formatCubic(c));
  assert.ok(p.length > 16 && Math.hypot(p.at(-1)[0] - c[2][0], p.at(-1)[1] - c[2][1]) < 1e-9);
});

test('design: every preset stroke is a stroke the address can carry and the plots can show', () => {
  const o = { rot: fitStroke(cast), hand: fitTravel(cast), cubic: fitCubic(pathSamples(cast)) };
  const ids = new Set();
  for (const p of STROKE_PRESETS) {
    assert.ok(!ids.has(p.id) && (p.group === 'cast' || p.group === 'fault'), p.id);
    ids.add(p.id);
    const s = p.make(o);
    assert.deepEqual(parseStroke(formatStroke(s.rot)), s.rot, `${p.id} rotation`);
    if (p.id !== 'wrist-only') assert.deepEqual(parseTravel(formatTravel(s.hand)), s.hand, `${p.id} travel`);
    if (s.cubic) assert.deepEqual(parseCubic(formatCubic(s.cubic)), s.cubic, `${p.id} path`);
  }
  assert.deepEqual(STROKE_PRESETS[0].make(o), { rot: o.rot, hand: o.hand, cubic: null });
});

test('design: back references follow the selected start and round-trip on the same axes', () => {
  for (const from of ['pickup', 'forward']) {
    const c = standardCast(0.53, rig.o.hand, { from });
    const b = strokeReference(c, true);
    assert.equal(designedBack(c, {}), c);
    assert.ok(Math.abs(b.startDeg - c.at(c.stops.liftEnd).a * DEG) < 1e-9);
    assert.ok(b.stopDeg > b.startDeg && b.path.at(-1)[0] < 0);
    assert.ok(Math.abs(strokeCurve(b.points).arc - (b.stopDeg - b.startDeg)) < 0.5);
    assert.deepEqual(parseStroke(formatStroke(b.points)), b.points);
    assert.deepEqual(parseTravel(formatTravel(b.travel.points)), b.travel.points);
    assert.deepEqual(parseCubic(formatCubic(fitCubic(b.path))), fitCubic(b.path));
  }
});

test('design: changing one back curve preserves the other motion through the pickup and stroke', () => {
  const hand = [[100, 1], [220, 3], [350, 0]];
  const rot = [[30, 0], [180, 390], [300, 0]];
  const arm = designedBack(cast, { hand, path: [[0, 0], [-1, 0]] });
  const wrist = designedBack(cast, { rot });
  const { liftEnd, back } = cast.stops;
  for (let t = 0; t < back; t += 0.002) {
    const p = cast.at(t);
    assert.equal(arm.at(t).a, p.a);
    assert.equal(wrist.at(t).x, p.x);
    assert.equal(wrist.at(t).y, p.y);
    if (t <= liftEnd) assert.deepEqual(arm.at(t), p);
  }
  assert.ok(Math.abs(arm.at(arm.stops.back).x - cast.at(liftEnd).x + strokeCurve(hand).arc) < 1e-9);
  assert.ok(Math.abs(wrist.at(wrist.stops.back).a - cast.at(liftEnd).a - strokeCurve(rot).arc / DEG) < 1e-9);
});

test('design: the new back stop shifts drift and forward timing without a jump or a changed forward input', () => {
  for (const from of ['pickup', 'forward']) {
    const c = standardCast(1.55, rig.o.hand, { from });
    const h = [[80, 1.5], [200, 2], [340, 0]];
    const rot = [[50, 0], [250, 350], [420, 0]];
    const b = designedBack(c, { rot, hand: h, path: [[0, 0], [-0.55, 0.1]] });
    const f = strokeReference(c);
    const d = designedCast(b, f.points, f.travel.points);
    assert.ok(Math.abs(d.stops.back - c.stops.liftEnd - 0.42) < 1e-9);
    assert.ok(Math.abs((d.stops.fwdStart - d.stops.back) - (c.stops.fwdStart - c.stops.back)) < 1e-9);
    assert.ok(Math.abs(d.stops.fwd - d.stops.fwdStart - strokeCurve(f.points).T) < 1e-9);
    for (const t of [d.stops.liftEnd, d.stops.back, d.stops.fwdStart, d.stops.fwd]) {
      const p = d.at(t - 1e-7), q = d.at(t + 1e-7);
      assert.ok(Math.hypot(q.x - p.x, q.y - p.y, q.a - p.a) < 1e-4);
    }
    const a = d.at(d.stops.fwdStart).a - d.at(d.stops.fwd).a;
    assert.ok(Math.abs(a * DEG - strokeCurve(f.points).arc) < 1e-6);
  }
});
