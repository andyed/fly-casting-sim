// The versioned record of every cast the repo exports (src/casts.js CASTS):
// for each version and each line length it covers, a strobe figure and a
// record of its stroke and measures, a manifest, and the page that shows them.
//   node scripts/casts.mjs [--jobs=N]   ->  casts/<id>/<length>m.svg and .json,
//                                           casts/casts.json, casts/index.html
//   node scripts/casts.mjs --page       ->  casts/index.html only, from the files above
// Deterministic: fixed 1/60 s frames, no wall clock, no randomness. Every cast
// is run on a freshly made rig with the same 90 settling frames; each measure
// is given for the plain stroke and over the fifteen strokes of
// scripts/figures.mjs (five powers x three pauses). About 400 casts.
// Run it on a committed tree: each figure's header carries the short commit of
// the code that drew it, and tests/casts.test.js redraws from that.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import os from 'node:os';
import { CASTS, buildCast, castOptions } from '../src/casts.js';
import { STANDARD_PLAN, FALLBACK_BELOW } from '../src/standard.js';
import { runBuilt } from '../src/caster-run.js';
import { strobeSvg } from './strobe.mjs';

const DEG = 180 / Math.PI;
export const FAMILY15 = [];
for (const pm of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY15.push({ pm, pauseAdd });

// Published values the timing is set beside (notes on each are in the search
// script, scripts/backcast-search.mjs, and the page). `kind` keeps three
// things apart: 'measured' is from filmed or gyro-instrumented casts,
// 'simulated' is from Ekander's 50 ft overhead reference cast (a simulated
// stroke set to match a benchmark), and 'band' is a range whose ends are not
// both measurements. The page prints 'measured' in its own column.
export const PUBLISHED = {
  strokeLeadsTurnover: { about: 0.23, kind: 'simulated', source: 'Ekander\'s 50 ft overhead reference cast, a simulation (a stroke set to match a benchmark), 12.5 m of line' },
  halfCycle: { range: [1.1, 1.3], kind: 'band', source: 'Ekander\'s simulated reference cast (1.10 s) and the range used in the search' },
  tipSpeedAtRsp: { range: [22, 26], kind: 'measured', source: 'Løvoll and Borger, filmed at 500 fps, 9 ft 5-weights, 10 m of line' },
  rotPeak: { range: [310, 410], kind: 'band', source: 'From Ekander\'s simulated reference cast (310) to the search\'s cap (410); measured inside it: Løvoll and Borger, filmed (380); Anderson, Perkins and Richards, rate gyro (about 390 for this line)' },
  rotPeakBeforeRsp: { range: [0.117, 0.159], kind: 'measured', source: 'Løvoll and Borger, filmed' },
  bendBeforeRsp: { range: [0.072, 0.093], kind: 'measured', source: 'Løvoll and Borger, filmed' },
  counterAfterRsp: { range: [0.048, 0.06], kind: 'measured', source: 'Løvoll and Borger, filmed' },
};
export const KIND_LABEL = { measured: 'Measured cast', simulated: 'Simulation', band: 'Band, not a measurement' };

// [key in runBuilt's result, label, unit, decimals]
export const MEASURES = [
  ['pickupRotAtLiftEnd', 'Pickup: butt rotation rate at the lift\'s end', '°/s', 0],
  ['pickupRotMin', 'Pickup: slowest rotation from there to the back stroke\'s peak', '°/s', 0],
  ['pickupRotDip', 'Pickup: rotation falls below the lift\'s rate by', '°/s', 1],
  ['pickupTipDip', 'Pickup: tip speed falls back by, lift\'s end to back-stroke peak', 'm/s', 2],
  ['pickupTipWiggleDeg', 'Pickup: tip path turns back on its own curve by', '°', 1],
  ['pickupLineWiggleDeg', 'Pickup: line in the air turns back on its own curve by, worst frame', '°', 0],
  ['backFlyLegDeg', 'Back cast launch: fly leg\'s travel above level', '°', 1],
  ['backApexDeg', 'Back cast launch: rod tip to loop front above level', '°', 1],
  ['fwdFlyLegDeg', 'Forward cast launch: fly leg\'s travel (minus is down)', '°', 1],
  ['oppositeDeg', 'Off a straight line through the caster (180° rule)', '°', 1],
  ['backStraightenAboveTip', 'Back cast straightens above the rod tip', 'm', 2],
  ['flyYAtFwdTurnover', 'Leader straightens at this height', 'm', 2],
  ['backClear', 'Lowest point behind the caster, back stop to forward stop', 'm', 2],
  ['backClearAfterStop', 'Lowest point behind the caster after the forward stop', 'm', 2],
  ['backSink', 'Back cast sinks from its apex until the power comes on', 'm', 2],
  ['backUnrollAtPower', 'Back cast unrolled when the power comes on (1 is turned over)', '', 2],
  ['strokeLeadsTurnover', 'Forward stroke starts before back-cast turnover', 's', 2],
  ['halfCycle', 'Half cycle: back stop to forward stop', 's', 2],
  ['tipSpeedAtRsp', 'Tip speed at rod-straight', 'm/s', 1],
  ['rotPeak', 'Peak butt rotation, forward stroke', '°/s', 0],
  ['rotPeakBeforeRsp', 'Peak rotation before rod-straight', 's', 3],
  ['bendBeforeRsp', 'Maximum rod bend before rod-straight', 's', 3],
  ['counterAfterRsp', 'Counterflex peak after rod-straight', 's', 3],
  ['tailEarlyCm', 'Tail: fly leg below the rod leg', 'cm', 1],
  ['tipDipCm', 'Tip-path dip in the power stroke', 'cm', 1],
  ['loopCm', 'Loop height', 'cm', 0],
  ['layout', 'Laid out: fly past the tip over line plus leader', '', 2],
  ['leaderLayout', 'Leader turned over: its reach over its length', '', 2],
  ['flyX', 'Fly lands this far out', 'm', 2],
];

// Løvoll and Borger's events for the forward cast (src/caster-run.js defines
// each), with the range over their four casts, or `about` for a value read
// off one figure with the tolerance used to call a model value inside.
// [key, label, unit, decimals, published]
export const LOVOLL = 'Løvoll and Borger, "The Rod & The Cast" (2006; Fly Casting Institute E-Library version 102507, reprinted in The Loop, Fall 2025): four unhauled casts, 9 ft 5-weights, 10 m of line plus leader, 500 fps';
export const EVENTS = [
  ['lbMavT', 'MAV, the butt\'s peak rotation rate: time from rod-straight', 's', 3, { range: [-0.159, -0.117] }],
  ['lbMavTip', 'Tip speed at MAV', 'm/s', 1, { range: [13, 15] }],
  ['lbMavPct', 'Tip speed at MAV, share of its speed at rod-straight', '%', 0, { range: [55, 64] }],
  ['lbMclT', 'MCL, the deepest bend: time from rod-straight', 's', 3, { range: [-0.093, -0.072] }],
  ['lbMclTip', 'Tip speed at MCL', 'm/s', 1, { range: [18, 20] }],
  ['lbMclPct', 'Tip speed at MCL, share of rod-straight', '%', 0, { range: [76, 83] }],
  ['lbMclChordPct', 'Chord at MCL, share of the straight rod', '%', 1, { about: 88.7, within: 3 }],
  ['lbHalfT', 'MAV/2, butt fallen to half its peak rate: time from rod-straight', 's', 3, { range: [-0.086, -0.059] }],
  ['lbHalfTip', 'Tip speed at MAV/2', 'm/s', 1, { range: [18, 21] }],
  ['lbHalfPct', 'Tip speed at MAV/2, share of rod-straight', '%', 0, { range: [79, 84] }],
  ['lbRspTip', 'Tip speed at rod-straight (RSP)', 'm/s', 1, { range: [22, 26] }],
  ['lbMaxTipT', 'Tip at its fastest: time from rod-straight', 's', 3, { range: [-0.02, -0.01] }],
  ['lbMcfT', 'MCF, maximum counterflex: time from rod-straight', 's', 3, { range: [0.048, 0.06] }],
  ['lbMcfTip', 'Tip speed at MCF', 'm/s', 1, { range: [5, 7] }],
  ['lbMcfChordPct', 'Chord at MCF, share of the straight rod', '%', 1, { about: 94.5, within: 3 }],
  ['lbIlsT', 'ILS, a rigid lever\'s peak tip speed: time from rod-straight', 's', 3, { range: [-0.162, -0.118] }],
  ['lbIlsSpeed', 'ILS, a rigid lever\'s peak tip speed', 'm/s', 1, { range: [19, 22] }],
  ['lbIlsPct', 'ILS, share of the real tip\'s speed at rod-straight', '%', 0, { range: [83, 89] }],
  ['lbButtMinAfterRsp', 'Butt\'s slowest rotation in the 0.1 s after rod-straight', '°/s', 0, { about: 15, within: 10 }],
  ['lbButtSecondPeak', 'Butt\'s second peak before +0.1 s', '°/s', 0, { about: 160, within: 40 }],
];
// Their four casts, Table 1: [event, t and tip speed for casts 1 to 4].
export const LOVOLL_TABLE = [
  ['MAV', [-0.148, 15], [-0.118, 14], [-0.159, 13], [-0.117, 14]],
  ['MCL', [-0.093, 18], [-0.074, 18], [-0.089, 18], [-0.072, 20]],
  ['MAV/2', [-0.081, 19], [-0.068, 18], [-0.086, 18], [-0.059, 21]],
  ['RSP', [0, 24], [0, 22], [0, 22], [0, 26]],
  ['MCF', [0.058, 5], [0.05, 5], [0.06, 6], [0.048, 7]],
  ['ILS', [-0.148, 19], [-0.122, 19], [-0.162, 20], [-0.118, 22]],
];
export const inPublished = (v, p) => (v == null ? null : p.range ? v >= p.range[0] && v <= p.range[1] : Math.abs(v - p.about) <= p.within);

const r3 = (v) => (Number.isFinite(v) ? Number(v.toFixed(3)) : null);
const entryOf = (id) => CASTS.find((c) => c.id === id);
const build = (id, L, f) => (t0, hand, lineOut) => buildCast(id, t0, hand, { lineOut: lineOut ?? L, power: f.pm, pauseAdd: f.pauseAdd });

// The stroke in a caster's terms, read off the cast itself.
function strokeTerms(c, id, L) {
  const k = c.keys;
  const d = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  return {
    backStopDeg: r3(k[2].a * DEG), forwardStartDeg: r3(k[3].a * DEG), forwardStopDeg: r3(k[4].a * DEG),
    forwardArcDeg: r3((k[3].a - k[4].a) * DEG), driftDeg: r3((k[3].a - k[2].a) * DEG),
    liftEndDeg: r3(k[1].a * DEG),
    backHandTravelCm: r3(d(k[1], k[2]) * 100), forwardHandTravelCm: r3(d(k[3], k[4]) * 100),
    backHandPathDeg: r3(Math.atan2(k[2].y - k[1].y, k[2].x - k[1].x) * DEG), forwardHandPathDeg: r3(Math.atan2(k[4].y - k[3].y, k[4].x - k[3].x) * DEG),
    backStrokeS: r3(k[2].t - k[1].t), pauseS: r3(k[3].t - k[2].t), forwardStrokeS: r3(k[4].t - k[3].t),
    options: castOptions(id, L), // casterCast options; null for the scripted cast
  };
}

// One figure and its plain-stroke measures. `commit` is what the header says drew it.
export function renderOne(id, L, commit) {
  const e = entryOf(id);
  const run = runBuilt(build(id, L, { pm: 1, pauseAdd: 0 }), { lineOut: L, rig: e.physics, record: true });
  const svg = strobeSvg(run, { title: `${e.id}: ${e.name}, ${L} m of line`, stamp: `Version ${e.id} · status: ${e.status} · drawn by code at commit ${commit}`, L, rigOpts: e.physics });
  const plain = Object.fromEntries([...MEASURES, ...EVENTS].map(([k]) => [k, r3(run[k])]));
  return { svg, plain, stroke: strokeTerms(run.cast, id, L) };
}

if (!isMainThread && workerData === 'casts') {
  parentPort.on('message', (t) => {
    let res;
    try {
      if (t.render) res = renderOne(t.id, t.L, t.commit);
      else { const m = runBuilt(build(t.id, t.L, t.f), { lineOut: t.L, rig: entryOf(t.id).physics }); res = Object.fromEntries([...MEASURES, ...EVENTS].map(([k]) => [k, m[k]])); }
    } catch (err) { res = { error: String(err && err.stack || err) }; }
    parentPort.postMessage(res);
  });
}

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const platformTag = () => `${process.platform}-${process.arch}`;

// WCAG contrast ratio of two #rrggbb colours.
export function contrast(a, b) {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---- the page ------------------------------------------------------------------
// The sim's palette (controls/index.html). Each text pair is over 8:1; tests check.
export const PALETTE = { bg: '#0a0a0f', raised: '#171b22', rule: '#3a4450', cream: '#e6e4d2', muted: '#c2cbd0', accent: '#7fd3e3' };
const REPO = 'https://github.com/andyed/fly-casting-sim/blob/';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const lm = (L) => `${L}m`;

// A GitHub permalink to a function at a pushed commit (the convention of
// scripts/check-reference.mjs: pinned sha, a line range, and a data-anchor
// token that must appear in those lines).
function sourceLink(pin, file, fn) {
  const git = (...a) => execFileSync('git', a, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', maxBuffer: 64 << 20 });
  const lines = git('show', `${pin}:${file}`).split('\n');
  const token = `export function ${fn}(`;
  const a = lines.findIndex((l) => l.startsWith(token));
  if (a < 0) throw new Error(`${fn} not in ${file} at ${pin}`);
  let b = a;
  while (b < lines.length - 1 && lines[b] !== '}') b++;
  return `<a href="${REPO}${pin}/${file}#L${a + 1}-L${b + 1}" data-anchor="${esc(token)}"><code>${fn}</code> in ${file}</a>`;
}

export function page(manifest, records, pin) {
  const P = PALETTE;
  const fmt = (v, d) => (v == null ? 'n/a' : Number(v).toFixed(d));
  // A published value for one of the two columns: measured casts, or
  // simulations and bands.
  const pubValue = (p, d) => (p.range ? `${fmt(p.range[0], d)} to ${fmt(p.range[1], d)}` : `about ${fmt(p.about, d)}`);
  const pub = (k, d, measured) => { const p = PUBLISHED[k]; return !p || (p.kind === 'measured') !== measured ? '' : pubValue(p, d); };
  const plays = (id) => {
    const out = [];
    let from = 0;
    for (const r of manifest.standardPlan) { const to = r.below == null ? null : Number(r.below.toFixed(2)); if (r.id === id) out.push(to == null ? `above ${from} m` : from === 0 ? `under ${to} m` : `from ${from} to ${to} m`); from = to; }
    return out;
  };
  let h = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cast versions · Fly casting sim</title>
<meta name="description" content="Every cast the fly casting sim has had, by version: a strobe figure and the measures of each, regenerated from its code.">
<meta name="theme-color" content="${P.bg}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@500;600;700;800&display=swap">
<style>
/* The sim's own palette. Every text pair is at least 8:1 on --bg and on --raised. */
:root { color-scheme: dark; --bg: ${P.bg}; --raised: ${P.raised}; --rule: ${P.rule}; --cream: ${P.cream}; --muted: ${P.muted}; --accent: ${P.accent}; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body {
  margin: 0; background: var(--bg); color: var(--cream);
  font: 500 17px/1.5 "Figtree", "SF Pro Display", "Segoe UI", system-ui, sans-serif; -webkit-font-smoothing: antialiased;
  padding: max(28px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(56px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
main { max-width: 78rem; margin: 0 auto; display: flex; flex-direction: column; gap: 44px; }
h1 { font-size: 2.1rem; line-height: 1.1; font-weight: 800; margin: 0; text-wrap: balance; }
h2 { font-size: 1.35rem; line-height: 1.2; font-weight: 700; margin: 0; text-wrap: balance; }
p { margin: 0; max-width: 46rem; }
a { color: var(--accent); text-underline-offset: 3px; }
a:focus-visible, .fig:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
nav, .lengths { display: flex; flex-wrap: wrap; gap: 4px 20px; }
nav { margin-top: 10px; }
nav a, .lengths a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; }
section { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
code { font: 600 1rem/1.4 ui-monospace, "SF Mono", Menlo, monospace; color: var(--cream); background: var(--raised); border: 1px solid var(--rule); border-radius: 5px; padding: 2px 8px; overflow-wrap: anywhere; }
.head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
.chip { font: 700 1rem/1 "Figtree", system-ui, sans-serif; color: var(--cream); background: var(--raised); border: 2px solid var(--rule); border-radius: 999px; padding: 7px 12px; white-space: nowrap; }
.chip.standard { border-color: var(--accent); }
.chip.what-if { border-style: dashed; border-color: var(--cream); }
.muted { color: var(--muted); }
.fig { overflow-x: auto; border: 1px solid var(--rule); border-radius: 8px; background: #ffffff; max-width: 100%; }
.fig img { display: block; width: 1216px; max-width: none; height: auto; }
.tablewrap { overflow-x: auto; max-width: 100%; }
table { border-collapse: collapse; font-size: 1rem; min-width: 34rem; }
th, td { text-align: left; padding: 7px 14px 7px 0; border-bottom: 1px solid var(--rule); vertical-align: top; }
th { color: var(--muted); font-weight: 700; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Cast versions</h1>
    <nav aria-label="Site"><a href="../">Open the sim</a><a href="../controls/">Controls</a><a href="../reference/">Technical reference</a><a href="../essay/">Essay: The Loop Acts Like a Wave</a></nav>
    <p class="muted">Each version's figure and numbers are regenerated from its code (<code>node scripts/casts.mjs</code>, here at commit <code>${esc(manifest.generated.commit)}</code>); superseded versions are kept. Measures are the plain stroke, then the range over fifteen strokes (five powers by three pauses).</p>
  </header>
`;
  for (const c of manifest.casts) {
    const L0 = c.lengths.includes(9) ? 9 : c.lengths[0];
    const rec = records[`${c.id}/${L0}`];
    const where = c.status === 'standard' || plays(c.id).length ? plays(c.id) : [];
    const phys = Object.keys(c.physics).length ? `Physics changed from the shipped sim: <code>${esc(JSON.stringify(c.physics))}</code>.` : 'Shipped rod, line, drag and solver.';
    h += `
  <section id="${c.id}">
    <div class="head"><h2>${esc(c.id)} · ${esc(c.name)}</h2><span class="chip ${c.status}">${esc(c.status)}</span></div>
    <p><b>Why.</b> ${esc(c.why)}</p>
    <p><b>What is wrong with it.</b> ${esc(c.wrong)}</p>
    <p class="muted">${phys} Introduced ${esc(c.introduced.date)} at <code>${esc(c.introduced.commit)}</code>. ${where.length ? `The standard cast plays this version ${esc(where.join(' and '))}. ` : ''}Source: ${sourceLink(pin, c.file, c.fn)}${c.preset ? `, preset <code>${esc(c.preset)}</code>` : ''}.</p>
    <div class="fig" tabindex="0" role="group" aria-label="${esc(c.id)} at ${L0} m, strobe figure; scrolls sideways"><img src="${c.id}/${lm(L0)}.svg" width="1216" height="${rec.figure.height}" loading="lazy" alt="${esc(`${c.name}, ${L0} m of line: rod and line at twelve instants through the back cast and the forward cast. Back cast launched ${fmt(rec.measures.backFlyLegDeg.plain, 0)} degrees above level; lowest point behind the caster ${fmt(rec.measures.backClear.plain, 2)} m before the forward stop and ${fmt(rec.measures.backClearAfterStop.plain, 2)} m after.`)}"></div>
    <div class="lengths" aria-label="${esc(c.id)}: figures, records and the sim by line length"><a href="${c.id}/${lm(L0)}.svg">Open the ${L0} m figure full size</a><a href="../?cast=${c.id}&amp;line=${L0}">Play it in the sim</a>${c.lengths.map((L) => `<a href="${c.id}/${lm(L)}.svg">${L} m figure</a><a href="${c.id}/${lm(L)}.json">${L} m numbers</a>`).join('')}</div>
    <div class="tablewrap" tabindex="0" role="group" aria-label="${esc(c.id)} measures at ${L0} m; scrolls sideways on a narrow screen">
    <table>
      <thead><tr><th>At ${L0} m of line</th><th class="n">Plain stroke</th><th class="n">Fifteen strokes</th><th class="n">Measured casts</th><th class="n">Simulation or band</th></tr></thead>
      <tbody>
${MEASURES.map(([k, label, unit, d]) => { const m = rec.measures[k]; return `        <tr><td>${esc(label)}${unit ? `, ${esc(unit)}` : ''}</td><td class="n">${fmt(m.plain, d)}</td><td class="n">${m.min == null ? 'n/a' : `${fmt(m.min, d)} to ${fmt(m.max, d)}`}</td><td class="n">${pub(k, d, true)}</td><td class="n">${pub(k, d, false)}</td></tr>`; }).join('\n')}
      </tbody>
    </table>
    </div>
    <div class="tablewrap" tabindex="0" role="group" aria-label="${esc(c.id)} against Løvoll and Borger's events at ${L0} m; scrolls sideways on a narrow screen">
    <table>
      <thead><tr><th>Forward cast at ${L0} m, Løvoll and Borger's events</th><th class="n">Fifteen strokes, mean</th><th class="n">Range</th><th class="n">Their four casts</th><th>Against theirs</th></tr></thead>
      <tbody>
${EVENTS.map(([k, label, unit, d, p]) => { const m = rec.events[k]; const their = p.range ? `${fmt(p.range[0], d)} to ${fmt(p.range[1], d)}` : `about ${fmt(p.about, d)} (one cast)`; const mark = m.verdict === 'inside' ? '✓ inside' : m.verdict === 'outside' ? '✗ outside' : 'not measured'; return `        <tr><td>${esc(label)}${unit ? `, ${esc(unit)}` : ''}</td><td class="n">${fmt(m.mean, d)}</td><td class="n">${m.min == null ? 'n/a' : `${fmt(m.min, d)} to ${fmt(m.max, d)}`}</td><td class="n">${their}</td><td><b>${mark}</b></td></tr>`; }).join('\n')}
      </tbody>
    </table>
    </div>
  </section>
`;
  }
  h += `
  <section id="published">
    <h2>Where the published values come from</h2>
    <p class="muted">Measured values are from filmed or gyro-instrumented casts. Ekander's 50 ft overhead reference cast is a simulation, a stroke set to match a benchmark, and its values are not measurements.</p>
    <div class="tablewrap" tabindex="0" role="group" aria-label="Published values by kind and source; scrolls sideways on a narrow screen">
    <table>
      <thead><tr><th>Measure</th><th class="n">Value</th><th>Kind</th><th>Source</th></tr></thead>
      <tbody>
${MEASURES.filter(([k]) => PUBLISHED[k]).map(([k, label, unit, d]) => `        <tr><td>${esc(label)}${unit ? `, ${esc(unit)}` : ''}</td><td class="n">${pubValue(PUBLISHED[k], d)}</td><td>${esc(KIND_LABEL[PUBLISHED[k].kind])}</td><td>${esc(PUBLISHED[k].source)}</td></tr>`).join('\n')}
      </tbody>
    </table>
    </div>
  </section>
  <section id="measured">
    <h2>The measured casts the events are set beside</h2>
    <p class="muted">${esc(LOVOLL)}. Times are from rod-straight (RSP); tip speeds are whole m/s in the source. Chord and butt-rate values come from their Figure 1, one cast; their chord is measured from the handle, the model's from the hand, so chords are compared as a share of the straight rod. ILS here is computed from the grip's path alone.</p>
    <div class="tablewrap" tabindex="0" role="group" aria-label="Løvoll and Borger, Table 1; scrolls sideways on a narrow screen">
    <table>
      <thead><tr><th>Event</th>${[1, 2, 3, 4].map((n) => `<th class="n">Cast ${n}: s</th><th class="n">m/s</th>`).join('')}</tr></thead>
      <tbody>
${LOVOLL_TABLE.map(([name, ...cs]) => `        <tr><td>${name}</td>${cs.map(([t, v]) => `<td class="n">${t.toFixed(3)}</td><td class="n">${v}</td>`).join('')}</tr>`).join('\n')}
      </tbody>
    </table>
    </div>
  </section>
</main>
</body>
</html>
`;
  return h;
}

// ---- generate ---------------------------------------------------------------------
if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = new URL('../', import.meta.url);
  const git = (...a) => execFileSync('git', a, { cwd: fileURLToPath(root), encoding: 'utf8' }).trim();
  const dirty = git('status', '--porcelain', '--', 'src', 'scripts').length > 0;
  const commit = git('rev-parse', '--short', 'HEAD') + (dirty ? '+uncommitted' : '');
  // Source links are pinned to a commit GitHub serves: origin/main's.
  const pin = arg('pin', git('rev-parse', 'origin/main'));
  // --page: rebuild casts/index.html from the committed manifest and records
  // (a change to the page alone; no casts are run).
  if (process.argv.includes('--page')) {
    const manifest = JSON.parse(readFileSync(new URL('casts/casts.json', root), 'utf8'));
    const records = {};
    for (const c of manifest.casts) for (const f of c.files) records[`${c.id}/${f.lineOut}`] = JSON.parse(readFileSync(new URL(`casts/${f.json}`, root), 'utf8'));
    writeFileSync(new URL('casts/index.html', root), page(manifest, records, pin));
    console.log('casts/index.html rebuilt');
    process.exit(0);
  }
  const jobs = Number(arg('jobs', Math.max(1, Math.min(8, os.availableParallelism() - 4))));

  const tasks = [];
  for (const c of CASTS) for (const L of c.lengths) {
    tasks.push({ key: `${c.id}/${L}`, render: true, id: c.id, L, commit });
    for (const f of FAMILY15) tasks.push({ key: `${c.id}/${L}`, id: c.id, L, f });
  }
  const results = new Array(tasks.length);
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    for (let w = 0; w < Math.min(jobs, tasks.length); w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: 'casts' });
      let cur = -1;
      const feed = () => { if (next < tasks.length) { cur = next++; worker.postMessage(tasks[cur]); } else worker.terminate(); };
      worker.on('message', (res) => { if (res.error) return reject(new Error(res.error)); results[cur] = res; if (++done === tasks.length) resolve(); feed(); });
      worker.on('error', reject);
      feed();
    }
  });

  const records = {};
  const manifest = {
    scheme: 'cast-<n>-<slug>: a cast of the sim as shipped, numbered in the order it was made. whatif-<n>-<slug>: a stroke searched under other physics. Ids are never reused or renumbered.',
    generated: { commit, platform: platformTag(), node: process.version },
    family: { power: [0.85, 0.92, 1, 1.08, 1.15], pauseAdd: [-0.08, 0, 0.08] },
    published: PUBLISHED,
    standardPlan: STANDARD_PLAN.map((r) => ({ below: Number.isFinite(r.below) ? r.below : null, id: r.id, why: r.why })),
    casts: [],
  };
  for (const c of CASTS) {
    mkdirSync(new URL(`casts/${c.id}/`, root), { recursive: true });
    const files = [];
    for (const L of c.lengths) {
      const key = `${c.id}/${L}`;
      const idx = tasks.map((t, i) => (t.key === key ? i : -1)).filter((i) => i >= 0);
      const one = results[idx[0]];
      const fam = idx.slice(1).map((i) => results[i]);
      const measures = {};
      for (const [k, label, unit] of MEASURES) {
        const a = fam.map((m) => m[k]).filter(Number.isFinite);
        measures[k] = { label, unit, plain: one.plain[k], mean: a.length ? r3(a.reduce((x, y) => x + y, 0) / a.length) : null, min: a.length ? r3(Math.min(...a)) : null, max: a.length ? r3(Math.max(...a)) : null, n: a.length, ...(PUBLISHED[k] ? { published: PUBLISHED[k] } : {}) };
      }
      // The same for Løvoll and Borger's events, each marked against their casts
      // by its mean over the fifteen strokes.
      const events = {};
      for (const [k, label, unit, , published] of EVENTS) {
        const a = fam.map((m) => m[k]).filter(Number.isFinite);
        const mean = a.length ? r3(a.reduce((x, y) => x + y, 0) / a.length) : null;
        const inside = inPublished(mean, published);
        events[k] = { label, unit, plain: one.plain[k], mean, min: a.length ? r3(Math.min(...a)) : null, max: a.length ? r3(Math.max(...a)) : null, n: a.length, published, verdict: inside == null ? 'not measured' : inside ? 'inside' : 'outside' };
      }
      const height = Number(/height="(\d+(?:\.\d+)?)"/.exec(one.svg)[1]);
      const rec = { id: c.id, name: c.name, status: c.status, lineOut: L, physics: c.physics, generated: { commit }, figure: { file: `${lm(L)}.svg`, width: 1216, height }, stroke: one.stroke, measures, events, eventsSource: LOVOLL };
      records[key] = rec;
      writeFileSync(new URL(`casts/${c.id}/${lm(L)}.svg`, root), one.svg);
      writeFileSync(new URL(`casts/${c.id}/${lm(L)}.json`, root), JSON.stringify(rec, null, 1) + '\n');
      files.push({ lineOut: L, svg: `${c.id}/${lm(L)}.svg`, json: `${c.id}/${lm(L)}.json`, svgSha256: sha256(one.svg) });
    }
    const { presets, ...meta } = c;
    manifest.casts.push({ ...meta, files });
  }
  writeFileSync(new URL('casts/casts.json', root), JSON.stringify(manifest, null, 1) + '\n');
  writeFileSync(new URL('casts/index.html', root), page(manifest, records, pin));
  console.log(`casts/: ${manifest.casts.length} versions, ${manifest.casts.reduce((n, c) => n + c.files.length, 0)} figures, drawn at ${commit}; source links pinned to ${pin.slice(0, 7)}`);
  if (dirty) console.log('NOTE: src/ or scripts/ has uncommitted changes; commit and run again before committing casts/.');
}
