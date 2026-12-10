// Truth data: Løvoll and Borger's Cast #1 ("The Rod & The Cast", FCI E-Library
// version 102507), read out of the PDF's own vector drawing of Figures 1 and 2.
//   node scripts/truth-lovoll-borger.mjs <path to FCI_E-L_Rod_Cast_102507.pdf>
//     ->  truth/lovoll-borger-2006-cast-1.json
// Needs poppler's pdftocairo on the PATH. The PDF is not kept in the repo:
//   https://www.flycastinginstitute.com/e-libraryfiles/FCI_E-L_Rod_Cast_102507.pdf
//
// Why the PDF and not a plot digitizer: the figures are vector drawings, so
// each curve is a polyline whose vertices sit 2 ms apart, the film's frame
// interval at 500 frames a second. Reading the vertices and the axis tick
// marks gives the plotted values to the drawing's own precision. They are the
// plotted curves' vertices, not the authors' raw tracking data: any smoothing
// the authors applied before plotting is in them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pdf = process.argv[2];
if (!pdf) { console.error('usage: node scripts/truth-lovoll-borger.mjs <pdf>'); process.exit(2); }
const dir = mkdtempSync(join(tmpdir(), 'lb-'));

// Every <path> on a page with its transform's scale prefix and its points.
function pagePaths(page) {
  const out = join(dir, `p${page}.svg`);
  execFileSync('pdftocairo', ['-svg', '-f', String(page), '-l', String(page), pdf, out]);
  const svg = readFileSync(out, 'utf8');
  const paths = [];
  for (const m of svg.matchAll(/<path[^>]*?\/>/g)) {
    const tag = m[0];
    const tr = /transform="matrix\(([^)]*)\)"/.exec(tag);
    const d = / d="([^"]*)"/.exec(tag);
    if (!tr || !d) continue;
    const scale = Number(tr[1].split(',')[0]);
    const curved = d[1].includes('C');
    const nums = (d[1].match(/-?\d+\.?\d*/g) || []).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    paths.push({ scale, curved, pts, dash: /stroke-dasharray="([^"]*)"/.exec(tag)?.[1] ?? null });
  }
  return paths;
}

// The plot's paths share one scale (0.050 on page 2, 0.054 on page 3).
function plot(page, scaleLo, scaleHi) {
  const P = pagePaths(page).filter((p) => p.scale > scaleLo && p.scale < scaleHi && !p.curved);
  const curves = P.filter((p) => p.pts.length > 100);
  const lines = P.filter((p) => p.pts.length === 2);
  const horiz = lines.filter((l) => l.pts[0][1] === l.pts[1][1]);
  const vert = lines.filter((l) => l.pts[0][0] === l.pts[1][0]);
  const frameX = horiz.reduce((m, l) => (Math.abs(l.pts[1][0] - l.pts[0][0]) > Math.abs(m.pts[1][0] - m.pts[0][0]) ? l : m));
  const frameY = vert.reduce((m, l) => (Math.abs(l.pts[1][1] - l.pts[0][1]) > Math.abs(m.pts[1][1] - m.pts[0][1]) ? l : m));
  const x0 = Math.min(frameX.pts[0][0], frameX.pts[1][0]);
  const x1 = Math.max(frameX.pts[0][0], frameX.pts[1][0]);
  const y0 = Math.min(frameY.pts[0][1], frameY.pts[1][1]);
  const y1 = Math.max(frameY.pts[0][1], frameY.pts[1][1]);
  // Major ticks along the bottom edge are about 99 units long, minor about 49.
  const majorsX = [...new Set(vert.filter((l) => Math.min(l.pts[0][1], l.pts[1][1]) === y0 && Math.abs(l.pts[1][1] - l.pts[0][1]) > 80 && Math.abs(l.pts[1][1] - l.pts[0][1]) < 120).map((l) => l.pts[0][0]))].sort((a, b) => a - b);
  return { curves, x0, x1, y0, y1, majorsX };
}

