// The fitted rod in motion: is it as stiff when it vibrates as it is on the bench?
//   node scripts/rod-dynamics.mjs   ->  truth/rod-dynamics.json
//
// The `ekander` rod's stiffness was fitted to static bends (tip drops, tip
// angles, three section drops) and to one frequency, the complete rod's
// first clamped mode, 3.17 Hz (scripts/rod-fit.mjs). Ekander also timed the
// first mode of the top section alone, the top two and the top three
// (willmanco.se/verif_rod.htm, the eigenfrequency table, which is an image
// on his page). The fit never used those three, so they are an independent
// check of the rod's stiffness against its mass, section by section.
//
// Three readings of each configuration:
//   measured   Ekander, 240 frames a second, 30 cycles, stated accuracy 0.1%
//   beam       a linear Euler-Bernoulli beam with the profile's written EI and
//              mass tables, clamped, no damping, no gravity: what the tables say
//   sim        the model's rod as it runs in a cast (1/60 s frames, default
//              substeps), flicked at the tip, and again with damping near zero
import { writeFileSync } from 'node:fs';
import { makeRig, layOut, step, ROD_PROFILES, DEFAULTS } from '../src/rodline.js';

const P = ROD_PROFILES.ekander;
const r2 = (v) => Number(v.toFixed(2));
const r3 = (v) => Number(v.toFixed(3));

// Ekander's eigenfrequency table. `len` is taken as a four-piece 9 ft rod's
// 0.685 m a section, as in scripts/rod-bench.mjs; his page gives no lengths.
const MEASURED = [
  { name: 'top section', len: 0.685, hz: 9.81, fitted: false },
  { name: 'top two', len: 1.37, hz: 5.31, fitted: false },
  { name: 'top three', len: 2.055, hz: 3.74, fitted: false },
  { name: 'complete rod', len: null, hz: 3.17, fitted: true },
];

// ---- the tables as a linear beam ------------------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
function tab(rows, d, log) {
  if (d <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    const [d0, v0] = rows[i - 1], [d1, v1] = rows[i];
    if (d <= d1 && d1 > d0) { const t = (d - d0) / (d1 - d0); return log ? Math.exp(lerp(Math.log(v0), Math.log(v1), t)) : lerp(v0, v1, t); }
  }
  return rows.at(-1)[1];
}
// Clamped at `free` metres from the tip-top, free at the tip; Hermite beam
// elements, consistent mass. Returns the lowest `count` frequencies in Hz.
function beamModes(free, count = 3, ne = 64, eiScale = 1) {
  const h = free / ne;
  const n = 2 * (ne + 1);
  const K = Array.from({ length: n }, () => new Float64Array(n));
  const Mm = Array.from({ length: n }, () => new Float64Array(n));
  for (let e = 0; e < ne; e++) {
    const d = free - (e + 0.5) * h; // distance from the tip-top at the element's middle
    const EI = eiScale * tab(P.ei, d, true), mu = tab(P.mu, d, false);
    const k = EI / h ** 3, m = (mu * h) / 420;
    const ke = [[12, 6 * h, -12, 6 * h], [6 * h, 4 * h * h, -6 * h, 2 * h * h], [-12, -6 * h, 12, -6 * h], [6 * h, 2 * h * h, -6 * h, 4 * h * h]];
    const me = [[156, 22 * h, 54, -13 * h], [22 * h, 4 * h * h, 13 * h, -3 * h * h], [54, 13 * h, 156, -22 * h], [-13 * h, -3 * h * h, -22 * h, 4 * h * h]];
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { K[2 * e + a][2 * e + b] += k * ke[a][b]; Mm[2 * e + a][2 * e + b] += m * me[a][b]; }
  }
  // Clamp: drop the first node's two freedoms.
  const N = n - 2;
  const A = Array.from({ length: N }, (_, i) => Float64Array.from({ length: N }, (_, j) => K[i + 2][j + 2]));
  const B = Array.from({ length: N }, (_, i) => Float64Array.from({ length: N }, (_, j) => Mm[i + 2][j + 2]));
  // Lowest modes by inverse iteration on K x = w^2 M x, deflating the modes already found.
  const solve = lu(A);
  const found = [];
  const dot = (u, v) => u.reduce((s, x, i) => s + x * v[i], 0);
  const mul = (Mx, v) => Mx.map((row) => dot(row, v));
  for (let mode = 0; mode < count; mode++) {
    let x = Float64Array.from({ length: N }, (_, i) => Math.sin(i * (mode + 1.3)) + 1);
    let lam = 0;
    for (let it = 0; it < 400; it++) {
      for (const f of found) { const c = dot(f.Bx, x); for (let i = 0; i < N; i++) x[i] -= c * f.x[i]; }
      const y = solve(mul(B, x));
      const By = mul(B, y);
      const nrm = Math.sqrt(dot(y, By));
      const next = y.map((v) => v / nrm);
      const l2 = dot(next, mul(A, next));
      x = next;
      if (Math.abs(l2 - lam) < 1e-12 * l2) { lam = l2; break; }
      lam = l2;
    }
    found.push({ x, Bx: mul(B, x), hz: Math.sqrt(lam) / (2 * Math.PI) });
  }
  return found.map((f) => f.hz);
}
function lu(A) {
  const n = A.length;
  const M = A.map((r) => Float64Array.from(r));
  const piv = Array.from({ length: n }, (_, i) => i);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; [piv[c], piv[p]] = [piv[p], piv[c]];
    for (let r = c + 1; r < n; r++) { const f = (M[r][c] /= M[c][c]); for (let k = c + 1; k < n; k++) M[r][k] -= f * M[c][k]; }
  }
  return (b) => {
    const x = piv.map((i) => b[i]);
    for (let i = 0; i < n; i++) for (let k = 0; k < i; k++) x[i] -= M[i][k] * x[k];
    for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= M[i][k] * x[k]; x[i] /= M[i][i]; }
    return x;
  };
}

