// Sensitivity study, NOT for adoption: how the cast answers to the line's air
// drag, its diameter, and gravity. The drag coefficients in rodline.js
// (cn 1.0 across the line, ct 0.02 along it) are textbook guesses, and the
// leading suspect for a back cast that unrolls slowly and sinks.
// DEFAULTS are not changed: each setting is passed to makeRig for these casts.
//   node scripts/backcast-drag.mjs [--line=9] [--jobs=N] [--rounds=6] [--kids=20] [--start=@stroke.json] [--only=halved|damping] [--json]
// For each setting, two rows:
//   same stroke   the reference stroke (src/caster.js REFERENCE) cast unchanged
//   re-searched   the stroke searched again at that setting (a coarse search
//                 from the reference: scripts/backcast-search.mjs)
// Each is the mean (min..max) over the fifteen strokes of scripts/figures.mjs.
// Last, the reference stroke with the line's weight cancelled, against free
// fall and against fall at the line's own terminal speed over the same time.
import { readFileSync } from 'node:fs';
import { makePool, FAMILY15, withFamily, stats, defaultJobs } from './caster-pool.mjs';
import { search } from './backcast-search.mjs';
import { REFERENCE_HIGH_BACK as REFERENCE } from '../src/caster.js';
import { DEFAULTS, G, RHO_AIR } from '../src/rodline.js';

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const L = Number(arg('line', 9));
// --start=@stroke.json casts that stroke in place of the preset.
const START = arg('start', null);
const ref = START ? { lineOut: L, scaling: 'none', ...JSON.parse(readFileSync(START.replace(/^@/, ''), 'utf8')) } : REFERENCE[L];
const dia = (k) => ({ lineDia: DEFAULTS.lineDia * k, lineTipDia: DEFAULTS.lineTipDia * k, runDia: DEFAULTS.runDia * k });
const SETTINGS = [
  ['as shipped (cn 1.0, ct 0.02)', {}],
  ['cn 0.6', { cn: 0.6 }], ['cn 0.8', { cn: 0.8 }], ['cn 1.2', { cn: 1.2 }],
  ['ct 0.005', { ct: 0.005 }], ['ct 0.01', { ct: 0.01 }],
  ['line diameter -20%', dia(0.8)], ['line diameter +20%', dia(1.2)],
  // The convergence study's settings (notes/convergence), here with the stroke re-searched.
  ['both drags halved (cn 0.5, ct 0.01)', { cn: 0.5, ct: 0.01 }],
  ['rod damping 0.002', { rodDamping: 0.002 }],
  ['drags halved and rod damping 0.002', { cn: 0.5, ct: 0.01, rodDamping: 0.002 }],
].filter(([name], i) => i === 0 || !arg('only', null) || arg('only').split('|').some((w) => name.includes(w)));
const KEYS = ['backUnrollTime', 'backSink', 'backSinkFromStop', 'powerAfterApex', 'backClear', 'flyYAtTurnover', 'strokeLeadsTurnover', 'halfCycle', 'pause', 'fwdTime', 'tipSpeedAtRsp', 'rotPeak', 'loopCm', 'tailEarlyCm', 'tipDipCm', 'layout', 'leaderLayout', 'flyX', 'peakFly'];
const pool = makePool(Number(arg('jobs', defaultJobs())));
const fam15 = async (p, rig, noGravity) => stats(await pool.all(FAMILY15.map((f) => ({ opts: withFamily({ lineOut: L, scaling: 'none', ...p }, f), rig, noGravity }))), KEYS);
const { lineOut: _l, scaling: _s, ...refStroke } = ref;

const out = { line: L, reference: ref, settings: [] };
for (const [name, rig] of SETTINGS) {
  const same = await fam15(refStroke, rig);
  const found = await search({ L, pool, start: refStroke, rounds: Number(arg('rounds', 6)), kids: Number(arg('kids', 20)), rig, finalists: 3 });
  const again = await fam15(found.best.p, rig);
  out.settings.push({ name, rig, same, stroke: found.best.p, score: found.best.score, again });
  process.stderr.write(`${name}: score ${found.best.score}\n`);
}
out.noGravity = await fam15(refStroke, {}, true);
out.withGravity = out.settings[0].same;
await pool.close();
// Fall over the time the back cast is in the air (back stop to power on):
// free, and at the belly's terminal speed falling broadside.
const tAir = out.withGravity.pause.mean + 0.3 * out.withGravity.fwdTime.mean;
const vt = Math.sqrt((2 * DEFAULTS.lineMu * G) / (RHO_AIR * DEFAULTS.cn * DEFAULTS.lineDia));
out.fall = { seconds: tAir, free: 0.5 * G * tAir * tAir, terminalSpeed: vt, withDrag: ((vt * vt) / G) * Math.log(Math.cosh((G * tAir) / vt)) };

if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else {
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const cols = [['backUnrollTime', 'unroll s', 2], ['backSink', 'sink m', 2], ['backClear', 'clear m', 2], ['halfCycle', 'half cycle s', 2], ['tipSpeedAtRsp', 'tip m/s', 1], ['loopCm', 'loop cm', 0], ['tailEarlyCm', 'tail cm', 0], ['layout', 'layout', 2], ['flyX', 'fly lands m', 1]];
  const row = (label, s) => console.log(label.padEnd(44) + cols.map(([k, , d]) => `${f(s[k].mean, d)} (${f(s[k].min, d)}..${f(s[k].max, d)})`.padEnd(21)).join(''));
  console.log(`${L} m of line; mean (min..max) over fifteen strokes. Sensitivity only: DEFAULTS unchanged.`);
  console.log(''.padEnd(44) + cols.map(([, h]) => h.padEnd(21)).join(''));
  for (const s of out.settings) {
    row(`${s.name}, same stroke`, s.same);
    row(`${s.name}, re-searched (pause ${f(s.stroke.pause)} s, power ${f(s.stroke.power)})`.slice(0, 43), s.again);
  }
  console.log('\nGravity: the reference stroke with the line\'s weight cancelled.');
  row('with gravity', out.withGravity);
  row('line weightless', out.noGravity);
  console.log(`Fall over ${f(out.fall.seconds)} s in the air: free ${f(out.fall.free, 1)} m; at the belly's terminal speed (${f(out.fall.terminalSpeed, 1)} m/s broadside) ${f(out.fall.withDrag, 1)} m.`);
}
