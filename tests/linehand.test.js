import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRig, step, lineOutOf, lineProps, rodBend, DEFAULTS, LUMP_LINE_HAND } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';

const still = (h) => () => ({ x: h.x, y: h.y, a: h.a });

function settled(opts, frames = 60) {
  const r = makeRig(opts);
  const h0 = { ...r.hand };
  for (let f = 0; f < frames; f++) step(r, 1 / 60, still(h0));
  return { r, h0 };
}

// One overhead cast, as scripts/figures.mjs runs it. `setup(r, stop)` arms the
// timed controls; `frame(dt, r)` may name the line hand each frame.
function castWith(opts, setup, frame, each) {
  const { r, h0 } = settled(opts, 90);
  const t0 = r.time + 0.05;
  const c = overheadCast(t0, h0, { lineOut: lineOutOf(r) });
  const at = (t) => (t < t0 ? h0 : c.at(t));
  const stop = c.keys[4].t;
  setup?.(r, stop);
  while (r.time < c.end + 1.5) {
    const hand = frame?.(r.time - stop, r);
    if (hand !== undefined) r.lineHand = hand;
    step(r, 1 / 60, at);
    each?.(r, r.time - stop);
  }
  const out = lineOutOf(r);
  return { r, stop, out, past: r.x[r.n - 1] - r.x[r.tip], straight: (r.x[r.n - 1] - r.x[r.tip]) / (out + r.o.leader) };
}

// These tests cast the old overhead cast; its published numbers are
// essay/figures-old-cast.json (figures.mjs --cast=old). essay/figures.json
// holds the standard cast's.
test('defaults: the line hand is the running line, the lump is an option, and the old cast\'s published base cast comes out the same', () => {
  assert.equal(DEFAULTS.runningLine, true);
  assert.equal(DEFAULTS.releaseCarry, true);
  assert.equal(DEFAULTS.stripStop, 0);
  assert.deepEqual(LUMP_LINE_HAND, { runningLine: false, releaseCarry: false });
  assert.equal(makeRig(LUMP_LINE_HAND).gFx, null);
  const shipped = JSON.parse(readFileSync(new URL('../essay/figures-old-cast.json', import.meta.url), 'utf8')).base;
  const c = castWith({});
  assert.ok(c.r.gFx instanceof Float64Array);
  assert.equal(Number(c.past.toFixed(2)), shipped.past);
  assert.equal(Number(c.out.toFixed(2)), shipped.out);
});

test('fresh rigs start from the same state', () => {
  for (const opts of [{}, LUMP_LINE_HAND]) {
    const a = settled(opts).r;
    const b = settled(opts).r;
    assert.equal(a.n, b.n);
    for (let i = 0; i < a.n; i++) {
      assert.equal(a.x[i], b.x[i]);
      assert.equal(a.y[i], b.y[i]);
      assert.equal(a.vx[i], b.vx[i]);
    }
  }
});

test('stripStop: a hold after a strip slows the line to rest instead of stopping it dead', () => {
  const run = (stripStop) => {
    const { r, h0 } = settled({ stripSpeed: 3, stripStop });
    r.lineHand = 'strip';
    for (let f = 0; f < 12; f++) step(r, 1 / 60, still(h0));
    assert.ok(Math.abs(r.feedV + 3) < 1e-9, `at speed, ${r.feedV}`);
    const out0 = lineOutOf(r);
    r.lineHand = 'hold';
    step(r, 1 / 60, still(h0));
    const v1 = r.feedV;
    for (let f = 0; f < 12; f++) step(r, 1 / 60, still(h0));
    return { v1, v2: r.feedV, extra: out0 - lineOutOf(r) };
  };
  const dead = run(0);
  assert.equal(dead.v1, 0);
  assert.equal(dead.extra, 0);
  const eased = run(0.06);
  // One frame (1/60 s) into a 0.06 s stop from 3 m/s: about 2.2 m/s still.
  assert.ok(eased.v1 < -1.9 && eased.v1 > -2.4, `one frame on, ${eased.v1.toFixed(2)} m/s`);
  assert.equal(eased.v2, 0);
  // 3 m/s to rest in 0.06 s takes in another 9 cm.
  assert.ok(Math.abs(eased.extra - 0.09) < 0.005, `took in ${eased.extra.toFixed(3)} m while stopping`);
});

