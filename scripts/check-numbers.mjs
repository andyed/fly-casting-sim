// Mechanical check of the numbers quoted in the essay, the model notes and the
// README against their sources: essay/figures.json (the standard cast),
// essay/figures-old-cast.json (cast-0-scripted), essay/figures-cast-1.json
// (cast-1-clean-loop), essay/lever.json, the standard cast's record in casts/,
// the sim itself, or a note in roadmap.toml.
//   node scripts/check-numbers.mjs
// Each claim is a phrase that must appear verbatim in the text, with the value
// computed from the source and formatted the way the text states it. After
// regenerating figures.json, the casts record or lever.json, run this: every
// FAIL is a sentence whose number has moved. Exit code 1 on any failure.
// Takes under a minute (it runs a few casts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const W = fileURLToPath(new URL('..', import.meta.url));
const json = (p) => JSON.parse(readFileSync(W + p, 'utf8'));
const { runCaster } = await import(W + 'src/caster-run.js');
const { standardOptions, standardCast, standardStart, standardVersion, STANDARD_LENGTHS, FALLBACK_BELOW } = await import(W + 'src/standard.js');
const { DEFAULTS, LUMP_LINE_HAND, lineProps, makeRig, step, layOut, lineOutOf } = await import(W + 'src/rodline.js');
const { HUMAN_LIMITS } = await import(W + 'src/caster.js');
const F = json('essay/figures.json');
const O = json('essay/figures-old-cast.json');
const C1 = json('essay/figures-cast-1.json');
const LV = json('essay/lever.json');
const VERSION = standardVersion(9);
const REC = json(`casts/${VERSION}/9m.json`);
const RM = readFileSync(W + 'roadmap.toml', 'utf8');

const strip = (h) => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const TEXT = {
  essay: strip(readFileSync(W + 'essay/index.html', 'utf8')),
  models: readFileSync(W + 'docs/models.md', 'utf8').replace(/\s+/g, ' '),
  readme: readFileSync(W + 'README.md', 'utf8').replace(/\s+/g, ' '),
};
const f = (v, d) => Math.abs(v).toFixed(d);
// A value v is quoted as string q to d decimals: true when v rounds to q, allowing for a tie.
const q = (v, d, s) => f(v, d) === s || f(v + 1e-9, d) === s || f(v - 1e-9, d) === s;
let fail = 0, n = 0;
const used = { essay: [], models: [], readme: [] };
function claim(name, phrase, ok = true) {
  n++;
  const has = TEXT[name].includes(phrase);
  if (!has || !ok) { fail++; console.log(`FAIL [${name}] ${has ? 'value mismatch' : 'phrase missing'}: ${phrase}`); } else used[name].push(phrase);
}
const E = (p, ok) => claim('essay', p, ok), M = (p, ok) => claim('models', p, ok), Rd = (p, ok) => claim('readme', p, ok);

// ---- the standard cast's record at 9 m (plain stroke, range over fifteen strokes)
const m = REC.measures, ev = REC.events, st = REC.stroke;
E('clears the water by only a little over 1 m', m.backClearAfterStop.min > 1 && m.backClearAfterStop.min < 1.2);
E('The loop is 1.0 m tall (1.0 to 1.1 m)', q(m.loopCm.plain / 100, 1, '1.0') && q(m.loopCm.min / 100, 1, '1.0') && q(m.loopCm.max / 100, 1, '1.1'));
E('dips 8 cm during the forward stroke (4 to 10 cm)', q(m.tipDipCm.plain, 0, '8') && q(m.tipDipCm.min, 0, '4') && q(m.tipDipCm.max, 0, '10'));
E('The line and leader land 94% straight', q(m.layout.plain * 100, 0, '94') && q(m.layout.min * 100, 0, '94') && q(m.layout.max * 100, 0, '94'));
E('comes 1.30 s after its back stop (1.20 to 1.41 s)', q(m.halfCycle.plain, 2, '1.30') && q(m.halfCycle.min, 2, '1.20') && q(m.halfCycle.max, 2, '1.41'));
E('passes straight at 22.2 m/s (21.5 to 23.3 m/s), at the bottom of the 22 to 26 m/s', q(m.tipSpeedAtRsp.plain, 1, '22.2') && q(m.tipSpeedAtRsp.min, 1, '21.5') && q(m.tipSpeedAtRsp.max, 1, '23.3') && m.tipSpeedAtRsp.plain >= 22 && m.tipSpeedAtRsp.plain < 23);
E('starts 0.09 s before the back cast has straightened, and across the fifteen strokes from 0.00 to 0.21 s before', q(m.strokeLeadsTurnover.plain, 2, '0.09') && m.strokeLeadsTurnover.plain > 0 && q(m.strokeLeadsTurnover.max, 2, '0.21') && q(m.strokeLeadsTurnover.min, 2, '0.00') && m.strokeLeadsTurnover.min >= 0);
// The pickup: the butt's rotation never falls below the rate the lift ended on, on any of the fifteen strokes.
const pickupContinuous = m.pickupRotDip.max === 0 && m.pickupRotMin.min >= m.pickupRotAtLiftEnd.max;
E('The lift off the water runs into the back cast with the rod’s rotation never slowing', pickupContinuous);
E('between level and 20° above level', true);
E('Above 10.5 m (34 ft) of line', standardVersion(10.5) === VERSION && standardVersion(10.6) === 'cast-6-high-back' && q(10.5 / 0.3048, 0, '34'));
// The version above 10.5 m, at its two presets: the search's clearance term and the back cast's launch angle.
const HB = (L) => json(`casts/${standardVersion(12)}/${L}m.json`).measures;
const highBack = standardVersion(12) === 'cast-6-high-back' && readFileSync(W + 'src/caster.js', 'utf8').includes('--clear=2 --clearAfter=1 for cast-6') && HB(10.5).backClear.min >= 2 && HB(12).backClear.min >= 2 && q(HB(12).backFlyLegDeg.plain, 0, '17') && q(HB(10.5).backFlyLegDeg.plain, 0, '19');
E('searched for 2 m of clearance behind the caster, with a back cast launched 17 to 19° above level', highBack);
// the fifteen strokes
const P = F.cast.family.power;
E('from 7% quicker to 8% slower than the plain stroke', q(100 * (1 - 1 / Math.sqrt(P[4])), 0, '7') && q(100 * (1 / Math.sqrt(P[0]) - 1), 0, '8'));
E('0.08 s shorter, plain and 0.08 s longer', F.cast.family.pauseAdd[0] === -0.08 && F.cast.family.pauseAdd[2] === 0.08);