// Drop the repeated first vertex and anything drawn at the same x.
function series(curve, tOf, vOf, dv) {
  const s = [];
  let lastX = -Infinity;
  for (const [x, y] of curve.pts) {
    if (x - lastX < 5) continue;
    lastX = x;
    s.push([Number(tOf(x).toFixed(4)), Number(vOf(y).toFixed(dv))]);
  }
  return s;
}
const byDash = (curves) => ({
  solid: curves.find((c) => !c.dash),
  dashed: curves.find((c) => c.dash && c.dash.split(/[ ,]+/).length === 2),
  dashDot: curves.find((c) => c.dash && c.dash.split(/[ ,]+/).length === 4),
});

// Figure 1 (page 2): time -0.4 to 0.15 s; left axis 0 to 450 (deg, deg/s);
// right axis 2.25 to 2.6 m (its labelled ticks are 2.3 to 2.6, 0.1 m apart).
const f1 = plot(2, 0.0495, 0.0510);
// Figure 2 (page 3): time -0.3 to 0.15 s; left axis 0 to 25 m/s; right axis as Figure 1.
const f2 = plot(3, 0.0530, 0.0540);
const lin = (a0, a1, v0, v1) => (a) => v0 + ((a - a0) * (v1 - v0)) / (a1 - a0);
const t1 = lin(f1.x0, f1.x1, -0.4, 0.15);
const t2 = lin(f2.x0, f2.x1, -0.3, 0.15);
// Guard the axis reading: major time ticks must fall 0.05 s apart.
for (const [f, t, name] of [[f1, t1, 'Figure 1'], [f2, t2, 'Figure 2']]) {
  for (let i = 1; i < f.majorsX.length; i++) {
    const dt = t(f.majorsX[i]) - t(f.majorsX[i - 1]);
    if (Math.abs(dt - 0.05) > 0.0005) { console.error(`${name}: time ticks are ${dt} s apart, expected 0.05`); process.exit(1); }
  }
}
const c1 = byDash(f1.curves);
const c2 = byDash(f2.curves);
const fig1 = {
  buttAngleDeg: series(c1.solid, t1, lin(f1.y0, f1.y1, 0, 450), 2),
  angularVelocityDegS: series(c1.dashed, t1, lin(f1.y0, f1.y1, 0, 450), 1),
  chordM: series(c1.dashDot, t1, lin(f1.y0, f1.y1, 2.25, 2.6), 4),
};
const fig2 = {
  tipSpeedMS: series(c2.solid, t2, lin(f2.y0, f2.y1, 0, 25), 2),
  lineSpeedMS: series(c2.dashed, t2, lin(f2.y0, f2.y1, 0, 25), 2),
  chordShiftedScaled: series(c2.dashDot, t2, lin(f2.y0, f2.y1, 2.25, 2.6), 4),
};

// How well the vertices sit on the film's frames, and whether the plotted
// angular velocity is the plotted angle's slope (it should be, up to smoothing).
const steps = (s) => s.slice(1).map((p, i) => p[0] - s[i][0]);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const A = fig1.buttAngleDeg;
const W = new Map(fig1.angularVelocityDegS.map(([t, v]) => [t.toFixed(3), v]));
const resid = [];
for (let i = 1; i + 1 < A.length; i++) {
  const w = W.get(A[i][0].toFixed(3));
  if (w === undefined) continue;
  resid.push((A[i + 1][1] - A[i - 1][1]) / (A[i + 1][0] - A[i - 1][0]) - w);
}
const rms = (a) => Math.sqrt(mean(a.map((v) => v * v)));