test('haul: the line follows the hand speed profile', () => {
  const { r, h0 } = settled();
  const t0 = r.time;
  // A triangle: up to 2 m/s in 0.1 s and back down, 0.2 m of line in all.
  r.haulAt = (t) => Math.max(0, 2 * (1 - Math.abs((t - t0 - 0.1) / 0.1)));
  r.lineHand = 'haul';
  const out0 = lineOutOf(r);
  let fastest = 0;
  for (let f = 0; f < 18; f++) {
    step(r, 1 / 60, still(h0));
    fastest = Math.min(fastest, r.feedV);
  }
  assert.ok(Math.abs(out0 - lineOutOf(r) - 0.2) < 0.002, `pulled ${(out0 - lineOutOf(r)).toFixed(4)} m`);
  assert.ok(fastest < -1.9 && fastest >= -2, `fastest ${fastest.toFixed(2)} m/s`);
  assert.equal(r.feedV, 0);
});

test('release: a timed let-go fires on its step and the hand pinches again after the hold', () => {
  const { r, h0 } = settled();
  const at = r.time + 0.1037;
  r.release = { on: 'time', at, hold: 0.2 };
  const seen = [];
  for (let f = 0; f < 30; f++) {
    step(r, 1 / 60, still(h0));
    seen.push(r.lineHand);
  }
  const h = 1 / 60 / r.o.substeps;
  assert.ok(r.release.t >= at && r.release.t < at + h + 1e-12, `fired at ${r.release.t - at} s after its time`);
  assert.equal(seen[5], 'hold');
  assert.equal(seen[7], 'shoot');
  assert.equal(seen[17], 'shoot');
  assert.equal(seen[19], 'hold');
  assert.equal(r.release.done, true);
});

test('release at rod-straight: fires just after the forward stop, as the rod unbends through straight', () => {
  let bendBefore = null;
  let bendAt = null;
  const c = castWith(
    {},
    (r, stop) => (r.release = { on: 'straight', after: stop - 0.15, hold: 0.3 }),
    undefined,
    (r) => {
      if (r.release.t == null) bendBefore = rodBend(r);
      else if (bendAt === null) bendAt = rodBend(r);
    },
  );
  const dt = c.r.release.t - c.stop;
  assert.ok(dt > 0 && dt < 0.08, `let go ${dt.toFixed(3)} s after the stop`);
  assert.ok(bendBefore > 0, `bent back before, ${bendBefore.toFixed(3)} rad`);
  assert.ok(bendAt < 0.02, `straight or past it after, ${bendAt.toFixed(3)} rad`);
  assert.ok(c.out > 9.5, `shot to ${c.out.toFixed(2)} m`);
});

test('releaseCarry: line let go mid-haul keeps its inward speed until tension turns it round', () => {
  const run = (releaseCarry) => {
    const { r, h0 } = settled({ ...LUMP_LINE_HAND, stripSpeed: 3, releaseCarry });
    r.lineHand = 'strip';
    for (let f = 0; f < 12; f++) step(r, 1 / 60, still(h0));
    r.lineHand = 'shoot';
    step(r, 1 / 60 / r.o.substeps / 1, still(h0)); // a short frame: 48 line steps of 7 microseconds
    return r;
  };
  assert.ok(run(false).feedV >= 0, 'lump, no carry: stopped at once');
  const r = run(true);
  assert.ok(r.feedV < -2, `still moving in, ${r.feedV.toFixed(2)} m/s`);
  const h0 = { ...r.hand };
  for (let f = 0; f < 6; f++) step(r, 1 / 60, still(h0));
  assert.ok(r.feedV >= 0, `turned round, ${r.feedV.toFixed(2)} m/s`);
});

test('running line: its mass rides on the rod between the stripping guide and the tip', () => {
  const a = makeRig({ lineOut: 10, runningLine: false });
  const b = makeRig({ lineOut: 10, runningLine: true });
  assert.ok(b.guide0 >= 2 && b.guide0 < b.tip);
  let butt = 0;
  for (let i = 0; i < b.guide0; i++) butt += b.segLen[i];
  assert.ok(Math.abs(butt - b.o.stripGuide) < 0.11, `stripping guide ${butt.toFixed(3)} m from the butt`);
  let extra = 0;
  for (let i = 0; i <= b.tip; i++) extra += b.mass[i] - a.mass[i];
  // 10 m out and a 9.1 m head: everything inside the guides is running line.
  const want = lineProps(b.o, 11)[0] * (b.o.rodLength - butt);
  assert.ok(Math.abs(extra - want) < 0.01 * want, `line in the guides ${(extra * 1000).toFixed(2)} g, expected ${(want * 1000).toFixed(2)} g`);
  for (let i = 0; i < b.guide0; i++) assert.equal(b.mass[i], a.mass[i]);
});

