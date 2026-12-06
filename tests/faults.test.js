// The fault gallery (src/faults.js, src/measure.js): the standard cast as the
// reference, and every fault marked reproduced, one cast each at the level
// the gallery shows. scripts/faults.mjs measures the same things over fifteen
// strokes; the margins here are a third to a half of those effects, so a
// retuned model that loses a fault fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRig, step, layOut, lineOutOf, LUMP_LINE_HAND } from '../src/rodline.js';
import { standardCast, standardVersion } from '../src/standard.js';
import { buildCast, STANDARD_ID } from '../src/casts.js';
import { castScript, prepare, FAULTS, CLEAN, REFERENCE_CAST, STANDARD, judge } from '../src/faults.js';
import { runCast, hollowDepth, FRAME, SETTLE_FRAMES } from '../src/measure.js';

const fault = (id) => FAULTS.find((f) => f.id === id);
const HISTORY = /\b(earlier|previous(ly)?|superseded|old(er)?|used to|no longer|replaced|former(ly)?|original(ly)?|legacy|first (searched|standard|cast))\b/i;
const shown = (id, rig) => {
  const f = fault(id);
  return runCast(f.spec(f.show), { lineHand: f.windows(f.show), rig });
};
const bare = (res) => { const { settled, rec, ...rest } = res; return JSON.stringify(rest); };

// One standard cast shared by the comparisons below.
const clean = runCast();

test('castScript with no options is the standard cast, to the bit; cast: <id> is that registered version', () => {
  const hand = { x: 0, y: 1.3 };
  assert.equal(STANDARD, STANDARD_ID);
  assert.equal(STANDARD, standardVersion(9));
  for (const o of [{}, { power: 0.85, pauseAdd: -0.08 }, { power: 1.15, pauseAdd: 0.08 }]) {
    const a = standardCast(1.55, hand, { lineOut: 9, ...o });
    const b = castScript(1.55, hand, o);
    assert.equal(a.end, b.end);
    assert.equal(a.stops.fwd, b.stops.fwd);
    assert.deepEqual(a.start, b.start);
    for (let t = 1.4; t < a.end + 0.2; t += 0.0037) assert.deepEqual(a.at(t), b.at(t));
  }
  for (const id of ['cast-0-scripted', 'cast-1-clean-loop', 'cast-2-high-back']) {
    const a = buildCast(id, 1.55, hand, { lineOut: 9 });
    const b = castScript(1.55, hand, { cast: id });
    assert.equal(a.stops.fwd, b.stops.fwd);
    assert.equal(b.kind, id);
    for (let t = 1.4; t < a.end + 0.2; t += 0.0037) assert.deepEqual(a.at(t), b.at(t));
  }
});

