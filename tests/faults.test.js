// The fault gallery (src/faults.js, src/measure.js): the standard cast as the
// reference, and every fault marked reproduced, one cast each at the level
// the gallery shows. scripts/faults.mjs measures the same things over fifteen
// strokes; the margins here are a third to a half of those effects, so a
// retuned model that loses a fault fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, step, layOut, lineOutOf } from '../src/rodline.js';
import { casterCast, REFERENCE } from '../src/caster.js';
import { standardCast } from '../src/standard.js';
import { overheadCast } from '../src/stroke.js';
import { castScript, prepare, FAULTS, CLEAN, REFERENCE_CAST } from '../src/faults.js';
import { runCast, hollowDepth, FRAME, SETTLE_FRAMES } from '../src/measure.js';

const fault = (id) => FAULTS.find((f) => f.id === id);
const shown = (id, rig) => {
  const f = fault(id);
  return runCast(f.spec(f.show), { lineHand: f.windows(f.show), rig });
};
const bare = (res) => { const { settled, rec, ...rest } = res; return JSON.stringify(rest); };

// One standard cast shared by the comparisons below.
const clean = runCast();

test('castScript with no options is the standard cast, to the bit; old: true is overheadCast', () => {
  const hand = { x: 0, y: 1.3 };
  for (const o of [{}, { power: 0.85, pauseAdd: -0.08 }, { power: 1.15, pauseAdd: 0.08 }]) {
    const a = standardCast(1.55, hand, { lineOut: 9, ...o });
    const b = castScript(1.55, hand, o);
    assert.equal(a.end, b.end);
    assert.equal(a.stops.fwd, b.stops.fwd);
    assert.deepEqual(a.start, b.start);
    for (let t = 1.4; t < a.end + 0.2; t += 0.0037) assert.deepEqual(a.at(t), b.at(t));
  }
  const old = overheadCast(1.55, { ...hand, a: 0.26 }, { lineOut: 9 });
  const viaSpec = castScript(1.55, hand, { old: true });
  assert.equal(old.keys[4].t, viaSpec.stops.fwd);
  for (let t = 1.4; t < old.end + 0.2; t += 0.0037) assert.deepEqual(old.at(t), viaSpec.at(t));
});

test('hollowDepth: zero for a dome, the depth for a dip', () => {
  const dome = [], dip = [];
  for (let i = 0; i <= 20; i++) {
    const x = i / 20;
    dome.push([x, 0.3 * x * (1 - x)]);
    dip.push([x, x < 0.5 ? -0.2 * x : -0.2 * (1 - x)]);
  }
  assert.ok(hollowDepth(dome).depth < 1e-12);
  assert.ok(Math.abs(hollowDepth(dip).depth - 0.1) < 1e-9);
});

test('the reference is the standard cast, clean by the gallery\'s measures, and nothing carries over between casts', () => {
  // The same cast driven directly, as tests/standard.test.js does.
  const r = makeRig({ lineOut: 9 });
  const start = casterCast(0, r.o.hand, REFERENCE[9]).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => start);
  const c = standardCast(r.time + 0.05, r.o.hand, { lineOut: lineOutOf(r) });
  const t0 = r.time + 0.05;
  while (r.time < c.end + 1.5 || (r.y[r.n - 1] >= 0.05 && r.time < c.end + 4.5)) step(r, FRAME, (t) => (t < t0 ? start : c.at(t)));
  assert.equal(Number(r.x[r.n - 1].toFixed(2)), clean.line.flyX);

  assert.equal(clean.stroke.kind, 'standard');
  assert.equal(clean.stroke.pauseS, 1.17);
  assert.equal(clean.stroke.arcDeg, 61);
  assert.equal(clean.stroke.handTravelCm, 57);
  assert.equal(clean.stroke.handBowCm, 17);
  assert.equal(clean.line.tailCm, 0, 'the fly leg never drops below the rod leg');
  assert.ok(clean.tip.dipCm < 9, `tip path dips ${clean.tip.dipCm} cm in the power stroke`);
  assert.ok(clean.line.straight >= 0.9, `laid out ${clean.line.straight}`);
  assert.ok(clean.back.unrollAtPower >= 0.95, `back cast ${clean.back.unrollAtPower} unrolled when the power comes on`);
  assert.ok(Math.abs(clean.line.flyX - 13.78) < 0.1, `fly lands ${clean.line.flyX} m out`);
  assert.equal(clean.line.out, 9);

  // A fault that shoots line, then the standard cast again.
  const between = shown('shoot-early');
  assert.ok(between.line.out > 11);
  const again = runCast();
  assert.equal(bare(again), bare(clean));
  assert.deepEqual(again.settled, clean.settled);
  assert.deepEqual(between.settled, clean.settled);
});