// ---- the model's rod, flicked ----------------------------------------------------
// Held level by its butt like the bench, settled, then the tip is given a
// small speed. Frequency from the spacing of zero crossings; damping ratio
// from the ratio of successive swings.
function flick(len, over = {}, how = {}) {
  const seg = (DEFAULTS.rodLength - DEFAULTS.gripLength) / DEFAULTS.rodSegs;
  const cut = len ? { rodLength: len + 0.02, gripLength: 0.02, rodSegs: Math.max(2, Math.round(len / seg)) } : {};
  // The rig always has some line past the tip. Ekander's rod had none, and 0.3 m of line and leader
  // weighs enough to pull the top section's frequency down 5%, so the stub is made massless.
  const bare = { lineMu: 1e-7, lineTipMu: 1e-7, leaderMuButt: 1e-8, leaderMuTip: 1e-8 };
  const r = makeRig({ lineOut: 0.15, leader: 0.15, flyMass: 1e-7, runningLine: false, rod: 'ekander', ...bare, ...cut, ...over });
  r.hand.a = 0;
  layOut(r);
  const hold = () => ({ x: r.hand.x, y: r.hand.y, a: 0 });
  const dt = how.dt ?? 1 / 60;
  // Settle with heavy damping so the start is still whatever damping the test uses.
  const keep = r.o.rodDamping;
  r.o.rodDamping = 0.012;
  for (let f = 0; f < Math.round(6 / dt); f++) step(r, dt, hold);
  r.o.rodDamping = keep;
  const rest = r.y[r.tip];
  r.vy[r.tip] += 0.3;
  const S = [];
  const t0 = r.time;
  let next = t0;
  const h = (t) => { if (t >= next) { next = t + 1 / 2000; S.push([t - t0, r.y[r.tip] - rest]); } return hold(); };
  while (r.time - t0 < 3) step(r, dt, h);
  // The rest height drifts a little when damping changes the static sag: take the late mean as zero.
  const late = S.filter((p) => p[0] > 2.5);
  const lateSwing = Math.max(...late.map((p) => p[1])) - Math.min(...late.map((p) => p[1]));
  const zero = lateSwing < 1e-4 ? late.reduce((s, p) => s + p[1], 0) / late.length : S.reduce((s, p) => s + p[1], 0) / S.length;
  const Y = S.map((p) => [p[0], p[1] - zero]);
  const cross = [];
  for (let i = 1; i < Y.length; i++) if (Y[i - 1][1] * Y[i][1] < 0) cross.push(Y[i - 1][0] + ((Y[i][0] - Y[i - 1][0]) * Y[i - 1][1]) / (Y[i - 1][1] - Y[i][1]));
  const peaks = [];
  for (let k = 0; k + 1 < cross.length; k++) {
    let m = 0;
    for (const p of Y) if (p[0] > cross[k] && p[0] < cross[k + 1] && Math.abs(p[1]) > m) m = Math.abs(p[1]);
    peaks.push(m);
  }
  // Use crossings while the swing is still above 2% of its first.
  let last = 0;
  while (last + 1 < peaks.length && peaks[last + 1] > 0.02 * peaks[0]) last++;
  const usable = Math.min(last + 1, 40);
  if (usable < 2) return { hz: null, zeta: null, cycles: 0 };
  const hzDamped = usable / 2 / (cross[usable] - cross[0]);
  const delta = Math.log(peaks[0] / peaks[1]); // over half a cycle
  const zeta = delta / Math.sqrt(Math.PI ** 2 + delta ** 2);
  return { hz: hzDamped / Math.sqrt(1 - zeta ** 2), hzDamped, zeta, cycles: usable / 2 };
}

