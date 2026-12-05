import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, step } from '../src/rodline.js';
import { overheadCast } from '../src/stroke.js';
import { buildCast, FAULTS, CLEAN } from '../src/faults.js';
import { runCast, hollowDepth, FRAME, SETTLE_FRAMES } from '../src/measure.js';

const fault = (id) => FAULTS.find((f) => f.id === id);
const shown = (id) => {
  const f = fault(id);
  return runCast(f.spec(f.show), { lineHand: f.windows(f.show) });
};
const bare = (res) => { const { settled, rec, ...rest } = res; return JSON.stringify(rest); };

// One clean cast shared by the comparisons below.
const clean = runCast();

test('buildCast with no options is overheadCast, to the bit', () => {
  const hand = { x: 0, y: 1.3, a: 0.26 };
  for (const o of [{}, { power: 0.85, pauseAdd: -0.08 }, { power: 1.15, pauseAdd: 0.08 }]) {
    const a = overheadCast(1.55, hand, { lineOut: 9, ...o });
    const b = buildCast(1.55, hand, { lineOut: 9, ...o });
    assert.equal(a.end, b.end);
    assert.equal(a.keys[4].t, b.keys[4].t);
    for (let t = 1.4; t < a.end + 0.2; t += 0.00037) {
      const p = a.at(t);
      const q = b.at(t);
      assert.ok(p.a === q.a && p.x === q.x && p.y === q.y, `hand differs at ${t}`);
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

test('clean reference: the shipped cast, and nothing carries over between casts', () => {
  // The same cast driven directly by overheadCast, as tests/cast.test.js does.
  const r = makeRig({ lineOut: 9 });
  const h0 = { ...r.hand };
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => h0);
  const t0 = r.time + 0.05;
  const c = overheadCast(t0, h0, { lineOut: 9 });
  while (r.time < c.end + 1.5) step(r, FRAME, (t) => (t < t0 ? h0 : c.at(t)));
  assert.equal(Number(r.x[r.n - 1].toFixed(2)), clean.line.flyX);

  assert.ok(Math.abs(clean.line.flyX - 13.05) < 0.05, `fly lands ${clean.line.flyX} m out`);
  assert.ok(Math.abs(clean.line.peakFly - 31.1) < 0.5, `fly peak ${clean.line.peakFly} m/s`);
  assert.ok(Math.abs(clean.rod.counterflexCm - 66.2) < 2, `counterflex ${clean.rod.counterflexCm} cm`);
  assert.equal(clean.stroke.arcDeg, 58);
  assert.equal(clean.stroke.pauseS, 0.7);
  assert.equal(clean.line.out, 9);

  // A fault that shoots line and moves the hand, then the clean cast again.
  const between = shown('shoot-early');
  assert.ok(between.line.out > 12);
  const again = runCast();
  assert.equal(bare(again), bare(clean));
  assert.deepEqual(again.settled, clean.settled);
  assert.deepEqual(between.settled, clean.settled);
});

test('exports: CLEAN and FAULTS carry the fields a renderer needs, and build() drives a rig', () => {
  for (const f of [CLEAN, ...FAULTS]) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const k of ['title', 'motion', 'pattern']) assert.ok(typeof f[k] === 'string' && f[k].length > 10, `${f.id}.${k}`);
    assert.ok(['reproduced', 'reproduced-differently', 'not-reproduced'].includes(f.verdict), f.id);
    assert.ok(['normal', 'low'].includes(f.confidence), f.id);
    const rig = makeRig(f.rigOptions);
    const b = f.build(rig);
    assert.ok(typeof b.at === 'function' && b.stop > rig.time && b.end > b.stop, f.id);
    assert.ok(b.lineHandAt === null || typeof b.lineHandAt === 'function', f.id);
    const p = b.at(b.stop);
    assert.ok(Number.isFinite(p.a) && Number.isFinite(p.x) && Number.isFinite(p.y), f.id);
  }
  assert.equal(new Set(FAULTS.map((f) => f.id)).size, FAULTS.length);
  // CLEAN.build on a settled rig is the reference cast.
  const r = makeRig(CLEAN.rigOptions);
  const h0 = { ...r.hand };
  for (let f = 0; f < SETTLE_FRAMES; f++) step(r, FRAME, () => h0);
  const b = CLEAN.build(r);
  while (r.time < b.end + 1.5) step(r, FRAME, b.at);
  assert.equal(Number(r.x[r.n - 1].toFixed(2)), clean.line.flyX);
});

// The faults marked reproduced, one cast each at the level the gallery shows.
// Margins are a third to a half of the effect scripts/faults.mjs measures over
// fifteen strokes, so a retuned model that loses a fault fails here.
test('early power: the rod bends hardest early, the tip path hollows and the tail deepens', () => {
  const f = shown('early-power');
  assert.ok(f.rod.loadAt < 0.55 && clean.rod.loadAt > 0.65, `hardest bend at ${f.rod.loadAt} vs ${clean.rod.loadAt}`);
  assert.ok(f.tip.dipCm > clean.tip.dipCm + 6, `tip dip ${f.tip.dipCm} vs ${clean.tip.dipCm} cm`);
  assert.ok(f.line.tailCm > clean.line.tailCm + 10, `tail ${f.line.tailCm} vs ${clean.line.tailCm} cm`);
  assert.ok(f.line.loopHeightCm > clean.line.loopHeightCm + 20);
});

test('creep with a punched stroke, and a narrow arc: hollow tip path, collapsed cast', () => {
  for (const id of ['creep-punch', 'narrow-arc']) {
    const f = shown(id);
    assert.ok(f.tip.dipCm > clean.tip.dipCm + 6, `${id}: tip dip ${f.tip.dipCm} cm`);
    assert.ok(f.line.tailCm > clean.line.tailCm + 15, `${id}: tail ${f.line.tailCm} cm`);
    assert.ok(f.line.flyX < 9, `${id}: fly lands ${f.line.flyX} m out`);
  }
});

test('wide arc and no crisp stop: domed tip path, tall loop', () => {
  const wide = shown('wide-arc');
  assert.ok(wide.tip.domeCm > clean.tip.domeCm + 25, `dome ${wide.tip.domeCm} cm`);
  assert.ok(wide.line.loopHeightCm > clean.line.loopHeightCm + 60, `loop ${wide.line.loopHeightCm} cm`);
  const soft = shown('no-stop');
  assert.ok(soft.tip.domeCm > clean.tip.domeCm + 20, `dome ${soft.tip.domeCm} cm`);
  assert.ok(soft.line.loopHeightCm > clean.line.loopHeightCm + 30, `loop ${soft.line.loopHeightCm} cm`);
});

test('pause: too short cuts the back cast off and cracks the fly, too long drops the line behind', () => {
  const short = shown('pause-short');
  assert.ok(short.back.reach > clean.back.reach + 1.5, `back cast reached ${short.back.reach} m`);
  assert.ok(short.line.peakFly > clean.line.peakFly + 20, `fly peak ${short.line.peakFly} m/s`);
  const long = shown('pause-long');
  assert.ok(long.back.lowestBehind < clean.back.lowestBehind - 1, `line fell to ${long.back.lowestBehind} m`);
  assert.ok(long.line.flyX < clean.line.flyX - 0.4, `fly lands ${long.line.flyX} m out`);
});

test('back stop too far back: the line hits the water behind', () => {
  const f = shown('back-too-far');
  assert.equal(clean.back.groundBehindM, 0);
  assert.ok(f.back.groundBehindM > 0.3, `${f.back.groundBehindM} m of line on the water behind`);
  assert.ok(f.line.flyX < clean.line.flyX - 2);
});

test('pickup with the tip high: a short, low back cast and a short forward cast', () => {
  const f = fault('pickup-high');
  const low = runCast(f.spec(f.refLevel));
  const high = shown('pickup-high');
  assert.ok(high.back.reach > low.back.reach + 3, `back cast ${high.back.reach} vs ${low.back.reach} m`);
  assert.ok(high.line.flyX < low.line.flyX - 0.5, `fly ${high.line.flyX} vs ${low.line.flyX} m`);
});

test('underpowered: at 0.3 of clean power the cast lands short', () => {
  const f = shown('underpower');
  assert.ok(f.line.flyX < clean.line.flyX - 2, `fly lands ${f.line.flyX} m out`);
  assert.ok(f.line.peakFly < clean.line.peakFly - 4);
});

test('shoot (low confidence): early collapses the cast, late shoots nothing', () => {
  const early = shown('shoot-early');
  assert.ok(early.line.shot > 2.5 && early.line.flyX < 9, `shot ${early.line.shot} m, fly ${early.line.flyX} m`);
  const late = shown('shoot-late');
  assert.ok(late.line.shot < 0.1, `shot ${late.line.shot} m`);
});

// A fault the model does not show. If this starts failing, the model has
// changed: rerun scripts/faults.mjs and revisit the verdict in src/faults.js.
test('overpowered (not reproduced): counterflex barely grows at twice the power', () => {
  const f = shown('overpower');
  assert.equal(fault('overpower').verdict, 'not-reproduced');
  assert.ok(Math.abs(f.rod.counterflexCm - clean.rod.counterflexCm) < 10, `counterflex ${f.rod.counterflexCm} vs ${clean.rod.counterflexCm} cm`);
  assert.ok(f.line.rodLegTensionN > clean.line.rodLegTensionN, 'tension rises instead of falling');
});
