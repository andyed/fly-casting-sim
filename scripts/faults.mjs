// The casting-fault gallery: every fault in src/faults.js run on the sim's
// default rig, measured against the clean reference cast, and drawn.
// Deterministic: fixed 1/60 s frames, no wall clock, no randomness.
//   node scripts/faults.mjs  ->  faults/faults.json, faults/svg/*.svg, faults/index.html
// Takes a few minutes (about 450 casts).
//
// PENDING RE-BASE. The sim's standard cast is now the clean reference stroke
// (src/standard.js). The faults here are still departures from the OLD
// keyframed stroke (stroke.js overheadCast), and "clean" and "the reference"
// in this file mean that old cast, which itself tails by about 94 cm. They
// are to be rewritten as departures from the standard cast; until then this
// file, scripts/faults.mjs and their tests run against the old cast as before.
import { writeFileSync, mkdirSync } from 'node:fs';
import { FAULTS, FAMILY, CLEAN, withStroke } from '../src/faults.js';
import { runCast, flat } from '../src/measure.js';

const OUT = new URL('../faults/', import.meta.url);
mkdirSync(new URL('svg/', OUT), { recursive: true });

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const r2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));

// The numbers summarised over the stroke family.
const KEYS = [
  'tip.dipCm', 'tip.domeCm', 'tip.belowChordCm', 'tip.launchDeg', 'tip.speedAtStraight',
  'rod.loadCm', 'rod.loadAt', 'rod.counterflexCm', 'rod.peakTensionN', 'rod.peakTensionAt',
  'line.loopHeightCm', 'line.tailCm', 'line.tailFrames', 'line.flyLegDipCm', 'line.rodLegWaveCm', 'line.rodLegTensionN',
  'line.straight', 'line.flyX', 'line.peakFly', 'line.shot',
  'back.reach', 'back.straightAtFwdStart', 'back.lowestBehind', 'back.groundBehindM', 'back.peakFly',
];

const strip = (res) => { const { rec, settled, ...rest } = res; return rest; };
function family(spec, lineHand) {
  return FAMILY.map((st) => flat(runCast(withStroke(spec, st), { lineHand })));
}
// Fault against reference, paired stroke by stroke. A metric that is null on
// either side of a pair (no loop to measure, say) drops that pair; n says how
// many pairs are left.
function versus(runs, ref) {
  const o = {};
  for (const k of KEYS) {
    const pairs = runs.map((r, i) => [r[k], ref[i][k]]).filter(([a, b]) => a != null && b != null);
    if (!pairs.length) { o[k] = { n: 0 }; continue; }
    const d = pairs.map(([a, b]) => a - b);
    o[k] = {
      fault: r2(mean(pairs.map((p) => p[0]))), ref: r2(mean(pairs.map((p) => p[1]))),
      diff: r2(mean(d)), diffMin: r2(Math.min(...d)), diffMax: r2(Math.max(...d)),
      up: d.filter((v) => v > 0).length, down: d.filter((v) => v < 0).length, n: pairs.length,
      faultMin: r2(Math.min(...pairs.map((p) => p[0]))), faultMax: r2(Math.max(...pairs.map((p) => p[0]))),
    };
  }
  return o;
}

// ---- run everything ----------------------------------------------------------
const log = (...a) => process.stderr.write(a.join(' ') + '\n');
const cleanRec = runCast({}, { record: true });
const cleanAgain = runCast({});
const J = {
  note: 'All casts: makeRig({ lineOut: 9 }) with default rod, line and leader (the line-length fault changes lineOut only), 90 settling frames, then the stroke. Lengths in cm or m as named, angles in degrees, times in seconds, tension in newtons, speeds in m/s. Family = 5 powers x 3 pause offsets, paired with the reference stroke by stroke.',
  clean: strip(cleanRec),
  // The same cast run twice must give the same numbers: nothing carries over.
  cleanRepeatIdentical: JSON.stringify(strip(cleanRec)) === JSON.stringify(strip(cleanAgain)),
  settled: cleanRec.settled,
  faults: {},
};
const famCache = new Map();
const refFamily = (key, spec, lineHand) => {
  if (!famCache.has(key)) famCache.set(key, family(spec, lineHand));
  return famCache.get(key);
};
J.cleanFamily = versus(refFamily('clean', {}, []), refFamily('clean', {}, []));