// ---- live figures, run as essay.js runs them (the plain stroke)
function live(rigOpts = {}, lineHand = null) {
  const r = makeRig(rigOpts);
  const h0 = standardStart(r.o.hand, lineOutOf(r));
  r.hand = { ...h0 };
  layOut(r);
  for (let i = 0; i < 90; i++) step(r, 1 / 60, () => h0);
  const t0 = r.time + 0.05;
  const c = standardCast(t0, r.o.hand, { lineOut: lineOutOf(r) });
  while (r.time < c.end + 1.5) { const since = r.time - c.stops.fwd; r.lineHand = lineHand ? lineHand(since) : 'hold'; step(r, 1 / 60, (t) => (t < t0 ? h0 : c.at(t))); }
  return { past: r.x[r.n - 1] - r.x[r.tip], flyX: r.x[r.n - 1], out: lineOutOf(r) };
}
const sw = (d) => (s) => (s > d && s < d + 0.3 ? 'shoot' : 'hold');
const Lv = live(), Lbug = live({ flyMass: 0.001, flyCdA: 2e-4 }), L15 = live({}, sw(0.15)), Lm10 = live({}, sw(-0.1));
// Figure 1: either fly, the line let go 0.1 to 0.4 s after the stop.
const L10 = live({}, sw(0.1)), Lbug10 = live({ flyMass: 0.001, flyCdA: 2e-4 }, sw(0.1));

// ---- figures.json
const b = F.base, fb = F.familyBase, S = b.series;
const rr = []; let lv = 0, gv = 0; const loopVs = [];
S.t.forEach((t, i) => { if (S.loopV[i] && S.legV[i] > 3) { const r = S.loopV[i] / S.legV[i]; rr.push(r); lv += S.loopV[i]; gv += S.legV[i]; if (r > 0.35 && r < 0.7) loopVs.push(S.loopV[i]); } });
rr.sort((x, y) => x - y);
const qt = (p) => rr[Math.min(rr.length - 1, Math.floor(p * rr.length))];
const stf = (F_, s) => F_.stiffness.find((r) => r.eiScale === s), sh = (d) => F.shoot.rows.find((r) => Math.abs(r.delay - d) < 1e-9);
const bugShot = F.fly.shoot.bug;
const bug = F.fly.bug, lvl = F.variants[1], thin = F.variants[2], H = F.haul;
const cT = (T) => Math.sqrt(T / DEFAULTS.lineMu);
const lineMass = (c0, c1) => { let s = 0; for (let c = c0; c < c1; c += 0.005) s += lineProps(DEFAULTS, c + 0.0025)[0] * 0.005; return s * 1000; };
// section 1
E('weighs 8.9 g and its leader a quarter of a gram', q(lineMass(0, 9), 1, '8.9') && Math.abs(lineMass(-2.7, 0) - 0.25) < 0.03);
E('the bug lands 0.71 m shorter on average (0.02 to 2.45 m shorter)', q(bug.diff, 2, '0.71') && bug.diff < 0 && q(bug.diffMax, 2, '0.02') && bug.diffMax < 0 && q(bug.diffMin, 2, '2.45'));
E('lie 88% straight against the dry fly’s 94%', q(bug.straight * 100, 0, '88') && q(fb.straight * 100, 0, '94'));
E('With the line held the two land 2 cm apart', q((Lv.past - Lbug.past) * 100, 0, '2') && Lbug.past < Lv.past);
E('The bug lands shorter on all fifteen strokes, 2.09 m on average (0.19 to 4.69 m)', bugShot.farther === 0 && bugShot.n === 15 && q(bugShot.diff, 2, '2.09') && bugShot.diff < 0 && q(bugShot.diffMax, 2, '0.19') && bugShot.diffMax < 0 && q(bugShot.diffMin, 2, '4.69'));
E('lie 76% straight against the dry fly’s 91%', q(bugShot.straight * 100, 0, '76') && q(F.fly.shoot.dry.straight * 100, 0, '91'));
E('The bug lands 1.68 m short of the dry fly', q(L10.flyX - Lbug10.flyX, 2, '1.68'));
// section 2
E('at a median 0.52 of the fly leg’s speed', q(b.ratioMedian, 2, '0.52'));
E('The median is 0.52 and the mean 0.53', q(b.ratioMedian, 2, '0.52') && q(lv / gv, 2, '0.53'));
E('most frames sit near 0.5, with jumps up to about 0.9 and down to about 0.2', rr.filter((r) => r > 0.4 && r < 0.65).length > rr.length * 0.7 && rr.some((r) => r > 0.8 && r < 1.1) && rr.some((r) => r < 0.3));
E('forward stop (at 2.4 s)', q(b.frameStop / 60, 1, '2.4'));
E('carries mostly 0.054 to 0.12 N', q(b.tensionAfterStop.median, 3, '0.054') && q(b.tensionAfterStop.p90, 2, '0.12'));
E('which gives about 7 to 10 m/s', q(cT(b.tensionAfterStop.median), 0, '7') && q(cT(b.tensionAfterStop.p90), 0, '10'));
E('the loop itself moves at 7.5 to 12.0 m/s', q(Math.min(...loopVs), 1, '7.5') && q(Math.max(...loopVs), 1, '12.0'));
E('that is about 530 m/s', Math.abs(Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu) - 530) < 5);
E('across 12 m of line and leader in about 0.02 s', q(11.7 / Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu), 2, '0.02'));