test('the standard cast\'s own flaws: the back cast sinks while it waits and the fly swings low behind', () => {
  assert.ok(clean.back.dropInPause > 0.5, `back cast sinks ${clean.back.dropInPause} m during the pause`);
  assert.ok(clean.back.turnoverBeforePower > 0.3, `power comes ${clean.back.turnoverBeforePower} s after the back cast turns over`);
  assert.ok(clean.back.flyLowBehind < 0.3 && clean.back.flyLowBehindX < -3, `fly ${clean.back.flyLowBehind} m up, ${clean.back.flyLowBehindX} m out`);
});

test('exports: CLEAN and FAULTS carry the fields a renderer needs, and build() drives a rig', () => {
  assert.equal(REFERENCE_CAST, CLEAN);
  for (const f of [CLEAN, ...FAULTS]) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const k of ['title', 'motion', 'pattern']) assert.ok(typeof f[k] === 'string' && f[k].length > 10, `${f.id}.${k}`);
    assert.ok(['reproduced', 'reproduced-differently', 'not-reproduced'].includes(f.verdict), f.id);
    assert.ok(['normal', 'low'].includes(f.confidence), f.id);
    const rig = makeRig(f.rigOptions);
    f.prepare(rig);
    const b = f.build(rig);
    assert.ok(typeof b.at === 'function' && b.stop > rig.time && b.end > b.stop, f.id);
    assert.ok(b.lineHandAt === null || typeof b.lineHandAt === 'function', f.id);
    assert.ok(b.marks.fwdStart < b.stop, f.id);
    const p = b.at(b.stop);
    assert.ok(Number.isFinite(p.a) && Number.isFinite(p.x) && Number.isFinite(p.y), f.id);
  }
  assert.equal(new Set(FAULTS.map((f) => f.id)).size, FAULTS.length);
  const drive = (r, b) => { while (r.time < b.end + 1.5 || (r.y[r.n - 1] >= 0.05 && r.time < b.end + 4.5)) step(r, FRAME, b.at); return r.x[r.n - 1]; };
  // A rig prepared and settled in the start pose is the reference cast exactly.
  const a = makeRig(CLEAN.rigOptions);
  const start = prepare(a);
  for (let f = 0; f < SETTLE_FRAMES; f++) step(a, FRAME, () => start);
  assert.equal(Number(drive(a, CLEAN.build(a)).toFixed(2)), clean.line.flyX);
  // A rig settled in its default pose (the older contract) is laid out again by build().
  const b = makeRig(CLEAN.rigOptions);
  const h0 = { ...b.hand };
  for (let f = 0; f < SETTLE_FRAMES; f++) step(b, FRAME, () => h0);
  assert.ok(Math.abs(drive(b, CLEAN.build(b)) - clean.line.flyX) < 0.05);
});

test('the old scripted cast, against the standard: back loop not unrolled, a 94 cm tail', () => {
  const f = shown('old-scripted-cast');
  assert.equal(f.stroke.kind, 'old');
  assert.ok(f.back.unrollAtFwdStart < 0.8, `back cast ${f.back.unrollAtFwdStart} unrolled at the start of the stroke`);
  assert.ok(Math.abs(f.line.tailCm - 94.4) < 3, `tail ${f.line.tailCm} cm`);
  assert.ok(Math.abs(f.line.flyX - 13.05) < 0.05, `fly lands ${f.line.flyX} m out`);
});

test('creep, punched creep and a narrow arc: hollow tip path and a tail', () => {
  for (const [id, dip, tail] of [['creep', 5, 12], ['creep-punch', 5, 12], ['narrow-arc', 8, 30]]) {
    const f = shown(id);
    assert.ok(f.tip.dipCm > clean.tip.dipCm + dip, `${id}: tip dip ${f.tip.dipCm} cm`);
    assert.ok(f.line.tailCm > tail, `${id}: tail ${f.line.tailCm} cm`);
    assert.ok(f.line.flyX < clean.line.flyX - 1.5, `${id}: fly lands ${f.line.flyX} m out`);
  }
});

test('wide arc and no crisp stop: domed tip path, tall loop', () => {
  const wide = shown('wide-arc');
  assert.ok(wide.tip.domeCm > clean.tip.domeCm + 15, `dome ${wide.tip.domeCm} cm`);
  assert.ok(wide.line.loopHeightCm > clean.line.loopHeightCm + 100, `loop ${wide.line.loopHeightCm} cm`);
  const soft = shown('no-stop');
  assert.ok(soft.line.loopHeightCm > clean.line.loopHeightCm + 40, `loop ${soft.line.loopHeightCm} cm`);
});