const drawn = [];
for (const f of FAULTS) {
  log(f.id);
  const refSpec = f.refLevel != null ? f.spec(f.refLevel) : {};
  const refHand = f.refLineHand ?? [];
  const refKey = f.refLevel != null ? `${f.id}:ref` : f.refLineHand ? JSON.stringify(f.refLineHand) : 'clean';
  const levels = f.levels.map((v) => ({ level: v, ...strip(runCast(f.spec(v), { lineHand: f.windows(v) })) }));
  const fam = family(f.spec(f.show), f.windows(f.show));
  const ref = refFamily(refKey, refSpec, refHand);
  const shown = runCast(f.spec(f.show), { lineHand: f.windows(f.show), record: true });
  const refRec = refKey === 'clean' ? cleanRec : runCast(refSpec, { lineHand: refHand, record: true });
  J.faults[f.id] = {
    title: f.title, expect: f.expect, motion: f.motion, pattern: f.pattern, verdict: f.verdict, confidence: f.confidence,
    param: f.param, show: f.show, reference: refKey === 'clean' ? 'the clean cast' : f.refLevel != null ? `level ${f.refLevel}` : 'the well-timed line hand',
    shown: strip(shown), referenceCast: strip(refRec), levels, family: versus(fam, ref),
  };
  drawn.push({ f, shown, refRec, refIsClean: refKey === 'clean' });
}
writeFileSync(new URL('faults.json', OUT), JSON.stringify(J, null, 1));

