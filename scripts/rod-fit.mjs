// Fit the `ekander` rod's bending stiffness to Ekander's bench measurements.
//
// EI is log-linear between five points along the blank (distance from the
// tip-top). Mass is fixed from his section weights (ROD_PROFILES.ekander.mu).
// The score weighs the four tip drops, the four tip angles and the clamped
// first mode, with the sim at its own solver settings (AS_CAST), because
// that is the rod a caster sees. Nelder-Mead in log EI.
//
//   node scripts/rod-fit.mjs            fit, print the table and the EI rows
import { ROD_PROFILES } from '../src/rodline.js';
import { bench, MEASURED, AS_CAST, table } from './rod-bench.mjs';

export const EI_AT = [0, 0.6, 1.2, 1.9, 2.49]; // m from the tip-top; 2.49 is the top of the grip

const mu = ROD_PROFILES.ekander.mu;
const profile = (logEI) => ({ mu, ei: EI_AT.map((d, i) => [d, Math.exp(logEI[i])]) });

export function score(b) {
  let e = 0;
  b.loads.forEach((l, i) => {
    const m = MEASURED.loads[i];
    e += Math.log(l.mm / m.mm) ** 2; // drops, relative
    e += 0.5 * ((l.deg - m.deg) / m.deg) ** 2; // angles, relative, half weight
  });
  e += 2 * Math.log(b.hz / MEASURED.hz) ** 2;
  // Sections on their own pin the upper blank, which the whole-rod loads
  // can't separate from the butt.
  for (const sec of b.sections) e += Math.log(sec.model / sec.mm) ** 2;
  return e;
}

// Smoothness: a real blank's EI doesn't jump, so penalise the bend of the
// log-EI curve (second differences), and keep it inside what a graphite
// blank can be (a solid 2 mm tip is about 0.09 N·m²; an 11 mm butt tube about 50).
export function prior(x) {
  let e = 0;
  for (let i = 1; i < x.length - 1; i++) e += 0.02 * (x[i - 1] - 2 * x[i] + x[i + 1]) ** 2;
  const lo = Math.log(0.03), hi = Math.log(80);
  for (const v of x) e += (v < lo ? (lo - v) ** 2 : 0) + (v > hi ? (v - hi) ** 2 : 0);
  return e;
}

function nelderMead(f, x0, step, iters) {
  const n = x0.length;
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step : 0)))].map((x) => ({ x, f: f(x) }));
  for (let it = 0; it < iters; it++) {
    pts.sort((a, b) => a.f - b.f);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i].x[j] / n;
    const w = pts[n];
    const along = (t) => c.map((v, j) => v + t * (w.x[j] - v));
    const r = { x: along(-1) };
    r.f = f(r.x);
    if (r.f < pts[0].f) {
      const e = { x: along(-2) };
      e.f = f(e.x);
      pts[n] = e.f < r.f ? e : r;
    } else if (r.f < pts[n - 1].f) pts[n] = r;
    else {
      const k = { x: along(0.5) };
      k.f = f(k.x);
      if (k.f < w.f) pts[n] = k;
      else pts = pts.map((p, i) => (i === 0 ? p : { x: p.x.map((v, j) => pts[0].x[j] + 0.5 * (v - pts[0].x[j])) })).map((p) => (p.f === undefined ? { ...p, f: f(p.x) } : p));
    }
    console.error(`iter ${it} best ${pts.reduce((a, b) => Math.min(a, b.f), Infinity).toFixed(5)}`);
  }
  pts.sort((a, b) => a.f - b.f);
  return pts[0];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fast = { ...AS_CAST, secs: 8 }; // enough to settle at the fit's damping
  // Start from the tube rule's EI at the same points.
  const tubeEI = (d) => 48 * ((11 - 9 * (1 - d / 2.74)) / 11) ** 3;
  const x0 = EI_AT.map((d) => Math.log(tubeEI(d) / 2.5));
  const iters = Number(process.argv[2]) || 60;
  const best = nelderMead((x) => score(bench({ rod: profile(x) }, fast)) + prior(x), x0, 0.5, iters);
  const fitted = profile(best.x);
  console.log(table([{ name: 'tube', b: bench({ rod: 'tube' }, AS_CAST) }, { name: "ekander", b: bench({ rod: fitted }, AS_CAST) }]));
  console.log('ei: [' + fitted.ei.map(([d, v]) => `[${d}, ${v.toPrecision(3)}]`).join(', ') + ']');
}