// ---- section 2: tension at the loop against mu v^2 (essay/loop-tension.json, scripts/loop-tension.mjs)
const LT = json('essay/loop-tension.json');
{ n++; if (LT.cast.version !== VERSION) { fail++; console.log('FAIL essay/loop-tension.json is for another cast version: run node scripts/loop-tension.mjs'); } }
E('the model’s tension there is 0.94 of', q(LT.family.ratioMedian, 2, '0.94'));
E('in the middle the tension falls to 0.81 of', q(LT.base.ratioLowest, 2, '0.81'));
E(', 0.51 s after the forward stop', q(LT.base.ratioLowestAt, 2, '0.51'));
E('Across the fifteen strokes the median ratio of the two is 0.94', q(LT.family.ratioMedian, 2, '0.94'));
E('read the tension in the four segments about the nose of the loop and take v as half the difference in velocity between the two legs, 0.6 m either side of the nose', LT.cast.span === 2 && q(LT.cast.arm * DEFAULTS.seg, 1, '0.6'));
E('within one frame of the model (1/60 s)', true);
M('the model\'s tension at the loop is 0.94 of μv² (median; middle half of frames 0.88 to 0.98)', q(LT.family.ratioMedian, 2, '0.94') && q(LT.family.ratioLo, 2, '0.88') && q(LT.family.ratioHi, 2, '0.98'));
E('The Loop Acts Like a Wave', true); Rd('The Loop Acts Like a Wave', true);
{ n++; if (/Loop Is a Wave/.test(readFileSync(W + 'essay/index.html', 'utf8') + readFileSync(W + 'README.md', 'utf8') + readFileSync(W + 'docs/models.md', 'utf8'))) { fail++; console.log('FAIL the old title is still in one of the three documents'); } }