// ---- drawing -----------------------------------------------------------------
// White ground, near-black text (#111 on #fff is 18.9:1); every label is 14 px
// or larger at natural size. Colour carries the line's time order only, and
// each colour is named in the legend in black text.
const INK = '#111111';
const TIMES = [0.1, 0.25, 0.4, 0.6, 0.85]; // s after the forward stop
const COLS = ['#1b4f9c', '#0b7a75', '#6a3fb0', '#a85a00', '#a8123e'];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (x, y, s, { size = 14, bold = false, anchor = 'start' } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${INK}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
const frameAt = (rec, t) => rec.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const poly = (pts, attrs) => `<polyline fill="none" points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" ${attrs}/>`;

// The stroke close up: hand path, rod at four instants, tip path.
// World box holding the rods and tip paths of both casts, so the two stroke
// panels share one scale.
function strokeView(recs, w, h) {
  let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
  for (const rec of recs) {
    const m = rec.marks;
    for (const t of [m.fwdStart, rec.loadT, rec.rspT ?? m.fwdStop, rec.counterT ?? m.fwdStop + 0.1]) {
      const f = frameAt(rec, t);
      for (let k = 0; k <= f.tip; k++) { xa = Math.min(xa, f.x[k]); xb = Math.max(xb, f.x[k]); ya = Math.min(ya, f.y[k]); yb = Math.max(yb, f.y[k]); }
    }
  }
  const padTop = 62, padBottom = 62, padSide = 26; // room for the title, the number tags and the two caption lines
  const sc = Math.min((w - 2 * padSide) / (xb - xa), (h - padTop - padBottom) / (yb - ya));
  return { sc, vx0: (xa + xb) / 2 - w / 2 / sc, vy1: yb + padTop / sc };
}

function strokePanel(res, x0, y0, w, h, title, clipId, view) {
  const { rec } = res;
  const m = rec.marks;
  const { sc, vx0, vy1 } = view;
  const X = (x) => x0 + (x - vx0) * sc;
  const Y = (y) => y0 + (vy1 - y) * sc;
  let s = `<clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}"/></clipPath>`;
  s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff" stroke="#444444"/>`;
  s += `<g clip-path="url(#${clipId})">`;
  // Rod at: forward start, hardest bend, rod straight (or the stop), deepest counterflex.
  const instants = [m.fwdStart, rec.loadT, rec.rspT ?? m.fwdStop, rec.counterT ?? m.fwdStop + 0.1];
  const tags = [];
  instants.forEach((t, i) => {
    const f = frameAt(rec, t);
    const pts = [];
    for (let k = 0; k <= f.tip; k++) pts.push([X(f.x[k]), Y(f.y[k])]);
    s += poly(pts, `stroke="#555555" stroke-width="${i === 0 ? 2.5 : 2}"${i === 3 ? ' stroke-dasharray="6 4"' : ''}`);
    tags.push({ i, x: X(f.x[f.tip]), y: Y(f.y[f.tip]) });
  });
  // Tip path: solid to the rod-straight instant, dashed through the counterflex.
  const tEnd = rec.rspT ?? m.fwdStop + 0.15;
  const tAfter = (rec.counterT ?? tEnd) + 0.02;
  s += poly(rec.tipS.filter((p) => p.t >= m.fwdStart && p.t <= tEnd).map((p) => [X(p.x), Y(p.y)]), 'stroke="#a8123e" stroke-width="3"');
  s += poly(rec.tipS.filter((p) => p.t >= tEnd && p.t <= tAfter).map((p) => [X(p.x), Y(p.y)]), 'stroke="#a8123e" stroke-width="2" stroke-dasharray="3 4"');
  // Hand path over the forward stroke.
  const hp = [];
  for (let t = m.fwdStart; t <= m.fwdStop + 1e-9; t += 1 / 240) { const p = rec.at(t); hp.push([X(p.x), Y(p.y)]); }
  s += poly(hp, 'stroke="#111111" stroke-width="5" stroke-linecap="round"');
  s += '</g>';
  // Number tags at the tips, pushed apart so they never sit on each other.
  tags.sort((a, b) => a.x - b.x);
  let lastX = -Infinity;
  for (const t of tags) {
    let tx = Math.max(t.x, lastX + 18);
    tx = Math.min(x0 + w - 12, Math.max(x0 + 12, tx));
    const ty = Math.max(y0 + 44, Math.min(y0 + h - 60, t.y - 10));
    s += `<circle cx="${tx.toFixed(1)}" cy="${(ty - 5).toFixed(1)}" r="10" fill="#ffffff" stroke="${INK}"/>` + text(tx, ty, String(t.i + 1), { anchor: 'middle', bold: true });
    lastX = tx;
  }
  s += text(x0 + 10, y0 + 22, title, { size: 16, bold: true });
  s += text(x0 + 10, y0 + h - 30, `tip path dips ${res.tip.dipCm} cm, domes ${res.tip.domeCm} cm`);
  s += text(x0 + 10, y0 + h - 10, `bend ${res.rod.loadCm} cm, counterflex ${res.rod.counterflexCm ?? 'none'}${res.rod.counterflexCm == null ? '' : ' cm'}`);
  return s;
}

// Rod-butt rotation speed against time, reference and fault overlaid.
function rotChart(ref, shown, x0, y0, w, h, refName) {
  const padL = 58, padB = 44, padT = 30;
  const series = [ref, shown].map((r) => r.rec.rot.filter((p) => p.t >= r.rec.marks.fwdStart - 0.03 && p.t <= r.rec.marks.fwdStop + 0.1).map((p) => ({ t: p.t - r.rec.stop, w: -p.w })));
  const tMin = Math.min(...series.flat().map((p) => p.t)), tMax = Math.max(...series.flat().map((p) => p.t));
  const wMax = Math.max(100, ...series.flat().map((p) => p.w));
  const top = Math.ceil(wMax / 100) * 100;
  const X = (t) => x0 + padL + ((t - tMin) / (tMax - tMin)) * (w - padL - 12);
  const Y = (v) => y0 + padT + (1 - Math.max(0, v) / top) * (h - padT - padB);
  let s = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff" stroke="#444444"/>`;
  s += text(x0 + 10, y0 + 20, 'Rod-butt rotation speed (°/s)', { size: 15, bold: true });
  for (let v = 0; v <= top; v += top > 400 ? 200 : 100) {
    s += `<line x1="${x0 + padL}" x2="${x0 + w - 12}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#cccccc"/>` + text(x0 + padL - 6, Y(v) + 5, String(v), { anchor: 'end' });
  }
  const step = tMax - tMin > 0.5 ? 0.2 : 0.1;
  for (let t = Math.ceil(tMin / step) * step; t <= tMax + 1e-9; t += step) {
    s += `<line x1="${X(t).toFixed(1)}" x2="${X(t).toFixed(1)}" y1="${Y(0).toFixed(1)}" y2="${(Y(0) + 5).toFixed(1)}" stroke="${INK}"/>` + text(X(t), Y(0) + 20, (Math.abs(t) < 1e-9 ? 0 : t).toFixed(1), { anchor: 'middle' });
  }
  s += text(x0 + padL + (w - padL - 12) / 2, y0 + h - 6, 'time from the forward stop (s)', { anchor: 'middle' });
  // Fault first, reference dashed on top, so identical curves both show.
  s += poly(series[1].map((p) => [X(p.t), Y(p.w)]), 'stroke="#a8123e" stroke-width="3"');
  s += poly(series[0].map((p) => [X(p.t), Y(p.w)]), 'stroke="#333333" stroke-width="2.5" stroke-dasharray="7 5"');
  // Key, top left under the title, where the curves are still near zero.
  const kx = x0 + padL + 8, ky = y0 + padT + 16;
  s += `<line x1="${kx}" x2="${kx + 34}" y1="${ky}" y2="${ky}" stroke="#333333" stroke-width="2.5" stroke-dasharray="7 5"/>` + text(kx + 42, ky + 5, refName);
  s += `<line x1="${kx}" x2="${kx + 34}" y1="${ky + 22}" y2="${ky + 22}" stroke="#a8123e" stroke-width="3"/>` + text(kx + 42, ky + 27, 'fault');
  return s;
}

// The whole line at the start of the forward stroke and at five instants
// after the stop.
function linePanel(res, x0, y0, w, title, extra, clipId) {
  const { rec } = res;
  const vx0 = -13.2, vx1 = 15.8, vy1 = 7.5;
  const sc = w / (vx1 - vx0);
  const h = vy1 * sc + 26;
  const X = (x) => x0 + (x - vx0) * sc;
  const Y = (y) => y0 + (vy1 - y) * sc;
  let s = `<rect x="${x0}" y="${y0}" width="${w}" height="${h.toFixed(1)}" fill="#ffffff" stroke="#444444"/>`;
  s += `<line x1="${x0}" x2="${x0 + w}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="${INK}" stroke-width="1.5"/>`;
  for (let x = -12; x <= 14; x += 2) {
    s += `<line x1="${X(x).toFixed(1)}" x2="${X(x).toFixed(1)}" y1="${Y(0).toFixed(1)}" y2="${(Y(0) + 5).toFixed(1)}" stroke="${INK}"/>` + text(X(x), Y(0) + 20, String(x), { anchor: 'middle' });
  }
  for (const yv of [2, 4, 6]) {
    s += `<line x1="${x0}" x2="${x0 + 6}" y1="${Y(yv).toFixed(1)}" y2="${Y(yv).toFixed(1)}" stroke="${INK}"/>` + text(x0 + 10, Y(yv) + 5, `${yv} m up`);
  }
  const draw = (t, col, dash, wLine) => {
    const f = frameAt(rec, t);
    const rod = [], line = [];
    for (let k = 0; k <= f.tip; k++) rod.push([X(f.x[k]), Y(f.y[k])]);
    for (let k = f.tip; k < f.n; k++) line.push([X(f.x[k]), Y(f.y[k])]);
    return poly(rod, 'stroke="#777777" stroke-width="2"') + poly(line, `stroke="${col}" stroke-width="${wLine}"${dash ? ` stroke-dasharray="${dash}"` : ''}`);
  };
  s += `<clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${w}" height="${h.toFixed(1)}"/></clipPath><g clip-path="url(#${clipId})">`;
  if (extra) s += draw(rec.marks.backStart, '#333333', '2 5', 2);
  s += draw(rec.marks.fwdStart, '#333333', '8 5', 2);
  TIMES.forEach((dt, i) => { s += draw(rec.stop + dt, COLS[i], null, 2.5); });
  s += '</g>';
  s += text(x0 + 110, y0 + 22, title, { size: 16, bold: true });
  return { s, h };
}

function figure({ f, shown, refRec, refIsClean }) {
  const W = 1280;
  const refName = refIsClean ? 'clean' : f.refLevel != null ? 'tip at the water' : 'well timed';
  const RefName = refName[0].toUpperCase() + refName.slice(1);
  const lv = `${f.show}${f.unit ?? ''}`;
  let s = '';
  s += text(20, 32, `${f.title}`, { size: 22, bold: true });
  s += text(20, 58, `Shown: ${f.param} = ${lv}${f.confidence === 'low' ? '. Low confidence: the line hand model is crude.' : ''}`, { size: 15 });
  const pw = 400, ph = 300, top = 76;
  const view = strokeView([refRec.rec, shown.rec], pw, ph);
  s += strokePanel(refRec, 20, top, pw, ph, `${RefName}: forward stroke`, 'c1', view);
  s += strokePanel(shown, 20 + pw + 14, top, pw, ph, 'Fault: forward stroke', 'c2', view);
  s += rotChart(refRec, shown, 20 + 2 * (pw + 14), top, W - 40 - 2 * (pw + 14), ph, refName);
  let y = top + ph + 24;
  s += `<line x1="20" x2="54" y1="${y - 5}" y2="${y - 5}" stroke="#111111" stroke-width="5" stroke-linecap="round"/>` + text(62, y, 'hand path');
  s += `<line x1="160" x2="194" y1="${y - 5}" y2="${y - 5}" stroke="#a8123e" stroke-width="3"/>` + text(202, y, 'rod tip path (dotted after the rod straightens)');
  s += `<line x1="560" x2="594" y1="${y - 5}" y2="${y - 5}" stroke="#555555" stroke-width="2"/>` + text(602, y, 'rod at: 1 stroke start, 2 hardest bend, 3 rod straight, 4 deepest counterflex');
  y += 22;
  const extra = f.id.startsWith('pickup');
  const a = linePanel(refRec, 20, y, W - 40, `${RefName}: the line`, extra, 'c3');
  s += a.s;
  y += a.h + 14;
  const b = linePanel(shown, 20, y, W - 40, 'Fault: the line', extra, 'c4');
  s += b.s;
  y += b.h + 22;
  s += text(W / 2, y, 'distance in front of the caster\'s hand (m); heights above the water', { anchor: 'middle' });
  y += 26;
  let lx = 20;
  const key = (col, dash, label, wd) => {
    const out = `<line x1="${lx}" x2="${lx + 30}" y1="${y - 5}" y2="${y - 5}" stroke="${col}" stroke-width="2.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>` + text(lx + 36, y, label);
    lx += wd;
    return out;
  };
  s += text(lx, y, 'Line at:'); lx += 62;
  if (extra) s += key('#333333', '2 5', 'back cast start', 160);
  s += key('#333333', '8 5', 'forward stroke start', 186);
  TIMES.forEach((dt, i) => { s += key(COLS[i], null, `${dt.toFixed(2)} s`, 92); });
  s += text(lx + 4, y, 'after the forward stop');
  const H = y + 18;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"><title>${esc(f.title)}: ${esc(refName)} cast and fault</title><rect width="${W}" height="${H}" fill="#ffffff"/>${s}</svg>\n`;
}

for (const d of drawn) writeFileSync(new URL(`svg/${d.f.id}.svg`, OUT), figure(d));

// ---- the page ----------------------------------------------------------------
const VERDICT = { reproduced: 'Reproduced', 'reproduced-differently': 'Reproduced, for a different reason', 'not-reproduced': 'Not reproduced' };
const items = FAULTS.map((f) => {
  const k = f.key ? keyLine(f) : '';
  return `<section id="${f.id}">
<h2>${esc(f.title)}</h2>
<p class="verdict">${VERDICT[f.verdict]}${f.confidence === 'low' ? ' (low confidence)' : ''}${k ? `: ${esc(k)}` : ''}</p>
<p>${esc(f.motion)} ${esc(f.pattern)}</p>
<img src="svg/${f.id}.svg" alt="${esc(f.title)}: hand path, rod, tip path and line for the reference cast and the fault" width="1280">
</section>`;
});
function keyLine(f) {
  const v = J.faults[f.id].family[f.key.metric];
  if (!v || !v.n) return '';
  return `${f.key.label} ${v.ref} to ${v.fault} ${f.key.unit} (mean of ${v.n} strokes; change ${v.diffMin} to ${v.diffMax})`;
}
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Casting faults in the sim</title>
<style>
  body { margin: 0 auto; padding: 16px; max-width: 1280px; background: #ffffff; color: #111111; font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; }
  h1 { font-size: 26px; margin: 8px 0 4px; }
  h2 { font-size: 21px; margin: 36px 0 2px; }
  p { margin: 4px 0 10px; max-width: 78ch; }
  .verdict { font-weight: 700; }
  img { display: block; width: 100%; height: auto; border: 1px solid #444444; }
  nav a { color: #0b3d91; margin-right: 12px; white-space: nowrap; }
</style>
</head>
<body>
<h1>Casting faults in the sim</h1>
<p><a href="videos.html" style="display:inline-block;padding:12px 0;color:#0b3d91">The same faults on video</a></p>
<nav>${FAULTS.map((f) => `<a href="#${f.id}">${esc(f.title)}</a>`).join(' ')}</nav>
${items.join('\n')}
</body>
</html>
`;
writeFileSync(new URL('index.html', OUT), page);

// A brief table on stdout.
const row = (id, d) => {
  const g = (k) => { const v = d.family[k]; return v && v.n ? `${v.ref}>${v.fault} [${v.diffMin},${v.diffMax}] ${v.up}/${v.n}` : 'n/a'; };
  return `${id.padEnd(22)} dip ${g('tip.dipCm')} | dome ${g('tip.domeCm')} | cf ${g('rod.counterflexCm')} | loopH ${g('line.loopHeightCm')} | tail ${g('line.tailCm')} | wave ${g('line.rodLegWaveCm')} | legT ${g('line.rodLegTensionN')} | straight ${g('line.straight')} | flyX ${g('line.flyX')} | pkFly ${g('line.peakFly')} | shot ${g('line.shot')} | reach ${g('back.reach')} | lowBehind ${g('back.lowestBehind')} | gnd ${g('back.groundBehindM')}`;
};
console.log(`clean repeat identical: ${J.cleanRepeatIdentical}`);
for (const [id, d] of Object.entries(J.faults)) console.log(row(id, d));