test('running line: without friction the guides pass the tip tension to the hand and the forces on the rod balance', () => {
  const { r } = settled({ runningLine: true, guideMu: 0 });
  assert.ok(r.tipTension > 0.005, `tip tension ${r.tipTension}`);
  assert.ok(Math.abs(r.handTension - r.tipTension) < 1e-12);
  // Everything the line does to the rod: the tip force plus the guide forces.
  // The guide-to-guide pulls cancel in pairs, leaving the pull of the flying
  // line and the pull toward the hand.
  let fx = r.tipForce.x;
  let fy = r.tipForce.y;
  for (let i = 0; i <= r.tip; i++) {
    fx += r.gFx[i];
    fy += r.gFy[i];
  }
  const g = r.guide0;
  const l = Math.hypot(r.x[g] - r.x[0], r.y[g] - r.y[0]);
  const hx = (-r.handTension * (r.x[g] - r.x[0])) / l;
  const hy = (-r.handTension * (r.y[g] - r.y[0])) / l;
  assert.ok(Math.hypot(fx - r.tipForce.x - hx, fy - r.tipForce.y - hy) < 1e-9, 'guide forces sum to the pull toward the hand');
  // The tip-top itself feels only the turn the line makes there.
  const tipNet = Math.hypot(r.tipForce.x + r.gFx[r.tip], r.tipForce.y + r.gFy[r.tip]);
  assert.ok(tipNet < 2 * r.tipTension + 1e-12);
});

test('running line: guide friction makes a haul pull harder at the hand than at the tip, and a shoot the reverse', () => {
  const { r, h0 } = settled({ runningLine: true, stripSpeed: 1 });
  r.lineHand = 'strip';
  for (let f = 0; f < 12; f++) step(r, 1 / 60, still(h0));
  let wrap = 0;
  for (let i = r.guide0; i <= r.tip; i++) wrap += r.runPhi[i];
  assert.ok(wrap > 0.3, `line turns ${wrap.toFixed(2)} rad on its way through`);
  assert.ok(r.handTension > r.tipTension * 1.02, `hand ${r.handTension.toFixed(3)} N, tip ${r.tipTension.toFixed(3)} N`);
  assert.ok(r.handTension <= r.tipTension * Math.exp(r.o.guideMu * wrap) + 1e-9, 'no more than the capstan rule allows');
});

test('running line: shot line starts from rest, shoots, and the cast still lays out; a hold keeps the line', () => {
  const held = castWith({ runningLine: true });
  assert.ok(Math.abs(held.out - 9) < 1e-9, `held ${held.out}`);
  let first = null;
  let peak = 0;
  const shot = castWith(
    { runningLine: true },
    null,
    (dt) => (dt > 0.1 && dt < 0.4 ? 'shoot' : 'hold'),
    (r, dt) => {
      for (let i = 0; i < r.n; i++) assert.ok(Number.isFinite(r.x[i]) && Number.isFinite(r.y[i]), `node ${i} at ${dt}`);
      assert.ok(r.feedV >= 0, `line pushed back in, ${r.feedV}`);
      if (first === null && r.lineHand === 'shoot') first = r.feedV;
      peak = Math.max(peak, r.feedV);
    },
  );
  // One frame after letting go the line is moving, but nowhere near its peak.
  assert.ok(first > 0 && first < peak, `first frame ${first.toFixed(2)} m/s, peak ${peak.toFixed(2)} m/s`);
  assert.ok(shot.out - held.out > 0.8, `shot ${(shot.out - held.out).toFixed(2)} m`);
  assert.ok(shot.past > held.past + 0.5, `fly ${held.past.toFixed(2)} -> ${shot.past.toFixed(2)} m`);
  assert.ok(shot.straight > 0.85, `turned over ${shot.straight.toFixed(2)}`);
});

// A line let go on a still rod. Nothing in the default shoot holds it: the
// belly hanging from the tip-top outweighs the thin running line inside the
// guides, and no derived force (the running line's weight lifted to the tip,
// with capstan friction: about 0.007 N against 0.03 N) is enough. guideStick
// is the option that holds it, from about 0.03 N.
test('rod at rest: a let-go line runs out by default, and guideStick holds it', () => {
  const shotIn = (opts) => {
    const { r, h0 } = settled(opts, 360); // six seconds: the hanging line has stopped swinging
    const out0 = lineOutOf(r);
    r.lineHand = 'shoot';
    for (let f = 0; f < 60; f++) step(r, 1 / 60, still(h0));
    const shot = lineOutOf(r) - out0;
    r.lineHand = 'hold';
    step(r, 1 / 60, still(h0));
    const out1 = lineOutOf(r);
    for (let f = 0; f < 60; f++) step(r, 1 / 60, still(h0));
    assert.equal(r.feedV, 0, 'pinched');
    assert.equal(lineOutOf(r), out1, 'a held line does not creep');
    return shot;
  };
  assert.equal(DEFAULTS.guideStick, 0);
  assert.equal(DEFAULTS.guideSlide, 0);
  assert.ok(shotIn({}) > 0.5, 'default: the line runs out');
  assert.equal(shotIn({ guideStick: 0.05 }), 0);
  assert.equal(shotIn(LUMP_LINE_HAND), 0);
});