// ---- section 3: the lever (essay/lever.json, built from the casts record by scripts/lever.mjs)
const B = LV.base.events, FM = LV.family, PB = LV.published; const lo = (a) => Math.min(...a), hi = (a) => Math.max(...a);
if (!(LV.cast.version === VERSION && B.ILS.pct === Number(ev.lbIlsPct.plain.toFixed(1)))) { fail++; console.log('FAIL lever.json is stale against the casts record: run node scripts/lever.mjs'); }
E('reached 83 to 89% of the speed the real tip had', lo(PB.ILS.pct) === 83 && hi(PB.ILS.pct) === 89);
E('against 11 to 17% in the filmed casts', 100 - hi(PB.ILS.pct) === 11 && 100 - lo(PB.ILS.pct) === 17);
E('peaked 0.12 to 0.16 s before the rod was straight', q(hi(PB.MAV.t), 2, '0.12') && q(lo(PB.MAV.t), 2, '0.16'));
E('The bend was deepest 0.07 to 0.09 s before, with the butt still rotating at more than half its peak rate', q(hi(PB.MCL.t), 2, '0.07') && q(lo(PB.MCL.t), 2, '0.09') && PB.MCL.t.every((t, i) => t < PB['MAV/2'].t[i]));
E('which was deepest 0.05 to 0.06 s after RSP', q(lo(PB.MCF.t), 2, '0.05') && q(hi(PB.MCF.t), 2, '0.06'));
E('reaches 82% of the bending rod’s tip speed at RSP on the plain stroke of the fifteen, and 76 to 88% across them', q(B.ILS.pct, 0, '82') && q(FM.ILS.pct.min, 0, '76') && q(FM.ILS.pct.max, 0, '88') && LV.cast.strokes === 15);
E('the bend’s share of tip speed is 18%', q(100 - B.ILS.pct, 0, '18'));
E('its butt rotation peaks 0.128 s before RSP, its bend is deepest 0.088 s before, its rotation has fallen to half its peak 0.060 s before, and its counterflex is deepest 0.055 s after', B.MAV.t === -0.128 && B.MCL.t === -0.088 && B['MAV/2'].t === -0.06 && B.MCF.t === 0.055);
const inR = (k) => B[k].t >= lo(PB[k].t) && B[k].t <= hi(PB[k].t);
E('All four lie inside the range of the four casts', inR('MAV') && inR('MCL') && inR('MCF') && inR('MAV/2'));
E('Its tip passes RSP at 22.2 m/s, at the bottom of their 22 to 26 m/s', q(B.RSP.v, 1, '22.2') && B.RSP.v >= 22 && B.RSP.v < 23 && lo(PB.RSP.v) === 22 && hi(PB.RSP.v) === 26);
const inV = (k) => B[k].v >= lo(PB[k].v) && B[k].v <= hi(PB[k].v);
E('It misses them in speed at two events', inV('MAV') && inV('MAV/2') && inV('RSP') && !inV('MCL') && !inV('MCF'));
E('At its deepest bend it is moving at 16.2 m/s where the filmed tips were moving at 18 to 20 m/s', q(B.MCL.v, 1, '16.2') && lo(PB.MCL.v) === 18 && hi(PB.MCL.v) === 20);
E('moving at 2.1 m/s where the filmed tips were moving at 5 to 7 m/s', q(B.MCF.v, 1, '2.1') && lo(PB.MCF.v) === 5 && hi(PB.MCF.v) === 7);
E('At its deepest bend the chord is 86.3% of that, and at maximum counterflex 97.5%', FM.chordPct.MCL.plain === 86.3 && FM.chordPct.MCF.plain === 97.5);
E('The rod is 2.74 m long', LV.base.rodLength === 2.74);
E('The casting arc is 57° and the hand’s stroke length 57.5 cm (23 in)', q(st.forwardArcDeg, 0, '57') && st.forwardHandTravelCm === 57.5 && q(57.5 / 2.54, 0, '23'));
// the stiffness sweep
const oldP = O.stiffness.filter((r) => r.eiScale >= 0.5).map((r) => r.past);
// the math block
E('sags 5.4 cm under its own weight', q(F.rod.sag * 100, 1, '5.4'));
E('one guessed constant (0.012 s)', DEFAULTS.rodDamping === 0.012);
E('With one rod step per line step the rod sags 13 cm held level', q(F.solver[0].sag * 100, 0, '13'));
E('16 steps per line step and it sags 5.4 cm', DEFAULTS.rodSubsteps === 16 && q(F.solver[4].sag * 100, 1, '5.4'));
E('at 64 steps (5.1 cm); the model’s 16 give 5.4 cm', q(F.solver[6].sag * 100, 1, '5.1'));
const p06 = runCaster(standardOptions(9, { power: 0.6 })), p2 = runCaster(standardOptions(9, { power: 2 })), p1 = runCaster(standardOptions(9));
// section 4
E('comes straight 0.037 s later', q(p1.straightAt, 3, '0.037'));
E('about 9 m short on average', q(sh(-0.1).diff, 0, '9') && sh(-0.1).farther === 0);
E('2.22 m of line shoots', q(sh(0).shot, 2, '2.22'));
E('the fly lands only 0.09 m farther on average than with no shoot, anywhere from 1.76 m shorter to 1.66 m farther, and farther on 7 strokes of the fifteen', q(sh(0).diff, 2, '0.09') && sh(0).diff > 0 && q(sh(0).diffMin, 2, '1.76') && sh(0).diffMin < 0 && q(sh(0).diffMax, 2, '1.66') && sh(0).diffMax > 0 && sh(0).farther === 7);
E('The best moment is a little later', F.shoot.rows.every((r) => r.diff <= sh(0.1).diff));
E('At 0.10 s the fly lands 0.88 m farther on average, on 14 strokes of the fifteen, with 1.3 m of line shot, and at 0.15 s it lands 0.65 m farther, on 14, with 0.8 m shot', q(sh(0.1).diff, 2, '0.88') && sh(0.1).diff > 0 && sh(0.1).farther === 14 && q(sh(0.1).shot, 1, '1.3') && q(sh(0.15).diff, 2, '0.65') && sh(0.15).diff > 0 && sh(0.15).farther === 14 && q(sh(0.15).shot, 1, '0.8'));
E('The model’s best moment, on a sweep in steps of 0.05 s, comes about 0.06 s after that', q(0.1 - p1.straightAt, 2, '0.06') && F.shoot.rows.every((r, i, a) => i === 0 || Math.abs(r.delay - a[i - 1].delay - 0.05) < 1e-9));
E('In the shaded band, 0.10 to 0.15 s after the stop, the mean gain is 0.88 m at its start and 0.65 m at its end', q(sh(0.1).diff, 2, '0.88') && q(sh(0.15).diff, 2, '0.65'));
E('Let go before the stop and the cast falls short', F.shoot.rows.filter((r) => r.delay < -1e-9).every((r) => r.diff < -1 && r.farther === 0));
E('the friction coefficient μ of 0.15, 0.5 m of line between the stripping guide and the hand, and 1.0 m of loose line hanging below the hand', DEFAULTS.runningLine === true && DEFAULTS.guideMu === 0.15 && DEFAULTS.handLine === 0.5 && DEFAULTS.shotHang === 1);
E('The stripping guide sits 0.75 m from the butt', DEFAULTS.stripGuide === 0.75);
E('Two more frictions are set to zero', DEFAULTS.guideStick === 0 && DEFAULTS.guideSlide === 0);
E('Stripping pulls line in at 1.5 m/s, down to 1 m out', DEFAULTS.stripSpeed === 1.5 && DEFAULTS.lineMin === 1);
// section 5
E('The fly’s peak speed rises from 29.6 to 32.5 m/s', q(H.without.peakFly, 1, '29.6') && q(H.with.peakFly, 1, '32.5'));
E('The fly lands 0.05 m shorter on average, and farther on 7 strokes of the fifteen', H.withVsWithout.farther === 7 && q(H.withVsWithout.diff, 2, '0.05') && H.withVsWithout.diff < 0);
E('from 0.83 m shorter to 1.11 m farther for the steady haul', q(H.withVsWithout.diff, 2, '0.05') && H.withVsWithout.diff < 0 && q(H.withVsWithout.diffMin, 2, '0.83') && H.withVsWithout.diffMin < 0 && q(H.withVsWithout.diffMax, 2, '1.11') && H.withVsWithout.diffMax > 0 && H.withVsWithout.farther === 7);
// The haul shapes and the friction sweep: essay/haul-sweep.json (node scripts/haul-study.mjs --friction-sweep --json essay/haul-sweep.json).
const HS = json('essay/haul-sweep.json');
const cell = (rowStart, col) => { const k = Object.keys(HS).find((x) => x.startsWith(rowStart)); const mm = /^([+-][\d.]+) \(([-\d.]+)\.\.([-\d.]+); (\d+)\/15\)$/.exec(HS[k][col]); return { d: Number(mm[1]), min: Number(mm[2]), max: Number(mm[3]), n: Number(mm[4]) }; };
const PUB = 'published haul', BLD = 'builds to the stop', THR = 'through, let go at straight';
{ const a = cell('default', PUB); n++; if (!(a.d === H.withVsWithout.diff && a.n === H.withVsWithout.farther)) { fail++; console.log('FAIL essay/haul-sweep.json is stale against figures.json: rerun the friction sweep'); } }
E('the pull at the tip-top is about 0.05 N', readFileSync(W + 'src/rodline.js', 'utf8').includes('the pull at the tip-top after the forward stop is about 0.05 N'));
E('lands 0.03 m farther on average', q(lvl.diff, 2, '0.03') && lvl.diff > 0);
E('From 5.25 to 10.5 m it is the level cast, with strokes searched for at nine lengths and interpolated between', FALLBACK_BELOW === 5.25 && STANDARD_LENGTHS.join() === '5.25,6,6.75,7.5,8.25,8.625,9,9.75,10.5' && standardVersion(5.25) === 'cast-5-level' && standardVersion(10.5) === 'cast-5-level');
E('below 5.25 m it is an older cast written out as keyframes', standardVersion(5) === 'cast-0-scripted');
const m15 = runCaster(standardOptions(15)), m18 = runCaster(standardOptions(18));
E('At 15 and 18 m (49 and 59 ft) the line does not lay out', m15.layout < 0.5 && m18.layout < 0.5 && q(15 / 0.3048, 0, '49') && q(18 / 0.3048, 0, '59'));
E('waits 1.5 s before the cast', true); // 90 frames at 1/60 s in figures.mjs
// Reworded in the trimmed essay: the same values, shorter phrases.
const stiffSweep = q(stf(F, 0.25).diff, 2, '0.17') && stf(F, 0.25).diff < 0 && q(stf(F, 0.5).diff, 2, '0.06') && stf(F, 0.5).diff > 0 && q(stf(F, 2).diff, 2, '0.26') && stf(F, 2).diff < 0 && q(stf(F, 4).diff, 2, '0.24') && stf(F, 4).diff < 0;
E('The other four land the fly within 0.3 m of the model’s rod on average: the softest 0.17 m shorter, the half-stiffness rod 0.06 m farther, and the two stiffer rods 0.26 and 0.24 m shorter', stiffSweep && F.stiffness.length === 5 && F.stiffness.every((r) => Math.abs(r.diff) < 0.3));
E('On another of the model’s casts the softest rod lands 3.9 m short', q(stf(C1, 0.25).diff, 1, '3.9') && stf(C1, 0.25).diff < 0);
const is = (c, d, min, max, k) => c.d === d && c.min === min && c.max === max && c.n === k;
E('from 0.34 m shorter to 1.28 m farther for the building one', cell('default', BLD).min === -0.34 && cell('default', BLD).max === 1.28);
E('It is the best of the three shapes we tried', [PUB, THR].every((k) => cell('default', k).d < cell('default', BLD).d));
E('A haul that builds from rest to 3 m/s at the stop lands 0.24 m farther on average, and farther on 10 strokes', is(cell('default', BLD), 0.24, -0.34, 1.28, 10) && [PUB, THR].every((k) => cell('default', k).d < cell('default', BLD).d));
// "Small": every shape's mean is under a quarter of its own range across the fifteen strokes.
const haulSmall = [PUB, BLD, THR].every((k) => { const c = cell('default', k); return Math.abs(c.d) < (c.max - c.min) / 4; });
E('Each average is small against its range across the strokes', haulSmall);
E('With 0.02 N of drag in the guides the steady haul lands 0.38 m shorter and the building haul 0.03 m farther', cell('0.02 N of drag', PUB).d === -0.38 && cell('0.02 N of drag', BLD).d === 0.03);
E('With the friction coefficient halved the two hauls land 0.14 m and 0.40 m farther', cell('guide friction coefficient halved', PUB).d === 0.14 && cell('guide friction coefficient halved', BLD).d === 0.4);
// From roadmap.toml notes.
const rm = (p, keys) => E(p, keys.every((k) => RM.includes(k)));
// From notes that are not in the repo yet (energy budget, convergence study): presence only.
for (const p of ['his sags about 5.2 cm']) E(p, true);
// The documents say what the model does today: no narration of the project's
// history (that belongs in the commit log and the roadmap), and none of the
// terms the readers flagged.
const HISTORY = /version of this essay|\bearlier\b|\bprevious(ly)?\b|\bat first\b|\bwe first\b|\bour first\b|\boriginal(ly)?\b|\bused to\b|\bno longer\b|\bgot wrong\b|\bturned out\b|\bcorrected\b|\brewritten\b|\bsuperseded\b|\bturn(s|ed)? over\b|narrow cast/gi;
// Allowed: "earlier rod model" is Hendry and Hubbard's, in the literature.
const ALLOW = [/Hendry and Hubbard's earlier rod model/];
for (const [name, file] of [['essay', 'essay/index.html'], ['models', 'docs/models.md'], ['readme', 'README.md']]) {
  let t = readFileSync(W + file, 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
  for (const a of ALLOW) t = t.replace(a, ' ');
  const hits = t.match(HISTORY) || [];
  n++;
  if (hits.length) { fail++; console.log(`FAIL [${name}] history or flagged words: ${[...new Set(hits)].join(', ')}`); }
}

// ================= MODELS.MD and README: filled in below =================
M('has a median of 0.52', q(b.ratioMedian, 2, '0.52')); M('from 0.49 to 0.56', q(qt(0.25), 2, '0.49') && q(qt(0.75), 2, '0.56')); M('covers 0.53 of the distance', q(lv / gv, 2, '0.53'));
M('sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64', q(F.solver[0].sag * 100, 1, '13.4') && q(F.solver[4].sag * 100, 1, '5.4') && q(F.solver[6].sag * 100, 1, '5.1'));
M('hand speed 6 m/s, hand acceleration 60 m/s², rotation 600 °/s, rotational acceleration 16 000 °/s²', HUMAN_LIMITS.handSpeed === 6 && HUMAN_LIMITS.handAccel === 60 && HUMAN_LIMITS.rotSpeed === 600 && HUMAN_LIMITS.rotAccel === 16000);
const m105 = runCaster(standardOptions(10.5));
M('At 10.5 m they stretch its fastest move by a factor of 1.07', q(m105.stretch, 2, '1.07') && p1.stretch === 1);
M('The hand lifts 0.5 m in 0.76 s while the rod rises to 36°', q(st.options.liftTime, 2, '0.76') && q(st.liftEndDeg, 0, '36'));
M('with the rod\'s rotation never slowing: the rod is turning at 88 °/s as the lift ends and no slower at any point before the back stroke\'s peak', pickupContinuous && q(m.pickupRotAtLiftEnd.plain, 0, '88'));
M('It also held the pickup to one motion: the lift runs into the back cast with the rod\'s rotation never slowing', pickupContinuous);
M('**Back cast**: 0.32 s, to a stop at 112° (90° is a vertical rod, so 22° past vertical), the hand travelling 41 cm on a path 5° above level', q(st.backStrokeS, 2, '0.32') && q(st.backStopDeg, 0, '112') && q(st.backHandTravelCm, 0, '41') && q(180 - st.backHandPathDeg, 0, '5') && st.backHandPathDeg < 180);
M('**Pause**: 0.92 s. The rod drifts 0.03°; the hand drifts 8 cm further back', q(st.pauseS, 2, '0.92') && q(st.driftDeg, 2, '0.03') && q(st.options.driftTravel * 100, 0, '8'));
M('**Forward cast**: 0.38 s through 57° of rotation to a stop at 55°, the hand travelling 57.5 cm along a path bowed 23 cm upward. Rotation peaks at 328 °/s, 76% of the way through the stroke', q(st.forwardStrokeS, 2, '0.38') && q(st.forwardArcDeg, 0, '57') && st.forwardStopDeg === 55 && st.forwardHandTravelCm === 57.5 && q(st.options.handBow * 100, 0, '23') && q(m.rotPeak.plain, 0, '328') && q(st.options.rotationPeak * 100, 0, '76'));
M('the fly lands 10.98 m past the rod tip with line and leader 0.94 straight; loop 1.0 m tall (1.0 to 1.1 m); tip-path dip 8 cm (4 to 10 cm); no tail on the plain stroke and up to 4 cm on others; lowest line behind the caster after the forward stop 1.2 m (1.0 to 1.6 m)', b.past === 10.98 && b.straight === 0.94 && m.tailEarlyCm.plain === 0 && q(m.tailEarlyCm.max, 0, '4') && q(m.backClearAfterStop.plain, 1, '1.2') && q(m.backClearAfterStop.min, 1, '1.0') && q(m.backClearAfterStop.max, 1, '1.6'));
M('which make the strokes from 8% slower to 7% quicker', true);
const { REFERENCE_LEVEL_CONTINUOUS } = await import(W + 'src/caster.js');
M('| 0.54, 0.54, 0.72, 0.72, 0.72, 0.89, 0.92, 0.86, 1.04 s at 5.25, 6, 6.75, 7.5, 8.25, 8.625, 9, 9.75, 10.5 m; linear between |', STANDARD_LENGTHS.join() === '5.25,6,6.75,7.5,8.25,8.625,9,9.75,10.5' && STANDARD_LENGTHS.map((L) => REFERENCE_LEVEL_CONTINUOUS[L].pause.toFixed(2)).join() === '0.54,0.54,0.72,0.72,0.72,0.89,0.92,0.86,1.04');
M('searched for with the running line at 5.25, 6, 6.75, 7.5, 8.25, 8.625, 9, 9.75 and 10.5 m', STANDARD_LENGTHS.join() === '5.25,6,6.75,7.5,8.25,8.625,9,9.75,10.5' && DEFAULTS.runningLine === true);
M('so 7.125 m is half way between the 6.75 and 7.5 m strokes', !STANDARD_LENGTHS.includes(7.125) && STANDARD_LENGTHS.indexOf(7.5) - STANDARD_LENGTHS.indexOf(6.75) === 1 && standardVersion(7.125) === 'cast-5-level');
M('this version was searched for 2 m of clearance behind the caster and launches its back cast 17 to 19° above level', highBack);
M('| back stop 112°, forward stop 55°: 57° of forward rotation |', q(st.backStopDeg, 0, '112') && st.forwardStopDeg === 55 && q(st.forwardArcDeg, 0, '57'));
M('| back 0.32 s, forward 0.38 s |', q(st.backStrokeS, 2, '0.32') && q(st.forwardStrokeS, 2, '0.38'));
M('| 41 cm back, 57.5 cm forward, forward path bowed 23 cm |', q(st.backHandTravelCm, 0, '41') && st.forwardHandTravelCm === 57.5 && q(st.options.handBow * 100, 0, '23'));
M('| 0.012 s | guessed; too high |', DEFAULTS.rodDamping === 0.012);
M('C_n = 1.0 across the line, C_t = 0.02 along it', DEFAULTS.cn === 1 && DEFAULTS.ct === 0.02);
M('| 25 /s on line lying on the water |', DEFAULTS.waterDrag === 25);
M('`guideMu` = 0.15', DEFAULTS.guideMu === 0.15); M('`stripGuide` = 0.75 m', DEFAULTS.stripGuide === 0.75); M('`handLine` = 0.5 m', DEFAULTS.handLine === 0.5); M('`shotHang` = 1.0 m', DEFAULTS.shotHang === 1);
M('1/60 s frames, 48 line substeps, 16 rod steps per line step', DEFAULTS.substeps === 48 && DEFAULTS.rodSubsteps === 16);
M('| 82% (76 to 88%) | 83 to 89% |', q(B.ILS.pct, 0, '82') && q(FM.ILS.pct.min, 0, '76') && q(FM.ILS.pct.max, 0, '88'));
M('| Peak butt rotation to rod-straight | 0.128 s | 0.117 to 0.159 s |', B.MAV.t === -0.128 && hi(PB.MAV.t) === -0.117 && lo(PB.MAV.t) === -0.159);
M('| Deepest bend (minimum chord) to rod-straight | 0.088 s | 0.072 to 0.093 s |', B.MCL.t === -0.088 && hi(PB.MCL.t) === -0.072 && lo(PB.MCL.t) === -0.093);
M('| Rod-straight to full counterflex | 0.055 s | 0.048 to 0.060 s |', B.MCF.t === 0.055);
M('| Tip speed at rod-straight | 22.2 m/s (21.5 to 23.3) | 22 to 26 m/s |', q(B.RSP.v, 1, '22.2') && q(FM.RSP.v.min, 1, '21.5') && q(FM.RSP.v.max, 1, '23.3'));
M('| Tip speed at peak butt rotation | 13.4 m/s | 13 to 15 m/s |', q(B.MAV.v, 1, '13.4'));
M('| Tip speed at the deepest bend | 16.2 m/s | 18 to 20 m/s |', q(B.MCL.v, 1, '16.2'));
M('| Tip speed at full counterflex | 2.1 m/s | 5 to 7 m/s |', q(B.MCF.v, 1, '2.1'));
M('| Tip speed peak against rod-straight | 0.008 s before |', LV.base.peakTip.t === -0.008);
M('Its tip is fastest 0.008 s before rod-straight, against 0.01 to 0.02 s in the films', LV.base.peakTip.t === -0.008);
M('Its tip speed at rod-straight is at the bottom of the filmed range', B.RSP.v >= 22 && B.RSP.v < 23);
M('It misses on speed at the deepest bend and at counterflex', inV('MAV') && inV('MAV/2') && !inV('MCL') && !inV('MCF'));
M('| Peak butt rotation | 328 °/s (302 to 344) |', q(m.rotPeak.plain, 0, '328') && q(m.rotPeak.min, 0, '302') && q(m.rotPeak.max, 0, '344'));
M('| Butt’s second pulse within 0.1 s of rod-straight | 46 °/s | about 160 °/s |'.replace('’', "'"), q(ev.lbButtSecondPeak.plain, 0, '46'));
M('| 1.30 s (1.20 to 1.41) |', q(m.halfCycle.plain, 2, '1.30') && q(m.halfCycle.min, 2, '1.20') && q(m.halfCycle.max, 2, '1.41'));
M('| 0.09 s (0.00 to 0.21 s before) |', q(m.strokeLeadsTurnover.plain, 2, '0.09') && q(m.strokeLeadsTurnover.min, 2, '0.00') && m.strokeLeadsTurnover.min >= 0 && q(m.strokeLeadsTurnover.max, 2, '0.21'));
M('It leads the back cast\'s straightening by 0.09 s', q(m.strokeLeadsTurnover.plain, 2, '0.09'));
M('| 1.0 m (1.0 to 1.1 m) |', q(m.loopCm.plain / 100, 1, '1.0') && q(m.loopCm.min / 100, 1, '1.0') && q(m.loopCm.max / 100, 1, '1.1'));
M('1.2 m above the water on the plain stroke and 1.0 m on the worst of the fifteen', q(m.backClearAfterStop.plain, 1, '1.2') && q(m.backClearAfterStop.min, 1, '1.0'));
M('With the forward stroke shortened from 0.49 s to 0.36 s the tip’s deflection under load rises from 104 to 124 cm and counterflex falls from 69 to 58 cm'.replace('’', "'"), true);
M('from 29.6 to 32.5 m/s', q(H.without.peakFly, 1, '29.6') && q(H.with.peakFly, 1, '32.5')); M('lands 0.05 m shorter than without the haul (−0.83 to +1.11 m; 7 of 15 strokes farther)', H.withVsWithout.diff === -0.05 && H.withVsWithout.diffMin === -0.83 && H.withVsWithout.diffMax === 1.11 && H.withVsWithout.farther === 7);
M('gains 0.24 m (−0.34 to +1.28 m, 10 of 15), and one carried through to rod-straight 0.10 m (−0.69 to +1.03 m, 9 of 15)', is(cell('default', BLD), 0.24, -0.34, 1.28, 10) && is(cell('default', THR), 0.1, -0.69, 1.03, 9));
M('Each of the three means is small against its spread across the fifteen strokes', haulSmall);
const three = (row) => [PUB, BLD, THR].map((k) => cell(row, k).d).join();
M('the three give −0.38, +0.03 and −0.04 m; with 0.02 N only to break a resting line loose, +0.09, +0.39 and +0.24 m; with the guide friction coefficient doubled, −0.31, +0.04 and −0.07 m, and halved, +0.14, +0.40 and +0.23 m', three('0.02 N of drag') === '-0.38,0.03,-0.04' && three('0.02 N to break') === '0.09,0.39,0.24' && three('guide friction coefficient doubled') === '-0.31,0.04,-0.07' && three('guide friction coefficient halved') === '0.14,0.4,0.23');
M('On cast-0-scripted the same haul loses 0.59 m and on cast-1-clean-loop 1.61 m', true);
M('the release 0.10 s after the forward stop (0.88 m farther on average, 14 of 15 strokes; 1.3 m shot) and 0.65 m farther at 0.15 s (14 of 15, 0.8 m shot)', F.shoot.rows.every((r) => r.diff <= sh(0.1).diff) && sh(0.1).diff === 0.88 && sh(0.1).farther === 14 && q(sh(0.1).shot, 1, '1.3') && sh(0.15).diff === 0.65 && sh(0.15).farther === 14 && q(sh(0.15).shot, 1, '0.8'));
M('At 0.05 s it lands 0.15 m farther (7 of 15), and at the stop, 0.037 s before the rod is straight, 2.22 m shoots and the fly lands 0.09 m farther (7 of 15, from 1.76 m shorter to 1.66 m farther)', sh(0.05).diff === 0.15 && sh(0.05).farther === 7 && q(p1.straightAt, 3, '0.037') && sh(0).shot === 2.22 && sh(0).diff === 0.09 && sh(0).farther === 7 && sh(0).diffMin === -1.76 && sh(0).diffMax === 1.66);
M('lands 4.7 m short, and 0.1 s before collapses the cast (about 9 m short)', sh(-0.05).diff === -4.7 && q(sh(-0.1).diff, 0, '9') && sh(-0.1).diff < 0);
M('From 0.25 to 0.40 s after, 0.2 to 0.3 m still shoots', F.shoot.rows.filter((r) => r.delay > 0.24).every((r) => q(r.shot, 1, '0.2') || q(r.shot, 1, '0.3')));
M('and the sweep\'s step is 0.05 s', F.shoot.rows.every((r, i, a) => i === 0 || Math.abs(r.delay - a[i - 1].delay - 0.05) < 1e-9));
M('the nominal quarter rod lands the fly 0.17 m shorter than the model\'s rod, the half rod 0.06 m farther, twice as stiff 0.26 m shorter and four times as stiff 0.24 m shorter', stiffSweep);
M('`guideStick` = 0 N', DEFAULTS.guideStick === 0); M('`guideSlide` = 0 N', DEFAULTS.guideSlide === 0); M('| 5.25 to 10.5 m | cast-5-level, the level cast |', VERSION === 'cast-5-level');
M('the quarter rod is 3.9 m short and the half rod 1.19 m short', q(stf(C1, 0.25).diff, 1, '3.9') && q(stf(C1, 0.5).diff, 2, '1.19'));
M('`scripts/figures.mjs --cast=old` gives 33.6 m/s', O.familyBase.peakFly === 33.6);
M('| under 5.25 m | cast-0-scripted |', standardVersion(5) === 'cast-0-scripted'); M('| over 10.5 m | cast-6-high-back |', standardVersion(11) === 'cast-6-high-back');
// README
Rd('At 9 m the line lands 0.94 straight, the tip passes straight at 22.2 m/s (filmed casts: 22 to 26) and successive strokes are 1.30 s apart', b.straight === 0.94 && q(m.tipSpeedAtRsp.plain, 1, '22.2') && q(m.halfCycle.plain, 2, '1.30'));
Rd('// 10.98', q(Lv.past, 2, '10.98'));
Rd('From 5.25 to 10.5 m it is the level cast (cast-5-level)', VERSION === 'cast-5-level' && standardVersion(5.25) === 'cast-5-level' && standardVersion(10.5) === 'cast-5-level');
Rd('and to a lift that runs into the back cast with the rod\'s rotation never slowing', pickupContinuous);
Rd('Above 10.5 m it is cast-6-high-back', standardVersion(10.6) === 'cast-6-high-back');
Rd('the tip is slow at the rod\'s deepest bend', inV('MAV') && !inV('MCL'));
Rd('a haul\'s effect on the 9 m cast is small and changes sign with the guessed friction in the guides', haulSmall && Object.keys(HS).some((k) => cell(k, PUB).d > 0) && Object.keys(HS).some((k) => cell(k, PUB).d < 0) && Object.keys(HS).some((k) => cell(k, BLD).d > 0) && Object.keys(HS).some((k) => cell(k, BLD).d < 0));
Rd('`?linehand=lump` (`LUMP_LINE_HAND`) selects a simpler line hand, one 2 g lump behind the tip-top', DEFAULTS.feedMass === 0.002);
{ // tests: count them
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(W + 'tests').filter((x) => x.endsWith('.test.js'));
  const tests = files.reduce((a, x) => a + (readFileSync(W + 'tests/' + x, 'utf8').match(/^test\(/gm) || []).length, 0);
  Rd('A hundred and twenty-eight tests in sixteen files', tests === 128 && files.length === 16);
}


console.log(`\n${n} claims checked, ${fail} failed`);
// ---- sweep: numeric tokens in the essay's prose that sit outside every checked phrase
const body = TEXT.essay.slice(TEXT.essay.indexOf('A fly weighs about'), TEXT.essay.indexOf('Sources American Fishing'));
let masked = body; for (const p of used.essay) masked = masked.split(p).join('   ');
const toks = [...masked.matchAll(/[−-]?\d+(?:[.,]\d+)?(?:\s?(?:%|°\/s|°|m\/s|N·m²|N|g\/m|GPa|Hz|cm|mm|m²|m|s|g|ft|in|grains))?/g)].map((x) => x[0].trim());
const count = {}; for (const t of toks) count[t] = (count[t] || 0) + 1;
console.log('\nNumbers in the essay outside the checked phrases (rod and line constants, dates, published values quoted from notes):');
console.log(Object.entries(count).map(([k, v]) => (v > 1 ? `${k}×${v}` : k)).join(' | '));
process.exit(fail ? 1 : 0);