const rows = [];
for (const m of MEASURED) {
  const free = m.len ?? DEFAULTS.rodLength - DEFAULTS.gripLength;
  const beam = beamModes(free, 2);
  const shipped = flick(m.len);
  const light = flick(m.len, { rodDamping: 0.0005 });
  const fine = flick(m.len, { rodDamping: 0.0005, rodSubsteps: 64 }, { dt: 1 / 120 });
  rows.push({
    name: m.name, fittedTo: m.fitted, measuredHz: m.hz,
    beamHz: r2(beam[0]), beamSecondHz: r2(beam[1]),
    sim: { hz: shipped.hz && r2(shipped.hz), dampingRatio: shipped.zeta && r3(shipped.zeta), cycles: shipped.cycles },
    simLightDamping: { hz: light.hz && r2(light.hz), dampingRatio: light.zeta && r3(light.zeta) },
    simLightDampingFineSteps: { hz: fine.hz && r2(fine.hz) },
    // Stiffness against mass goes as frequency squared.
    stiffnessOverMeasured: { beam: r2((beam[0] / m.hz) ** 2), sim: shipped.hz && r2((shipped.hz / m.hz) ** 2), simLightDamping: light.hz && r2((light.hz / m.hz) ** 2) },
  });
}

// The whole rod's second mode, which a cast's loading (a rise over about 0.1 s) excites.
const whole = beamModes(DEFAULTS.rodLength - DEFAULTS.gripLength, 3);
const OUT = {
  source: 'Ekander, Verification fly rod, willmanco.se/verif_rod.htm: eigenfrequency table (an image on the page), read 2026-12-10. First clamped mode, small amplitude, 240 frames a second over 30 cycles.',
  note: 'The top section, top two and top three frequencies were not used in the fit (scripts/rod-fit.mjs). Section lengths are assumed 0.685 m each; a section clamped 2 cm shorter reads about 6% higher.',
  rows,
  completeRodBeamModesHz: whole.map(r2),
  // What 3 cm less free length does to the top section's frequency, for the assumed lengths.
  lengthSensitivity: { 'top section, 0.655 m free': r2(beamModes(0.655, 1)[0]), 'top section, 0.685 m free': r2(beamModes(0.685, 1)[0]) },
};
writeFileSync(new URL('../truth/rod-dynamics.json', import.meta.url), JSON.stringify(OUT));

const pad = (s, w) => String(s).padEnd(w);
const num = (v, w = 9) => String(v ?? '-').padStart(w);
console.log(pad('', 14) + ' measured      beam       sim   damping  sim, light  light+fine | stiffness/mass over measured');
console.log(pad('', 14) + '       Hz        Hz        Hz     ratio  damping Hz          Hz |    beam      sim    light');
for (const r of rows) console.log(pad(r.name, 14) + num(r.measuredHz) + num(r.beamHz, 10) + num(r.sim.hz, 10) + num(r.sim.dampingRatio, 10) + num(r.simLightDamping.hz, 12) + num(r.simLightDampingFineSteps.hz, 12) + ' |' + num(r.stiffnessOverMeasured.beam, 8) + num(r.stiffnessOverMeasured.sim) + num(r.stiffnessOverMeasured.simLightDamping) + (r.fittedTo ? '   (fitted to this)' : ''));
console.log('\ncomplete rod, beam modes 1 to 3: ' + whole.map(r2).join(', ') + ' Hz');
console.log('top section free length 0.655 against 0.685 m: ' + OUT.lengthSensitivity['top section, 0.655 m free'] + ' against ' + OUT.lengthSensitivity['top section, 0.685 m free'] + ' Hz');