const F = {
  id: 'lovoll-borger-2006-cast-1',
  source: {
    title: 'The Rod & The Cast',
    authors: 'Grunde Løvoll and Jason Borger',
    version: 'Fly Casting Institute E-Library, version 102507 (first published 2006 in FlyFisher, Japan)',
    url: 'https://www.flycastinginstitute.com/e-libraryfiles/FCI_E-L_Rod_Cast_102507.pdf',
    film: 'https://player.vimeo.com/video/1133605079',
    rights: 'Contents copyright 2007 by the authors. This file holds numbers read from two figures and one table, for comparison; not the article.',
  },
  // What the article states about the cast.
  stated: {
    frameRate: 500,
    lineOut: '10 meters of line, plus leader, out of the rod tip',
    rod: 'Sage TCR or T&T Paradigm, 9 ft 5-weight; the article does not say which rod Cast #1 used',
    haul: 'none',
    place: 'indoors',
    timeZero: 'rod-straight position (RSP): the rod first comes straight after unloading',
    chord: 'distance from the rod tip to a point on the rod handle; the point is not given',
    lineSpeed: 'first line marker, about 0.5 m from the rod tip',
    peakTipSpeed: '0.01 to 0.02 s before RSP',
  },
  // Not stated, and needed to replay the cast. Each is an assumption of the replay.
  notStated: ['the rod hand’s path (translation of the butt)', 'the zero and sense of the rod-butt angle', 'which rod', 'leader length, line taper and line weight', 'the line’s shape and speed at the start of the forward stroke', 'camera scale and how the tip speed was smoothed'],
  // Table 1 and Table 2, Cast #1. Speeds are rounded to whole m/s in the source.
  table: {
    MAV: { t: -0.148, tip: 15, pctOfRsp: 62 },
    MCL: { t: -0.093, tip: 18, pctOfRsp: 77 },
    'MAV/2': { t: -0.081, tip: 19, pctOfRsp: 79 },
    RSP: { t: 0, tip: 24, pctOfRsp: 100 },
    MCF: { t: 0.058, tip: 5, pctOfRsp: null },
    ILS: { t: -0.148, tip: 19, pctOfRsp: 83 },
    precision: 'times to 1 ms as printed; speeds to the nearest whole m/s',
  },
  // Figures 1 and 2: [time from RSP in s, value]. Vertices of the PDF's vector
  // curves, 2 ms apart. Plot readings, not raw samples.
  figure1: fig1,
  figure2: fig2,
  reading: {
    method: 'vertices of the vector curves in the PDF (pdftocairo -svg), scaled by the axis frame; time ticks checked to be 0.05 s apart',
    figure1Samples: { buttAngle: fig1.buttAngleDeg.length, angularVelocity: fig1.angularVelocityDegS.length, chord: fig1.chordM.length },
    figure2Samples: { tipSpeed: fig2.tipSpeedMS.length, lineSpeed: fig2.lineSpeedMS.length, chord: fig2.chordShiftedScaled.length },
    meanStepS: Number(mean(steps(A)).toFixed(5)),
    // Plotted angular velocity minus the central-difference slope of the plotted angle.
    angleSlopeVsPlottedVelocity: { rmsDegS: Number(rms(resid).toFixed(1)), meanDegS: Number(mean(resid).toFixed(1)), n: resid.length },
    uncertainty: 'reading error is below the line width: under 0.5 ms, 0.5 deg, 1 deg/s, 0.05 m/s and 1 mm. The measurement error of the film tracking is not stated in the article and is larger.',
  },
};
mkdirSync(new URL('../truth/', import.meta.url), { recursive: true });
writeFileSync(new URL('../truth/lovoll-borger-2006-cast-1.json', import.meta.url), JSON.stringify(F));
const pk = (s) => s.reduce((m, p) => (p[1] > m[1] ? p : m));
const lo = (s) => s.reduce((m, p) => (p[1] < m[1] ? p : m));
console.log(JSON.stringify({
  reading: F.reading,
  angle: { first: A[0], last: A[A.length - 1], atRsp: A.find((p) => p[0] >= 0) },
  peakAngularVelocity: pk(fig1.angularVelocityDegS),
  minChord: lo(fig1.chordM),
  chordFirst: fig1.chordM[0],
  peakTipSpeed: pk(fig2.tipSpeedMS),
  tipSpeedSpan: [fig2.tipSpeedMS[0], fig2.tipSpeedMS[fig2.tipSpeedMS.length - 1]],
  peakLineSpeed: pk(fig2.lineSpeedMS),
}, null, 1));
