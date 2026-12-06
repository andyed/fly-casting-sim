// The stroke designer (src/design.js): a forward stroke drawn as a curve of
// rod rotation speed against time, cast in place of the standard cast's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast } from '../src/standard.js';
import { runBuilt } from '../src/caster-run.js';
import { parseStroke, formatStroke, strokeCurve, fitStroke, designedCast, DESIGN_LIMITS } from '../src/design.js';

const rig = makeRig({ lineOut: 9 });
const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
const DEG = 180 / Math.PI;

test('design: a stroke in the address reads back as written, and a bad one is refused', () => {
  const s = '108:41,181:158,242:279,292:328,348:219,382:0';
  assert.equal(formatStroke(parseStroke(s)), s);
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