test('a fault that changes the forward stroke leaves the back cast and the pause standard', () => {
  const hand = { x: 0, y: 1.3 };
  const std = castScript(1.55, hand, {});
  for (const id of ['early-power', 'creep-punch', 'narrow-arc', 'wide-arc', 'overpower', 'underpower', 'no-stop', 'flat-hand-path']) {
    const f = fault(id);
    const c = castScript(1.55, hand, f.spec(f.show));
    assert.ok(Math.abs(c.stops.back - std.stops.back) < 1e-9, `${id}: back stop moved`);
    for (let t = 1.5; t <= std.stops.back; t += 0.0041) {
      const p = c.at(t), q = std.at(t);
      assert.ok(Math.abs(p.a - q.a) < 1e-9 && Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9, `${id}: back cast differs at ${t}`);
    }
  }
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

test('the reference is the standard cast, its measures agree with its record in casts/, and nothing carries over between casts', () => {
  // The same cast driven directly, as tests/standard.test.js does.
  const r = makeRig({ lineOut: 9 });
  const start = standardCast(0, r.o.hand, { lineOut: 9 }).start;
  r.hand = { ...start };
  layOut(r);
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => start);
  const t0 = r.time + 0.05;
  const c = standardCast(t0, r.o.hand, { lineOut: lineOutOf(r) });
  while (r.time < c.end + 1.5 || (r.y[r.n - 1] >= 0.05 && r.time < c.end + 4.5)) step(r, FRAME, (t) => (t < t0 ? start : c.at(t)));
  assert.equal(Number(r.x[r.n - 1].toFixed(2)), clean.line.flyX);

  const rec = JSON.parse(readFileSync(new URL(`../casts/${STANDARD}/9m.json`, import.meta.url), 'utf8')).measures;
  const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} here, ${b} in the record`);
  assert.equal(clean.stroke.kind, STANDARD);
  near(clean.line.flyX, rec.flyX.plain, 0.01, 'fly lands');
  near(clean.tip.dipCm, rec.tipDipCm.plain, 0.2, 'tip-path dip');
  near(clean.line.loopHeightCm, rec.loopCm.plain, 0.2, 'loop height');
  near(clean.line.tailCm, rec.tailEarlyCm.plain, 0.1, 'tail');
  near(clean.back.lowAfterFwdStart, rec.backClearAfterStop.plain, 0.01, 'lowest line behind after the stop');
  assert.ok(clean.line.straight >= 0.9 && clean.back.unrollAtPower >= 0.95);

  // A fault that shoots line, then the standard cast again.
  const between = shown('shoot-early');
  assert.ok(between.line.out > 11);
  const again = runCast();
  assert.equal(bare(again), bare(clean));
  assert.deepEqual(again.settled, clean.settled);
  assert.deepEqual(between.settled, clean.settled);
});

test('exports: CLEAN and FAULTS carry the fields a renderer needs, and build() drives a rig', () => {
  assert.equal(REFERENCE_CAST, CLEAN);
  for (const f of [CLEAN, ...FAULTS]) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(typeof f.title === 'string' && f.title.length > 3, f.id);
    for (const k of ['motion', 'pattern']) assert.ok(typeof f[k] === 'string' && f[k].length > 10, `${f.id}.${k}`);
    assert.ok(['reproduced', 'reproduced-differently', 'not-reproduced'].includes(f.verdict), f.id);
    assert.ok(['normal', 'low'].includes(f.confidence), f.id);
    // The wording rule: the reference is the standard cast, never a "clean" one.
    assert.ok(!/\bclean\b/i.test(f.motion.replace(/cast-1-clean-loop/g, '') + f.pattern), `${f.id}: says "clean"`);
    if (f.verdict === 'not-reproduced') assert.match(f.pattern, /model fails to reproduce/, f.id);
    // No project history on the page: each entry is described as a caster would see it.
    assert.ok(!HISTORY.test(`${f.title} ${f.motion} ${f.pattern}`), `${f.id}: history wording`);
    assert.ok(!HISTORY.test(f.id.replace(/-/g, ' ')), `${f.id}: history in the id`);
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

// The faults marked reproduced, one cast each at the level the gallery shows.
test('cast-0-scripted, against the standard: a tailing-shaped crossing of about 94 cm', () => {
  const f = shown('short-pause-short-stroke');
  assert.equal(f.stroke.kind, 'cast-0-scripted');
  assert.ok(f.back.unrollAtPower < 0.9, `back cast ${f.back.unrollAtPower} unrolled when the power comes on`);
  assert.ok(Math.abs(f.line.tailCm - 94.4) < 3 && f.line.tailShape === 'dip', `tail ${f.line.tailCm} cm, ${f.line.tailShape}`);
});

test('creep, punched creep and a narrow arc: the tip path dips and the fly leg crosses', () => {
  for (const [id, dip, tail] of [['creep', 6, 5], ['creep-punch', 10, 5], ['narrow-arc', 10, 20]]) {
    const f = shown(id);
    assert.ok(f.tip.dipCm > clean.tip.dipCm + dip, `${id}: tip dip ${f.tip.dipCm} cm`);
    assert.ok(f.line.tailCm > tail, `${id}: tail ${f.line.tailCm} cm`);
  }
  assert.equal(shown('creep').line.tailShape, 'dip');
});

test('wide arc and no crisp stop: domed tip path, tall loop', () => {
  const wide = shown('wide-arc');
  assert.ok(wide.tip.domeCm > clean.tip.domeCm + 8, `dome ${wide.tip.domeCm} cm`);
  assert.ok(wide.line.loopHeightCm > clean.line.loopHeightCm + 80, `loop ${wide.line.loopHeightCm} cm`);
  const soft = shown('no-stop');
  assert.ok(soft.line.loopHeightCm > clean.line.loopHeightCm + 25, `loop ${soft.line.loopHeightCm} cm`);
});

test('timing: too soon cracks the fly, a 0.3 s cut and the scripted pause cross, too late drops the back cast', () => {
  // At the level shown (0.45 s cut) the crack is the robust effect: the fly
  // peaks 48 m/s against 29 on this stroke, and faster on all fifteen strokes
  // of the family (by 5 to 33 m/s). The fly leg crosses on only 8 of those
  // fifteen (2.3 cm here), so no crossing is asserted at that level.
  const soon = shown('pause-short');
  assert.ok(soon.back.unrollAtPower < 0.8 && soon.line.peakFly > clean.line.peakFly + 10, `fly peak ${soon.line.peakFly} m/s`);
  // A 0.3 s cut does cross: 15 cm here in the tailing-loop shape, and 8 to
  // 18 cm on all fifteen strokes of the family.
  const cut = runCast(fault('pause-short').spec(-0.3));
  assert.ok(cut.line.tailCm > 6 && cut.line.tailShape === 'dip', `0.3 s cut: tail ${cut.line.tailCm} cm, ${cut.line.tailShape}`);
  assert.ok(shown('pause-quarter-short').line.tailCm > 4);
  const late = shown('pause-long');
  assert.ok(late.back.lowInPause < clean.back.lowInPause - 1, `line fell to ${late.back.lowInPause} m`);
  assert.ok(late.back.lowAfterFwdStart < 0.2, `line ${late.back.lowAfterFwdStart} m up as the fly leg comes through`);
});

test('back cast: stop too far back puts it on the water; cast-1 lets it fall; cast-2 keeps it high', () => {
  assert.equal(clean.back.groundBehindM, 0);
  const far = shown('back-too-far');
  assert.ok(far.back.lowInPause < 0.05 && far.back.groundBehindM > 1, `${far.back.groundBehindM} m of line on the water behind`);
  const falls = shown('back-cast-falls');
  assert.ok(falls.back.lowAfterFwdStart < 0.5 && falls.back.dropInPause > 0.5, `line ${falls.back.lowAfterFwdStart} m up after the stop`);
  assert.equal(falls.line.tailCm, 0);
  const high = shown('back-cast-high');
  assert.ok(high.back.lowestBehind > clean.back.lowestBehind + 0.5, `lowest behind ${high.back.lowestBehind} m`);
});

test('pickup with the tip high: a short back cast, not unrolled when the power comes on', () => {
  const f = shown('pickup-high');
  assert.ok(f.back.reach > clean.back.reach + 3, `back cast ${f.back.reach} vs ${clean.back.reach} m`);
  assert.ok(f.back.unrollAtPower < 0.7, `back cast ${f.back.unrollAtPower} unrolled when the power comes on`);
  assert.ok(f.line.flyX < clean.line.flyX - 1);
});

test('underpowered: at 0.45 of the standard power the cast lands short', () => {
  const f = shown('underpower');
  assert.ok(f.line.flyX < clean.line.flyX - 2 && f.line.straight < 0.75, `fly lands ${f.line.flyX} m out, ${f.line.straight} straight`);
});

test('verdicts are what the committed numbers give: no written verdict can drift from faults/faults.json', () => {
  const J = JSON.parse(readFileSync(new URL('../faults/faults.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(J.faults), FAULTS.map((f) => f.id));
  assert.equal(J.standardCast.id, STANDARD, 'faults.json was generated against the standard cast');
  for (const f of FAULTS) {
    const d = J.faults[f.id];
    assert.equal(judge(f.id, d), f.verdict, `${f.id}: the numbers give ${judge(f.id, d)}`);
    assert.equal(d.verdict, f.verdict, `${f.id}: faults.json carries another verdict`);
    assert.equal(d.pattern, f.pattern, `${f.id}: faults.json carries other wording; rerun scripts/faults.mjs`);
  }
});

// The model does not show a well-timed haul adding distance robustly. On this
// stroke it lands 15.00 m against 14.77 m for the same release with no haul
// (+0.23 m); over the fifteen strokes of the family the hauled cast lands 14.84
// to 15.11 m and the unhauled one 13.05 to 15.35 m (faults/faults.json,
// referenceVsHold of haul-timing and of shoot-early), so the haul is ahead by
// 0.29 m on average and behind on some strokes. What the haul does robustly is
// add fly speed (32.2 against 29.1 m/s here), and an early haul gives that
// back (27.5 m/s) for 0.2 m of distance (0.04 to 0.7 m over the family). If
// the first assertion below fails because the haul adds more, the verdict and
// text of haul-timing in src/faults.js need revisiting.
test('the well-timed haul adds fly speed and little distance; an early one gives the speed back', () => {
  const f = fault('haul-timing');
  const shootOnly = runCast({}, { lineHand: fault('shoot-early').refLineHand });
  const timed = runCast({}, { lineHand: f.refLineHand });
  const early = shown('haul-timing');
  assert.ok(Math.abs(timed.line.flyX - shootOnly.line.flyX) < 0.5, `haul ${timed.line.flyX} vs shoot alone ${shootOnly.line.flyX} m`);
  assert.ok(timed.line.flyX > clean.line.flyX + 0.8, `haul and release ${timed.line.flyX} vs line held ${clean.line.flyX} m`);
  assert.ok(timed.line.peakFly > shootOnly.line.peakFly + 1.5, `fly peak ${timed.line.peakFly} vs ${shootOnly.line.peakFly} m/s`);
  assert.ok(early.line.peakFly < timed.line.peakFly - 2, `early haul: fly peak ${early.line.peakFly} m/s`);
  assert.ok(early.line.flyX < timed.line.flyX && early.line.flyX > timed.line.flyX - 0.5, `early haul ${early.line.flyX} vs ${timed.line.flyX} m`);
  assert.equal(fault('haul-timing').verdict, 'reproduced-differently');
  assert.ok(early.line.minOut < 8.8, 'the haul takes line in');
});

test('line hand (low confidence): early shoot collapses, late shoot shoots little, with both line-hand options', () => {
  const s = fault('shoot-early');
  for (const rig of [{}, LUMP_LINE_HAND]) {
    const good = runCast({}, { lineHand: s.refLineHand, rig });
    const tooEarly = shown('shoot-early', rig);
    const tooLate = shown('shoot-late', rig);
    assert.ok(tooEarly.line.shot > 2 && tooEarly.line.flyX < good.line.flyX - 4, `shot ${tooEarly.line.shot} m, fly ${tooEarly.line.flyX} m`);
    assert.ok(tooLate.line.shot < 0.4 * good.line.shot, `shot ${tooLate.line.shot} vs ${good.line.shot} m`);
  }
});

// Faults the model fails to reproduce as casters describe them. If one of
// these starts failing, the model has changed: rerun scripts/faults.mjs and
// revisit the verdict in src/faults.js.
test('open problems: early power, overpowering, a low back cast and a fixed arc with more line', () => {
  const early = shown('early-power');
  assert.equal(fault('early-power').verdict, 'not-reproduced');
  assert.ok(early.line.tailCm < 5 && early.tip.dipCm < clean.tip.dipCm, `tail ${early.line.tailCm} cm, tip dip ${early.tip.dipCm} cm`);
  assert.ok(early.line.loopHeightCm > clean.line.loopHeightCm + 50);
  const over = shown('overpower');
  assert.equal(fault('overpower').verdict, 'reproduced-differently');
  assert.ok(over.rod.counterflexCm < clean.rod.counterflexCm + 3, `counterflex ${over.rod.counterflexCm} vs ${clean.rod.counterflexCm} cm`);
  assert.ok(over.tip.dipCm > clean.tip.dipCm + 10, `tip dip ${over.tip.dipCm} cm`);
  const low = shown('back-cast-low');
  assert.equal(fault('back-cast-low').verdict, 'not-reproduced');
  assert.ok(low.back.lowestBehind > 0.5 && low.back.groundBehindM === 0, `lowest behind ${low.back.lowestBehind} m`);
  const f = fault('fixed-arc-more-line');
  assert.equal(f.verdict, 'not-reproduced');
  const long = runCast(f.spec(12));
  assert.ok(long.line.loopHeightCm < clean.line.loopHeightCm - 20 && long.line.tailCm < 5, `12 m: loop ${long.line.loopHeightCm} cm, tail ${long.line.tailCm} cm`);
});
