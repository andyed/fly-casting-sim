// The numbers the essay's text quotes, from two figures files side by side:
// the old keyframed cast against the standard cast.
//   node scripts/figures-compare.mjs [old.json] [new.json]
// Defaults: essay/figures-old-cast.json (node scripts/figures.mjs --cast=old)
// and essay/figures.json.
import { readFileSync } from 'node:fs';

const load = (p, d) => JSON.parse(readFileSync(p ?? new URL(d, import.meta.url), 'utf8'));
const A = load(process.argv[2], '../essay/figures-old-cast.json');
const B = load(process.argv[3], '../essay/figures.json');
const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');

function rows(F) {
  const o = {};
  const b = F.base;
  const ratios = [];
  for (let i = 0; i < b.series.t.length; i++) if (b.series.loopV[i] && b.series.legV[i] > 3) ratios.push(b.series.loopV[i] / b.series.legV[i]);
  ratios.sort((x, y) => x - y);
  const qt = (p) => ratios[Math.min(ratios.length - 1, Math.floor(p * ratios.length))];
  o['base cast: fly past the tip, m'] = f(b.past);
  o['base cast: straightness'] = f(b.straight);
  o['base cast: peak fly speed, m/s'] = f(b.peakFly, 1);
  o['base cast: back cast reach (fly x), m'] = f(b.minFlyX);
  o['loop / fly-leg speed, median'] = f(b.ratioMedian);
  o['loop / fly-leg speed, middle half'] = `${f(qt(0.25))} to ${f(qt(0.75))} (${b.ratioN} frames)`;
  o['fly-leg speed after the stop, m/s'] = `${f(b.legRange[0], 1)} to ${f(b.legRange[1], 1)}, median ${f(b.legMedian, 1)}`;
  o['tension after the stop, N: median, p90, max'] = `${f(b.tensionAfterStop.median, 3)}, ${f(b.tensionAfterStop.p90, 3)}, ${f(b.tensionAfterStop.max, 3)}`;
  o['rod held level: sag m, first mode Hz'] = `${f(F.rod.sag, 4)}, ${f(F.rod.hz, 1)}`;
  o['solver sag at 1/2/4/8/16/32/64 rod steps, m'] = F.solver.map((r) => f(r.sag, 4)).join(' ');
  const fb = F.familyBase;
  o['fifteen strokes: past m, straight, peak fly m/s'] = `${f(fb.past)}, ${f(fb.straight)}, ${f(fb.peakFly, 1)}`;
  for (const r of F.stiffness) {
    o[`stiffness x${r.eiScale}: past (p10..p90), straight, diff vs model (min..max), farther`] =
      `${f(r.past)} (${f(r.pastLo)}..${f(r.pastHi)}), ${f(r.straight)}, ${f(r.diff)} (${f(r.diffMin)}..${f(r.diffMax)}), ${r.farther}/${r.n}; level sag ${f(r.sag, 3)}`;
  }
  for (const v of F.variants.slice(1)) o[`${v.name}: diff m (min..max), straight, farther`] = `${f(v.diff)} (${f(v.diffMin)}..${f(v.diffMax)}), ${f(v.straight)}, ${v.farther}/${v.n}`;
  for (const r of F.shoot.rows) o[`shoot ${r.delay >= 0 ? '+' : ''}${f(r.delay)} s: shot m, diff m (min..max), straight, farther`] = `${f(r.shot)}, ${f(r.diff)} (${f(r.diffMin)}..${f(r.diffMax)}), ${f(r.straight)}, ${r.farther}/${r.n}`;
  const h = F.haul;
  o['shoot only (haul rig): peak fly m/s, past m, straight, out m'] = `${f(h.without.peakFly, 1)}, ${f(h.without.past)}, ${f(h.without.straight)}, ${f(h.without.out)}`;
  o['haul + shoot: peak fly m/s, past m, straight, out m'] = `${f(h.with.peakFly, 1)}, ${f(h.with.past)}, ${f(h.with.straight)}, ${f(h.with.out)}`;
  o['haul against no haul: diff m (min..max), farther'] = `${f(h.withVsWithout.diff)} (${f(h.withVsWithout.diffMin)}..${f(h.withVsWithout.diffMax)}), ${h.withVsWithout.farther}/${h.withVsWithout.n}`;
  return o;
}
const a = rows(A);
const b = rows(B);
console.log('| Number | Old cast | Standard cast |\n|---|---|---|');
for (const k of Object.keys(a)) console.log(`| ${k} | ${a[k]} | ${b[k] ?? '-'} |`);
