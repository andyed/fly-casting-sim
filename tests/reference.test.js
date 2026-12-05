// Numbers quoted on the technical reference page (reference/index.html) that
// are not already constants in the code or values in essay/figures.json.
// Each test recomputes one group from the model and holds it to the figure the
// page prints, so the page cannot drift from the code unnoticed. Run with
// REFERENCE_PRINT=1 to print the values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, layOut, step, lineOutOf, lineProps, DEFAULTS } from '../src/rodline.js';
import { casterCast } from '../src/caster.js';
import { runCaster } from '../src/caster-run.js';
import { standardOptions, standardStart } from '../src/standard.js';

const say = (...a) => { if (process.env.REFERENCE_PRINT) console.log(...a); };
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what}: ${v} (page says ${want}, tolerance ${tol})`);

test('reference page: the rig as discretised (nodes, masses, joint stiffness)', () => {
  const r = makeRig({});
  assert.equal(r.tip, 13); // 14 rod nodes, 0 to 13
  assert.equal(r.n, 92); // + 60 line and 18 leader segments
  near(r.segLen[1], 0.2075, 1e-9, 'rod segment length, m');
  const rodMass = (rig) => { let m = 0; for (let k = 0; k < rig.tip; k++) m += rig.segMu[k] * rig.segLen[k]; return m * 1000; };
  near(rodMass(r), 52.8, 0.05, 'fitted rod mass, g');
  near(rodMass(makeRig({ rod: 'tube' })), 58.9, 0.05, 'tube rod mass, g');
  let line = 0, leader = 0;
  for (let k = r.tip; k < r.n - 1; k++) {
    if ((r.lc[k] + r.lc[k + 1]) / 2 >= 0) line += r.segMu[k] * r.segLen[k]; else leader += r.segMu[k] * r.segLen[k];
  }
  near(line * 1000, 8.95, 0.01, '9 m of line, g');
  near(leader * 1000, 0.225, 0.002, 'leader, g');
  near(r.mass[r.tip] * 1000, 0.551, 0.002, 'tip node mass, g');
  near(r.bendK[1], 129.8, 0.1, 'joint stiffness at the top of the grip, N·m/rad');
  near(r.bendK[r.tip - 1], 0.423, 0.001, 'joint stiffness one node below the tip, N·m/rad');
  // The first 30 ft of line: 140 grains is 9.072 g.
  let g = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) g += (lineProps(DEFAULTS, ((i + 0.5) / N) * 9.144)[0] * 9.144) / N;
  near(g * 1000, 9.067, 0.002, 'first 30 ft of line, g');
  // The stripping guide snaps to a rod node.
  const t = makeRig({ runningLine: true });
  let d = 0;
  for (let i = 0; i < t.guide0; i++) d += t.segLen[i];
  assert.equal(t.guide0, 3);
  near(d, 0.665, 1e-3, 'stripping guide from the butt, m');
  say('rig', { rodMass: rodMass(r), line: line * 1000, leader: leader * 1000, tipNode: r.mass[r.tip] * 1000, first30ft: g * 1000 });
});

// Free decay of the first mode: the rod clamped level by the grip, bent by a
// weight on the tip-top, let go. Damping ratio from the swing lost per half
// cycle (half cycles 2 to 7).
function freeDecay(grams, opts = {}) {
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, tipLoad: (grams / 1000) * 9.81, ...opts });
  r.hand.a = 0;
  layOut(r);
  const h = () => r.hand;
  const damping = r.o.rodDamping;
  r.o.rodDamping = 0.05; // settle quickly under the weight
  for (let f = 0; f < 600; f++) step(r, 1 / 60, h);
  for (let i = 0; i < r.n; i++) r.vx[i] = r.vy[i] = 0;
  const y0 = r.y[r.tip];
  r.o.tipLoad = 0;
  r.o.rodDamping = damping;
  const dt = 1 / 240;
  const ys = [];
  for (let f = 0; f < 6 / dt; f++) { step(r, dt, h); ys.push(r.y[r.tip]); }
  const tail = ys.slice(-240);
  const rest = (Math.max(...tail) + Math.min(...tail)) / 2;
  const peaks = []; // alternate sides, at least 0.08 s apart: first mode only
  for (let i = 1; i < ys.length - 1; i++) {
    if ((ys[i] - ys[i - 1]) * (ys[i + 1] - ys[i]) >= 0) continue;
    const a = ys[i] - rest;
    const last = peaks.at(-1);
    if (!last || (i * dt - last.t > 0.08 && Math.sign(a) !== Math.sign(last.a))) peaks.push({ t: i * dt, a });
  }
  const amps = [rest - y0, ...peaks.map((p) => Math.abs(p.a))];
  const d = Math.log(amps[2] / amps[8]) / 6;
  return { start: amps[0], hz: 1 / (peaks[3].t - peaks[1].t), zeta: d / Math.hypot(Math.PI, d), halfCycleRatio: amps[3] / amps[2] };
}

test('reference page: the bare rod rings with a damping ratio near 0.12, and near 0.02 from air drag alone', () => {
  const shipped = freeDecay(25);
  const noDamping = freeDecay(25, { rodDamping: 0 });
  const noDrag = freeDecay(25, { rodDamping: 0, cn: 0, ct: 0 });
  say('free decay', { shipped, noDamping, noDrag });
  near(shipped.start, 0.39, 0.01, 'tip let go from, m');
  near(shipped.zeta, 0.124, 0.006, 'damping ratio as shipped');
  near(shipped.hz, 3.12, 0.08, 'first mode in free decay, Hz');
  near(noDamping.zeta, 0.023, 0.006, 'damping ratio with rodDamping 0');
  assert.ok(Math.abs(noDrag.zeta) < 0.006, `damping ratio with no damping and no air drag: ${noDrag.zeta}`);
  // Stiffness-proportional damping with relaxation time c: zeta = c * omega / 2.
  near(DEFAULTS.rodDamping * 2 * Math.PI * 3.2 / 2, 0.12, 0.002, 'c * omega / 2 at 3.2 Hz');
});

test('reference page: the standard cast at 9 m, timing against rod-straight', () => {
  const m = runCaster(standardOptions(9));
  say('standard cast, 9 m', m);
  near(m.rotPeak, 344, 1, 'peak butt rotation, deg/s');
  near(m.rotPeakBeforeRsp, 0.127, 0.003, 'peak rotation before rod-straight, s');
  near(m.bendBeforeRsp, 0.104, 0.003, 'largest tip offset before rod-straight, s');
  near(m.counterAfterRsp, 0.05, 0.003, 'counterflex after rod-straight, s');
  near(m.straightAt - m.tipSpeedAt, 0.002, 0.0025, 'tip speed peak before rod-straight, s');
  near(m.tipSpeedAtRsp, 19.7, 0.1, 'tip speed at rod-straight, m/s');
  near(m.loadCm, 109.6, 0.5, 'rod load (tip offset), cm');
  near(m.counterCm, 49.9, 0.5, 'counterflex (tip offset), cm');
  near(m.counterCm / m.loadCm, 0.46, 0.01, 'counterflex over load');
  near(m.halfCycle, 1.74, 0.01, 'back stop to forward stop, s');
  near(m.fwdTime, 0.566, 0.002, 'forward stroke, s');
  near(m.pause, 1.17, 1e-9, 'pause, s');
  near(m.layout, 0.93, 0.005, 'layout');
  near(m.loopCm, 90, 2, 'loop height, cm');
  near(m.tipDipCm, 3.4, 0.3, 'tip path dip in the power stroke, cm');
  near(m.peakFly, 28.4, 0.1, 'peak fly speed, m/s');
  assert.equal(m.tailCm, 0);
  assert.equal(m.stretch, 1); // no hand limit binds at 9 m
});

test('reference page: the standard cast lays out to 12 m of line and not beyond; the hand limits bind at 12 m', () => {
  const at = (L) => runCaster(standardOptions(L));
  const m12 = at(12), m13 = at(13.5), m15 = at(15);
  say('layout', { 12: m12.layout, 13.5: m13.layout, 15: m15.layout });
  near(m12.layout, 0.96, 0.01, 'layout at 12 m');
  near(m13.layout, 0.63, 0.03, 'layout at 13.5 m');
  near(m15.layout, 0.19, 0.03, 'layout at 15 m');
  const c = casterCast(0, DEFAULTS.hand, standardOptions(12));
  near(c.stretch.back, 1.19, 0.01, 'time stretch on the 12 m back cast');
  near(c.stretch.forward, 1.10, 0.01, 'time stretch on the 12 m forward cast');
  near(c.peaks.forward.handAccel, 60, 0.2, 'hand acceleration on the 12 m forward cast, m/s²');
});

test('reference page: the standard cast starts from a line at rest', () => {
  const r = makeRig({});
  const s = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...s };
  layOut(r);
  for (let f = 0; f < 90; f++) step(r, 1 / 60, () => s);
  let v = 0;
  for (let i = r.tip + 1; i < r.n; i++) v = Math.max(v, Math.hypot(r.vx[i], r.vy[i]));
  say('fastest line node after settling, m/s', v);
  assert.ok(v < 0.01, `fastest line node after 90 settling frames: ${v} m/s`);
  near((s.a * 180) / Math.PI, -19.2, 0.1, 'start angle, deg');
});

test('reference page: on the standard cast the fly passes 10 cm above the water behind the caster', () => {
  const lowest = (pauseAdd) => {
    const r = makeRig({});
    const s = standardStart(r.o.hand, lineOutOf(r));
    r.hand = { ...s };
    layOut(r);
    for (let f = 0; f < 90; f++) step(r, 1 / 60, () => s);
    const c = casterCast(r.time + 0.05, r.o.hand, { ...standardOptions(lineOutOf(r), { pauseAdd }) });
    let low = Infinity, at = NaN;
    while (r.time < c.end + 1.5) {
      step(r, 1 / 60, c.at);
      const fly = r.n - 1;
      if (r.time > c.stops.back && r.x[fly] < -0.5 && r.y[fly] < low) { low = r.y[fly]; at = r.time - c.stops.fwd; }
    }
    return { low, at, tipY: r.y[r.tip] };
  };
  const base = lowest(0), late = lowest(0.08);
  say('fly behind the caster', { base, late });
  near(base.low, 0.095, 0.02, 'lowest fly height behind the caster, m');
  near(base.at, 0.27, 0.04, 'when, s after the forward stop');
  assert.ok(late.low < 0.005, `with the pause 0.08 s longer the fly touches the water: ${late.low} m`);
  near(base.tipY, 1.6, 0.05, 'tip height at the end of the cast, m');
});
