// The keyboard's stroker (makeStroker in src/stroke.js): the pickup from the
// rod tip at the water.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig } from '../src/rodline.js';
import { standardCast } from '../src/standard.js';
import { makeStroker } from '../src/stroke.js';

test('stroker: the rod can be lowered to the standard cast\'s start and take its pickup from there', () => {
  const rig = makeRig({ lineOut: 9 });
  const cast = standardCast(0, rig.o.hand, { lineOut: 9 });
  const sk = makeStroker({ ...rig.hand });
  assert.ok(cast.start.a < 0, 'the standard cast starts with the rod below level');
  sk.moveTo(cast.start, 1, 0.6);
  assert.ok(sk.at(1.3).a < rig.hand.a && sk.at(1.3).a > cast.start.a, 'on the way down');
  const low = sk.at(1.7);
  assert.ok(Math.abs(low.a - cast.start.a) < 1e-9 && Math.abs(low.x - cast.start.x) < 1e-9 && Math.abs(low.y - cast.start.y) < 1e-9);
  // The cast's own pickup, played from now.
  const t0 = 2;
  sk.follow((t) => cast.at(t - t0), t0, t0 + cast.stops.back);
  for (const dt of [0.2, 0.6, cast.stops.back]) {
    const h = sk.at(t0 + dt), c = cast.at(dt);
    assert.ok(Math.abs(h.a - c.a) < 1e-9 && Math.abs(h.x - c.x) < 1e-9 && Math.abs(h.y - c.y) < 1e-9, `at ${dt}`);
  }
  // Held at the back stop, and the next stroke starts from it.
  const stop = cast.at(cast.stops.back);
  assert.ok(Math.abs(sk.at(t0 + cast.stops.back + 0.5).a - stop.a) < 1e-9);
  sk.command('forward', t0 + cast.stops.back + 0.9);
  assert.ok(Math.abs(sk.at(t0 + cast.stops.back + 0.9).a - stop.a) < 1e-6);
  assert.ok(Math.abs(sk.at(t0 + cast.stops.back + 2).a - (62 * Math.PI) / 180) < 1e-9);
});