test('pause: too short tails (the old rule\'s 0.70 s too), too long drops the line behind', () => {
  for (const id of ['pause-short', 'pause-old-rule']) {
    const f = shown(id);
    assert.ok(f.back.unrollAtFwdStart < 0.8, `${id}: back cast ${f.back.unrollAtFwdStart} unrolled`);
    assert.ok(f.line.tailCm > 12, `${id}: tail ${f.line.tailCm} cm`);
  }
  const long = shown('pause-long');
  assert.ok(long.back.lowInPause < clean.back.lowInPause - 1, `line fell to ${long.back.lowInPause} m`);
  assert.ok(long.back.groundBehindM > 0.8, `${long.back.groundBehindM} m of line on the water behind`);
});

test('back stop too far back: the line hits the water behind', () => {
  const f = shown('back-too-far');
  assert.equal(clean.back.groundBehindM, 0);
  assert.ok(f.back.lowInPause < 0.05 && f.back.groundBehindM > 1.5, `${f.back.groundBehindM} m of line on the water behind`);
  assert.ok(f.line.flyX < clean.line.flyX - 0.6);
});

test('pickup with the tip high: a short back cast, not unrolled when the power comes on', () => {
  const f = shown('pickup-high');
  assert.ok(f.back.reach > clean.back.reach + 2, `back cast ${f.back.reach} vs ${clean.back.reach} m`);
  assert.ok(f.back.unrollAtPower < 0.85, `back cast ${f.back.unrollAtPower} unrolled when the power comes on`);
});

test('underpowered: at 0.45 of the standard power the cast lands short', () => {
  const f = shown('underpower');
  assert.ok(f.line.flyX < clean.line.flyX - 2, `fly lands ${f.line.flyX} m out`);
  assert.ok(f.line.straight < 0.7, `laid out ${f.line.straight}`);
});

test('fixed stroke, more line: the loop shrinks, and with enough line it tails', () => {
  const f = fault('fixed-arc-more-line');
  const at = (L) => runCast(f.spec(L));
  const short = at(6), long = at(12), longest = at(13.5);
  assert.ok(short.line.loopHeightCm > clean.line.loopHeightCm + 20, `6 m: loop ${short.line.loopHeightCm} cm`);
  assert.ok(long.line.loopHeightCm < clean.line.loopHeightCm - 30, `12 m: loop ${long.line.loopHeightCm} cm`);
  assert.ok(longest.line.tailCm > 25, `13.5 m: tail ${longest.line.tailCm} cm`);
});

test('line hand (low confidence): early haul tails, early shoot collapses, late shoot shoots nothing', () => {
  const f = fault('haul-timing');
  const timed = runCast({}, { lineHand: f.refLineHand });
  const early = shown('haul-timing');
  assert.equal(timed.line.tailCm, 0);
  assert.ok(early.line.tailCm > 2, `tail ${early.line.tailCm} cm`);
  assert.ok(early.tip.domeCm > timed.tip.domeCm + 6, `tip dome ${early.tip.domeCm} vs ${timed.tip.domeCm} cm`);
  assert.ok(early.line.peakFly < timed.line.peakFly - 1.5);
  const s = fault('shoot-early');
  for (const rig of [{}, { runningLine: true }]) {
    const good = runCast({}, { lineHand: s.refLineHand, rig });
    const tooEarly = shown('shoot-early', rig);
    const tooLate = shown('shoot-late', rig);
    assert.ok(tooEarly.line.shot > 2 && tooEarly.line.flyX < good.line.flyX - 5, `shot ${tooEarly.line.shot} m, fly ${tooEarly.line.flyX} m`);
    assert.ok(tooLate.line.shot < 0.5 * good.line.shot, `shot ${tooLate.line.shot} vs ${good.line.shot} m`);
  }
});

// Faults the model does not show as instructors describe them. If one of these
// starts failing, the model has changed: rerun scripts/faults.mjs and revisit
// the verdict in src/faults.js.
test('not reproduced as described: overpowering adds no counterflex, early power and a flat hand path do not tail', () => {
  const over = shown('overpower');
  assert.equal(fault('overpower').verdict, 'reproduced-differently');
  assert.ok(over.rod.counterflexCm < clean.rod.counterflexCm + 5, `counterflex ${over.rod.counterflexCm} vs ${clean.rod.counterflexCm} cm`);
  assert.ok(over.tip.dipCm > clean.tip.dipCm + 8, `tip dip ${over.tip.dipCm} cm`);
  assert.ok(over.line.loopHeightCm < clean.line.loopHeightCm - 15);
  for (const id of ['early-power', 'flat-hand-path']) {
    assert.equal(fault(id).verdict, 'not-reproduced');
    assert.ok(shown(id).line.tailCm < 5, id);
  }
});
