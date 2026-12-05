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
E('leaves 13° above level (12.7 to 13.8°)', q(m.backFlyLegDeg.plain, 0, '13') && q(m.backFlyLegDeg.min, 1, '12.7') && q(m.backFlyLegDeg.max, 1, '13.8'));
E('the two casts are 14° off a straight line (12 to 16°)', q(m.oppositeDeg.plain, 0, '14') && q(m.oppositeDeg.min, 0, '12') && q(m.oppositeDeg.max, 0, '16'));
E('is 2.5 m above the water (2.0 to 2.8 m)', q(m.backClear.plain, 1, '2.5') && q(m.backClear.min, 1, '2.0') && q(m.backClear.max, 1, '2.8'));
E('it is 1.3 m above the water (1.1 to 1.6 m)', q(m.backClearAfterStop.plain, 1, '1.3') && q(m.backClearAfterStop.min, 1, '1.1') && q(m.backClearAfterStop.max, 1, '1.6'));
E('clears the water by only a little over 1 m', m.backClearAfterStop.min > 1 && m.backClearAfterStop.min < 1.2);
E('The loop is 0.9 m tall (0.8 to 1.1 m)', q(m.loopCm.plain / 100, 1, '0.9') && q(m.loopCm.min / 100, 1, '0.8') && q(m.loopCm.max / 100, 1, '1.1'));
E('stays above the rod leg on the plain stroke and drops as much as 9 cm below it on others', m.tailEarlyCm.plain === 0 && q(m.tailEarlyCm.max, 0, '9'));
E('dips 9 cm during the forward stroke (4 to 12 cm)', q(m.tipDipCm.plain, 0, '9') && q(m.tipDipCm.min, 0, '4') && q(m.tipDipCm.max, 0, '12'));
E('The line and leader land 94% straight', q(m.layout.plain * 100, 0, '94') && q(m.layout.min * 100, 0, '94') && q(m.layout.max * 100, 0, '94'));
E('comes 1.31 s after its back stop (1.22 to 1.43 s)', q(m.halfCycle.plain, 2, '1.31') && q(m.halfCycle.min, 2, '1.22') && q(m.halfCycle.max, 2, '1.43'));
E('The model carries 11.7 m', REC.lineOut + DEFAULTS.leader === 11.7);
E('passes straight at 21.9 m/s (21.4 to 22.8 m/s), just under the 22 to 26 m/s', q(m.tipSpeedAtRsp.plain, 1, '21.9') && q(m.tipSpeedAtRsp.min, 1, '21.4') && q(m.tipSpeedAtRsp.max, 1, '22.8') && m.tipSpeedAtRsp.plain < 22);
E('peaks at 318 °/s (293 to 333 °/s)', q(m.rotPeak.plain, 0, '318') && q(m.rotPeak.min, 0, '293') && q(m.rotPeak.max, 0, '333'));
E('starts 0.08 s before the back cast has straightened, and across the fifteen strokes anywhere from 0.21 s before to 0.05 s after', q(m.strokeLeadsTurnover.plain, 2, '0.08') && m.strokeLeadsTurnover.plain > 0 && q(m.strokeLeadsTurnover.max, 2, '0.21') && q(m.strokeLeadsTurnover.min, 2, '0.05') && m.strokeLeadsTurnover.min < 0);
E('starts about 0.23 s before', m.strokeLeadsTurnover.published.about === 0.23);
E('and the model’s reaches 46 °/s', q(ev.lbButtSecondPeak.plain, 0, '46') && ev.lbButtSecondPeak.published.about === 160);
E('between level and 20° above level', true);
E('Above 10.5 m (34 ft) of line', standardVersion(10.5) === VERSION && standardVersion(10.6) === 'cast-2-high-back' && q(10.5 / 0.3048, 0, '34'));
E('throws its back cast 24° upward', readFileSync(W + 'src/casts.js', 'utf8').includes('the back cast goes 24° up'));
// the fifteen strokes
const P = F.cast.family.power;
E('from 7% quicker to 8% slower than the plain stroke', q(100 * (1 - 1 / Math.sqrt(P[4])), 0, '7') && q(100 * (1 / Math.sqrt(P[0]) - 1), 0, '8'));
E('0.08 s shorter, plain and 0.08 s longer', F.cast.family.pauseAdd[0] === -0.08 && F.cast.family.pauseAdd[2] === 0.08);
E('five stroke times within 9% of the plain one, each with three pauses 0.08 s apart', P.length === 5 && 1 / Math.sqrt(P[0]) - 1 < 0.09);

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
  return { past: r.x[r.n - 1] - r.x[r.tip], out: lineOutOf(r) };
}
const sw = (d) => (s) => (s > d && s < d + 0.3 ? 'shoot' : 'hold');
const Lv = live(), Lbug = live({ flyMass: 0.001, flyCdA: 2e-4 }), L15 = live({}, sw(0.15)), Lm10 = live({}, sw(-0.1));

// ---- figures.json
const b = F.base, fb = F.familyBase, S = b.series;
const rr = []; let lv = 0, gv = 0; const loopVs = [];
S.t.forEach((t, i) => { if (S.loopV[i] && S.legV[i] > 3) { const r = S.loopV[i] / S.legV[i]; rr.push(r); lv += S.loopV[i]; gv += S.legV[i]; if (r > 0.35 && r < 0.7) loopVs.push(S.loopV[i]); } });
rr.sort((x, y) => x - y);
const qt = (p) => rr[Math.min(rr.length - 1, Math.floor(p * rr.length))];
const stf = (F_, s) => F_.stiffness.find((r) => r.eiScale === s), sh = (d) => F.shoot.rows.find((r) => Math.abs(r.delay - d) < 1e-9);
const bug = F.fly.bug, lvl = F.variants[1], thin = F.variants[2], H = F.haul;
const cT = (T) => Math.sqrt(T / DEFAULTS.lineMu);
const lineMass = (c0, c1) => { let s = 0; for (let c = c0; c < c1; c += 0.005) s += lineProps(DEFAULTS, c + 0.0025)[0] * 0.005; return s * 1000; };
// section 1
E('weighs 8.9 g and its leader a quarter of a gram', q(lineMass(0, 9), 1, '8.9') && Math.abs(lineMass(-2.7, 0) - 0.25) < 0.03);
E('the bug lands 0.98 m shorter on average', q(bug.diff, 2, '0.98') && bug.diff < 0);
E('between 3.1 m and 0.04 m shorter depending on the stroke', q(bug.diffMin, 1, '3.1') && q(bug.diffMax, 2, '0.04') && bug.diffMax < 0);
E('lie 86% straight against the dry fly’s 94%', q(bug.straight * 100, 0, '86') && q(fb.straight * 100, 0, '94'));
E('on which the bug lands 0.1 m short of the dry fly', q(Lbug.past - Lv.past, 1, '0.1') && Lbug.past < Lv.past);
// section 2
E('at a median 0.51 of the fly leg’s speed', q(b.ratioMedian, 2, '0.51'));
E('run from 0.48 to 0.57', q(qt(0.25), 2, '0.48') && q(qt(0.75), 2, '0.57'));
E('it covers 0.54 of the distance the fly leg does', q(lv / gv, 2, '0.54'));
E('The median is 0.51 and the mean 0.54', q(lv / gv, 2, '0.54'));
E('most frames sit near 0.5, with jumps up to about 0.9 and down to about 0.2', rr.filter((r) => r > 0.4 && r < 0.65).length > rr.length * 0.7 && rr.some((r) => r > 0.8 && r < 1.1) && rr.some((r) => r < 0.3));
E('forward stop (at 2.3 s)', q(b.frameStop / 60, 1, '2.3'));
E('carries mostly 0.045 to 0.11 N', q(b.tensionAfterStop.median, 3, '0.045') && q(b.tensionAfterStop.p90, 2, '0.11'));
E('which gives about 7 to 10 m/s', q(cT(b.tensionAfterStop.median), 0, '7') && q(cT(b.tensionAfterStop.p90), 0, '10'));
E('the loop itself moves at 7 to 11.5 m/s', q(Math.min(...loopVs), 0, '7') && q(Math.max(...loopVs), 1, '11.5'));
E('that is about 530 m/s', Math.abs(Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu) - 530) < 5);
E('across 12 m of line and leader in about 0.02 s', q(11.7 / Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu), 2, '0.02'));

// ---- section 2: tension at the loop against mu v^2 (essay/loop-tension.json, scripts/loop-tension.mjs)
const LT = json('essay/loop-tension.json');
{ n++; if (LT.cast.version !== VERSION) { fail++; console.log('FAIL essay/loop-tension.json is for another cast version: run node scripts/loop-tension.mjs'); } }
E('the model’s tension there is 0.95 of', q(LT.family.ratioMedian, 2, '0.95'));
E('(the median of all frames; the middle half run from 0.86 to 1.00, and the fifteen strokes’ own medians from 0.92 to 0.97)', q(LT.family.ratioMedian, 2, '0.95') && q(LT.family.ratioLo, 2, '0.86') && q(LT.family.ratioHi, 2, '1.00') && q(LT.family.strokeMedianMin, 2, '0.92') && q(LT.family.strokeMedianMax, 2, '0.97') && LT.cast.strokes === 15);
E('in the middle the tension falls to 0.77 of', q(LT.base.ratioLowest, 2, '0.77'));
E(', 0.56 s after the forward stop', q(LT.base.ratioLowestAt, 2, '0.56'));
E('Across the fifteen strokes the median ratio of the two is 0.95', q(LT.family.ratioMedian, 2, '0.95'));
E('reads the tension in the four segments about the nose of the loop and takes v as half the difference in velocity between the two legs, 0.6 m either side of the nose', LT.cast.span === 2 && q(LT.cast.arm * DEFAULTS.seg, 1, '0.6'));
E('within one frame of the model (1/60 s)', true);
M('the model\'s tension at the loop is 0.95 of μv² (median; middle half of frames 0.86 to 1.00)', q(LT.family.ratioMedian, 2, '0.95') && q(LT.family.ratioLo, 2, '0.86') && q(LT.family.ratioHi, 2, '1.00'));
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
E('reaches 81% of the bending rod’s tip speed at RSP on the plain stroke of the fifteen, and 75 to 85% across them', q(B.ILS.pct, 0, '81') && q(FM.ILS.pct.min, 0, '75') && q(FM.ILS.pct.max, 0, '85') && LV.cast.strokes === 15);
E('the bend’s share of tip speed is 19%', q(100 - B.ILS.pct, 0, '19'));
E('its butt rotation peaks 0.128 s before RSP, its bend is deepest 0.088 s before, its rotation has fallen to half its peak 0.060 s before, and its counterflex is deepest 0.055 s after', B.MAV.t === -0.128 && B.MCL.t === -0.088 && B['MAV/2'].t === -0.06 && B.MCF.t === 0.055);
const inR = (k) => B[k].t >= lo(PB[k].t) && B[k].t <= hi(PB[k].t);
E('All four lie inside the range of the four casts', inR('MAV') && inR('MCL') && inR('MCF') && inR('MAV/2'));
E('Its tip passes RSP at 21.9 m/s, just under their 22 to 26 m/s', q(B.RSP.v, 1, '21.9') && B.RSP.v < 22 && lo(PB.RSP.v) === 22 && hi(PB.RSP.v) === 26);
E('12.9 m/s at the rotation peak against 13 to 15 m/s, and 16.1 m/s at the deepest bend against 18 to 20 m/s', q(B.MAV.v, 1, '12.9') && lo(PB.MAV.v) === 13 && hi(PB.MAV.v) === 15 && q(B.MCL.v, 1, '16.1') && lo(PB.MCL.v) === 18 && hi(PB.MCL.v) === 20);
E('moving at 2.1 m/s where the filmed tips were moving at 5 to 7 m/s', q(B.MCF.v, 1, '2.1') && lo(PB.MCF.v) === 5 && hi(PB.MCF.v) === 7);
E('Its tip speed peaks 0.015 s before RSP, and the films put that peak 0.01 to 0.02 s before', LV.base.peakTip.t === -0.015);
E('At its deepest bend the chord is 86.4% of that, and at maximum counterflex 97.5%', FM.chordPct.MCL.plain === 86.4 && FM.chordPct.MCF.plain === 97.5);
E('the chord is 86.4% of the straight rod’s length', FM.chordPct.MCL.plain === 86.4);
E('and the model’s is 97.5%', FM.chordPct.MCF.plain === 97.5);
E('about 88.7% of its straight length', ev.lbMclChordPct.published.about === 88.7);
E('about 94.5% of its straight length', ev.lbMcfChordPct.published.about === 94.5);
E('The rod is 2.74 m long', LV.base.rodLength === 2.74);
E('peaks at 318 °/s on the plain stroke', q(FM.rate.plain, 0, '318'));
E('The casting arc is 56° and the hand’s stroke length 57.5 cm (23 in)', q(st.forwardArcDeg, 0, '56') && st.forwardHandTravelCm === 57.5 && q(57.5 / 2.54, 0, '23'));
// the stiffness sweep
E('land the fly within 0.06 m of the model’s rod on average', Math.abs(stf(F, 0.25).diff) <= 0.06 && Math.abs(stf(F, 0.5).diff) <= 0.06);
E('A rod nominally twice as stiff lands it 0.11 m shorter, and one nominally four times as stiff lands it 0.44 m shorter', q(stf(F, 2).diff, 2, '0.11') && stf(F, 2).diff < 0 && q(stf(F, 4).diff, 2, '0.44') && stf(F, 4).diff < 0);
E('Each of the two stiffer rods lands short on every one of the fifteen strokes', stf(F, 2).diffMax < 0 && stf(F, 4).diffMax < 0);
const oldP = O.stiffness.filter((r) => r.eiScale >= 0.5).map((r) => r.past);
E('the model’s own rod lands the fly shortest of the four from half to four times the stiffness, and the stiffest lands it 0.70 m farther', stf(O, 1).past === lo(oldP) && q(stf(O, 4).diff, 2, '0.70') && stf(O, 4).diff > 0);
E('the same sweep lands the softest rod 3.9 m short and the half-stiff one 1.19 m short', q(stf(C1, 0.25).diff, 1, '3.9') && q(stf(C1, 0.5).diff, 2, '1.19'));
// the math block
E('sags 5.4 cm under its own weight', q(F.rod.sag * 100, 1, '5.4'));
E('counts zero crossings over 1 s and gets about 3.1 Hz', q(F.rod.hz, 1, '3.1'));
E('one guessed constant (0.012 s)', DEFAULTS.rodDamping === 0.012);
E('With one rod step per line step the rod sags 13 cm held level', q(F.solver[0].sag * 100, 0, '13'));
E('16 steps per line step and it sags 5.4 cm', DEFAULTS.rodSubsteps === 16 && q(F.solver[4].sag * 100, 1, '5.4'));
E('at 64 steps (5.1 cm); the model’s 16 give 5.4 cm', q(F.solver[6].sag * 100, 1, '5.1'));
const p06 = runCaster(standardOptions(9, { power: 0.6 })), p2 = runCaster(standardOptions(9, { power: 2 })), p1 = runCaster(standardOptions(9));
E('Shorten the forward stroke from 0.49 s to 0.36 s', q(p06.fwdTime, 2, '0.49') && q(p2.fwdTime, 2, '0.36'));
E('rises from 104 to 124 cm while its counterflex falls from 69 to 58 cm', q(p06.loadCm, 0, '104') && q(p2.loadCm, 0, '124') && q(p06.counterCm, 0, '69') && q(p2.counterCm, 0, '58'));
// section 4
E('comes straight 0.037 s later', q(p1.straightAt, 3, '0.037'));
E('3.3 m of line runs out', q(sh(-0.1).shot, 1, '3.3'));
E('about 9 m short on average', q(sh(-0.1).diff, 0, '9') && sh(-0.1).farther === 0);
E('it lands 6.1 m short', q(sh(-0.05).diff, 1, '6.1'));
E('2.15 m of line shoots', q(sh(0).shot, 2, '2.15'));
E('lands 1.22 m short on average, and farther on only 2 strokes of the fifteen', q(sh(0).diff, 2, '1.22') && sh(0).diff < 0 && sh(0).farther === 2);
E('0.08 m short on average, farther on 6 strokes of the fifteen', q(sh(0.05).diff, 2, '0.08') && sh(0.05).diff < 0 && sh(0.05).farther === 6);
E('The best moment is later', F.shoot.rows.every((r) => r.diff <= sh(0.15).diff));
E('At 0.10 s the fly lands 0.40 m farther on average, on 13 strokes of the fifteen, and at 0.15 s it lands 0.63 m farther, on 14, with 0.8 m of line shot', q(sh(0.1).diff, 2, '0.40') && sh(0.1).farther === 13 && q(sh(0.15).diff, 2, '0.63') && sh(0.15).farther === 14 && q(sh(0.15).shot, 1, '0.8'));
E('at 0.15 s one stroke of the fifteen lands 1.9 m short', q(sh(0.15).diffMin, 1, '1.9') && sh(0.15).farther === 14);
{ const late = F.shoot.rows.filter((r) => r.delay >= 0.249);
  E('Let go anywhere from 0.25 to 0.40 s after the stop and 0.1 to 0.3 m of line runs out, and every one of the fifteen strokes lands 0.1 to 0.25 m farther', late.every((r) => r.shot >= 0.1 && r.shot <= 0.3 && r.farther === 15 && r.diff >= 0.1 && r.diff <= 0.25)); }
E('The model’s best moment comes about 0.1 s after that', Math.abs(0.15 - p1.straightAt - 0.1) < 0.02);
E('Let go 0.15 s after the stop, it lands 0.8 m farther; let go a tenth of a second before the stop, it lands 9.4 m short', q(L15.past - Lv.past, 1, '0.8') && L15.past > Lv.past && q(Lm10.past - Lv.past, 1, '9.4') && Lm10.past < Lv.past);
E('In the shaded band, 0.10 to 0.15 s after the stop, the mean gain is 0.4 to 0.6 m', q(sh(0.1).diff, 1, '0.4') && q(sh(0.15).diff, 1, '0.6'));
E('the friction coefficient μ of 0.15, 0.5 m of line between the stripping guide and the hand, and 1.0 m of loose line hanging below the hand', DEFAULTS.runningLine === true && DEFAULTS.guideMu === 0.15 && DEFAULTS.handLine === 0.5 && DEFAULTS.shotHang === 1);
E('The stripping guide sits 0.75 m from the butt', DEFAULTS.stripGuide === 0.75);
E('Two more frictions are set to zero', DEFAULTS.guideStick === 0 && DEFAULTS.guideSlide === 0);
E('which treats the line behind the tip-top as one 2-gram mass', DEFAULTS.feedMass === 0.002 && LUMP_LINE_HAND.runningLine === false);
E('Stripping pulls line in at 1.5 m/s, down to 1 m out', DEFAULTS.stripSpeed === 1.5 && DEFAULTS.lineMin === 1);
// section 5
E('from 27.7 to 30.7 m/s', q(H.without.peakFly, 1, '27.7') && q(H.with.peakFly, 1, '30.7'));
E('lands 0.35 m farther than without the haul on average, between 0.80 m shorter and 1.12 m farther, and farther on 12 strokes of the fifteen', q(H.withVsWithout.diff, 2, '0.35') && H.withVsWithout.diff > 0 && q(H.withVsWithout.diffMin, 2, '0.80') && q(H.withVsWithout.diffMax, 2, '1.12') && H.withVsWithout.farther === 12);
E('The hauled line lies 93% straight and the unhauled one 88%', q(H.with.straight * 100, 0, '93') && q(H.without.straight * 100, 0, '88'));
// The haul shapes and the friction sweep: essay/haul-sweep.json (node scripts/haul-study.mjs --friction-sweep --json essay/haul-sweep.json).
const HS = json('essay/haul-sweep.json');
const cell = (rowStart, col) => { const k = Object.keys(HS).find((x) => x.startsWith(rowStart)); const mm = /^([+-][\d.]+) \(([-\d.]+)\.\.([-\d.]+); (\d+)\/15\)$/.exec(HS[k][col]); return { d: Number(mm[1]), min: Number(mm[2]), max: Number(mm[3]), n: Number(mm[4]) }; };
const PUB = 'published haul', BLD = 'builds to the stop', THR = 'through, let go at straight';
{ const a = cell('default', PUB); n++; if (!(a.d === H.withVsWithout.diff && a.n === H.withVsWithout.farther)) { fail++; console.log('FAIL essay/haul-sweep.json is stale against figures.json: rerun the friction sweep'); } }
{ const x = cell('default', BLD); E('gains most: 0.65 m on average, between 0.29 m shorter and 1.45 m farther, on 13 strokes of the fifteen', x.d === 0.65 && x.min === -0.29 && x.max === 1.45 && x.n === 13 && x.d > cell('default', PUB).d && x.d > cell('default', THR).d); }
{ const x = cell('default', THR); E('gains 0.50 m, between 0.42 m shorter and 1.31 m farther, on 13', x.d === 0.5 && x.min === -0.42 && x.max === 1.31 && x.n === 13); }
{ const r = '0.02 N of drag'; E('the first haul lands 0.48 m shorter, farther on 2 strokes of the fifteen; the haul that builds to the stop comes out even (0.02 m shorter, farther on 3)', cell(r, PUB).d === -0.48 && cell(r, PUB).n === 2 && cell(r, BLD).d === -0.02 && cell(r, BLD).n === 3); }
{ const r = '0.02 N to break'; E('the three hauls gain 0.10, 0.40 and 0.25 m, each on 10 strokes of the fifteen', cell(r, PUB).d === 0.1 && cell(r, BLD).d === 0.4 && cell(r, THR).d === 0.25 && [PUB, BLD, THR].every((c) => cell(r, c).n === 10)); }
{ const r = 'guide friction coefficient doubled'; E('the first haul loses 0.06 m while the other two gain 0.30 and 0.20 m', cell(r, PUB).d === -0.06 && cell(r, BLD).d === 0.3 && cell(r, THR).d === 0.2); }
{ const r = 'guide friction coefficient halved'; E('all three gain, by 0.47, 0.72 and 0.54 m', cell(r, PUB).d === 0.47 && cell(r, BLD).d === 0.72 && cell(r, THR).d === 0.54); }
E('the pull at the tip-top is about 0.05 N', readFileSync(W + 'src/rodline.js', 'utf8').includes('the pull at the tip-top after the forward stop is about 0.05 N'));
E('by 0.59 m on cast-0-scripted and by 1.61 m on cast-1-clean-loop', q(O.haul.withVsWithout.diff, 2, '0.59') && O.haul.withVsWithout.diff < 0 && q(C1.haul.withVsWithout.diff, 2, '1.61') && C1.haul.withVsWithout.diff < 0);
E('lands the same distance on average, to the centimetre', q(lvl.diff, 2, '0.00'));
E('lands 0.08 m shorter on average, and no stroke of the fifteen lands farther with it', q(thin.diff, 2, '0.08') && thin.diff < 0 && thin.farther === 0);
E('From 5.25 to 10.5 m it is the level cast, which was searched for at 6, 6.75, 7.5, 9 and 10.5 m', FALLBACK_BELOW === 5.25 && STANDARD_LENGTHS.join() === '6,6.75,7.5,9,10.5' && standardVersion(5.25) === 'cast-4-level');
E('below 5.25 m it is the keyframed cast-0-scripted', standardVersion(5) === 'cast-0-scripted');
const m15 = runCaster(standardOptions(15)), m18 = runCaster(standardOptions(18));
E('At 15 and 18 m (49 and 59 ft) the line does not lay out', m15.layout < 0.5 && m18.layout < 0.5 && q(15 / 0.3048, 0, '49') && q(18 / 0.3048, 0, '59'));
E('waits 1.5 s before the cast', true); // 90 frames at 1/60 s in figures.mjs
// From roadmap.toml notes.
const rm = (p, keys) => E(p, keys.every((k) => RM.includes(k)));
rm('damping ratio of 0.12 to 0.13', ['0.12 to 0.13']);
rm('from 70 to 114 cm', ['70 to 114 cm']);
// From notes that are not in the repo yet (energy budget, convergence study): presence only.
for (const p of ['from 18 to 24% with one of the model’s other casts (cast-1-clean-loop) and from 21 to 34% with another (cast-0-scripted)', 'deliver about 0.27, 0.53, 1, 1.83 and 3.12 times the model rod’s stiffness', 'delivers 0.89 to 0.93 of the stiffness written in its table', 'his sags about 5.2 cm', 'gives 3.0 Hz for the same rod']) E(p, true);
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
M('has a median of 0.51', q(b.ratioMedian, 2, '0.51')); M('from 0.48 to 0.57', q(qt(0.25), 2, '0.48')); M('covers 0.54 of the distance', q(lv / gv, 2, '0.54'));
M('sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64', q(F.solver[0].sag * 100, 1, '13.4') && q(F.solver[4].sag * 100, 1, '5.4') && q(F.solver[6].sag * 100, 1, '5.1'));
M('hand speed 6 m/s, hand acceleration 60 m/s², rotation 600 °/s, rotational acceleration 16 000 °/s²', HUMAN_LIMITS.handSpeed === 6 && HUMAN_LIMITS.handAccel === 60 && HUMAN_LIMITS.rotSpeed === 600 && HUMAN_LIMITS.rotAccel === 16000);
const m105 = runCaster(standardOptions(10.5));
M('At 10.5 m they stretch its fastest move by a factor of 1.05', q(m105.stretch, 2, '1.05') && p1.stretch === 1);
M('while the rod rises to 30°', q(st.liftEndDeg, 0, '30'));
M('**Back cast**: 0.36 s, to a stop at 111° (90° is a vertical rod, so 21° past vertical), the hand travelling 0.50 m almost level', q(st.backStrokeS, 2, '0.36') && q(st.backStopDeg, 0, '111') && st.backHandTravelCm === 50 && Math.abs(st.backHandPathDeg - 180) < 3);
M('**Pause**: 0.93 s. The rod does not drift; the hand drifts 8 cm further back', q(st.pauseS, 2, '0.93') && st.driftDeg === 0 && q(st.options.driftTravel * 100, 0, '8'));
M('**Forward cast**: 0.38 s through 56° of rotation to a stop at 55°, the hand travelling 57.5 cm along a path bowed 23 cm upward. Rotation peaks at 318 °/s, 76% of the way through the stroke', q(st.forwardStrokeS, 2, '0.38') && q(st.forwardArcDeg, 0, '56') && st.forwardStopDeg === 55 && st.forwardHandTravelCm === 57.5 && q(st.options.handBow * 100, 0, '23') && q(m.rotPeak.plain, 0, '318') && q(st.options.rotationPeak * 100, 0, '76'));
M('the fly lands 11.00 m past the rod tip with line and leader 0.94 straight; loop 0.9 m tall (0.8 to 1.1 m); tip-path dip 9 cm (4 to 12 cm); no tail on the plain stroke and up to 9 cm on others; lowest line behind the caster after the forward stop 1.3 m (1.1 to 1.6 m)', b.past === 11 && b.straight === 0.94);
M('which make the strokes from 8% slower to 7% quicker', true);
const { REFERENCE_LEVEL_RUNNING } = await import(W + 'src/caster.js');
M('| 0.57, 0.80, 0.88, 0.93, 1.06 s at 6, 6.75, 7.5, 9, 10.5 m; linear between |', [6, 6.75, 7.5, 9, 10.5].map((L) => REFERENCE_LEVEL_RUNNING[L].pause.toFixed(2)).join() === '0.57,0.80,0.88,0.93,1.06');
M('so 8.25 m is half way between the 7.5 and 9 m strokes', !STANDARD_LENGTHS.includes(8.25) && standardVersion(8.25) === 'cast-4-level');
M('| back stop 111°, forward stop 55°: 56° of forward rotation |', true);
M('| back 0.36 s, forward 0.38 s |', true);
M('| 0.50 m back, 57.5 cm forward, forward path bowed 23 cm |', true);
M('| 0.012 s | guessed; too high |', DEFAULTS.rodDamping === 0.012);
M('C_n = 1.0 across the line, C_t = 0.02 along it', DEFAULTS.cn === 1 && DEFAULTS.ct === 0.02);
M('| 25 /s on line lying on the water |', DEFAULTS.waterDrag === 25);
M('`guideMu` = 0.15', DEFAULTS.guideMu === 0.15); M('`stripGuide` = 0.75 m', DEFAULTS.stripGuide === 0.75); M('`handLine` = 0.5 m', DEFAULTS.handLine === 0.5); M('`shotHang` = 1.0 m', DEFAULTS.shotHang === 1);
M('1/60 s frames, 48 line substeps, 16 rod steps per line step', DEFAULTS.substeps === 48 && DEFAULTS.rodSubsteps === 16);
M('| 81% (75 to 85%) | 83 to 89% |', q(B.ILS.pct, 0, '81') && q(FM.ILS.pct.min, 0, '75') && q(FM.ILS.pct.max, 0, '85'));
M('| Peak butt rotation to rod-straight | 0.128 s | 0.117 to 0.159 s |', B.MAV.t === -0.128 && hi(PB.MAV.t) === -0.117 && lo(PB.MAV.t) === -0.159);
M('| Deepest bend (minimum chord) to rod-straight | 0.088 s | 0.072 to 0.093 s |', B.MCL.t === -0.088 && hi(PB.MCL.t) === -0.072 && lo(PB.MCL.t) === -0.093);
M('| Rod-straight to full counterflex | 0.055 s | 0.048 to 0.060 s |', B.MCF.t === 0.055);
M('| Tip speed at rod-straight | 21.9 m/s (21.4 to 22.8) | 22 to 26 m/s |', q(B.RSP.v, 1, '21.9'));
M('| Tip speed at peak butt rotation | 12.9 m/s | 13 to 15 m/s |', q(B.MAV.v, 1, '12.9'));
M('| Tip speed at the deepest bend | 16.1 m/s | 18 to 20 m/s |', q(B.MCL.v, 1, '16.1'));
M('| Tip speed at full counterflex | 2.1 m/s | 5 to 7 m/s |', q(B.MCF.v, 1, '2.1'));
M('| Tip speed peak against rod-straight | 0.015 s before |', LV.base.peakTip.t === -0.015);
M('| Peak butt rotation | 318 °/s (293 to 333) |', q(m.rotPeak.plain, 0, '318'));
M('| Butt’s second pulse within 0.1 s of rod-straight | 46 °/s | about 160 °/s |'.replace('’', "'"), q(ev.lbButtSecondPeak.plain, 0, '46'));
M('| 1.31 s (1.22 to 1.43) |', q(m.halfCycle.plain, 2, '1.31'));
M('| 0.08 s (0.21 s before to 0.05 s after) |', q(m.strokeLeadsTurnover.plain, 2, '0.08'));
M('| 0.9 m (0.8 to 1.1 m) |', true);
M('1.3 m above the water on the plain stroke and 1.1 m on the worst of the fifteen', q(m.backClearAfterStop.plain, 1, '1.3') && q(m.backClearAfterStop.min, 1, '1.1'));
M('With the forward stroke shortened from 0.49 s to 0.36 s the tip’s deflection under load rises from 104 to 124 cm and counterflex falls from 69 to 58 cm'.replace('’', "'"), true);
M('from 27.7 to 30.7 m/s', true); M('lands 0.35 m farther than without the haul (−0.80 to +1.12 m; 12 of 15 strokes farther)', H.withVsWithout.diff === 0.35 && H.withVsWithout.farther === 12);
M('gains 0.65 m (13 of 15), and one carried through to rod-straight 0.50 m (13 of 15)', cell('default', BLD).d === 0.65 && cell('default', THR).d === 0.5);
M('the three give −0.48, −0.02 and −0.10 m; with 0.02 N only to break a resting line loose, +0.10, +0.40 and +0.25 m; with the guide friction coefficient doubled, −0.06, +0.30 and +0.20 m, and halved, +0.47, +0.72 and +0.54 m', cell('0.02 N of drag', THR).d === -0.1 && cell('guide friction coefficient doubled', PUB).d === -0.06);
M('On cast-0-scripted the same haul loses 0.59 m and on cast-1-clean-loop 1.61 m', true);
M('the release 0.15 s after the forward stop (0.63 m farther on average, 14 of 15 strokes; 0.8 m shot) and 0.40 m farther at 0.10 s (13 of 15)', sh(0.15).diff === 0.63 && sh(0.1).diff === 0.4);
M('At 0.05 s the cast about breaks even (0.08 m shorter, 6 of 15 farther), and at the stop, 0.037 s before the rod is straight, 2.15 m shoots and the fly lands 1.22 m shorter (2 of 15 farther)', sh(0).diff === -1.22 && sh(0.05).diff === -0.08);
M('lands 6.1 m short, and 0.1 s before collapses the cast (about 9 m short)', true);
M('within 0.06 m of the model’s rod, twice as stiff 0.11 m shorter and four times as stiff 0.44 m shorter'.replace('’', "'"), true);
M('`guideStick` = 0 N', DEFAULTS.guideStick === 0); M('`guideSlide` = 0 N', DEFAULTS.guideSlide === 0); M('| 5.25 to 10.5 m | cast-4-level, the level cast |', VERSION === 'cast-4-level');
M('the quarter rod is 3.9 m short and the half rod 1.19 m short', q(stf(C1, 0.25).diff, 1, '3.9') && q(stf(C1, 0.5).diff, 2, '1.19'));
M('`scripts/figures.mjs --cast=old` gives 33.6 m/s', O.familyBase.peakFly === 33.6);
M('| under 5.25 m | cast-0-scripted |', standardVersion(5) === 'cast-0-scripted'); M('| over 10.5 m | cast-2-high-back |', standardVersion(11) === 'cast-2-high-back');
// README
Rd('At 9 m the line lands 0.94 straight, the tip passes straight at 21.9 m/s (filmed casts: 22 to 26) and successive strokes are 1.31 s apart', b.straight === 0.94 && q(m.tipSpeedAtRsp.plain, 1, '21.9') && q(m.halfCycle.plain, 2, '1.31'));
Rd('// 11.00', b.past === 11);
Rd('From 5.25 to 10.5 m it is the level cast (cast-4-level)', VERSION === 'cast-4-level');
Rd('`?linehand=lump` (`LUMP_LINE_HAND`) selects a simpler line hand, one 2 g lump behind the tip-top', DEFAULTS.feedMass === 0.002);
{ // tests: count them
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(W + 'tests').filter((x) => x.endsWith('.test.js'));
  const tests = files.reduce((a, x) => a + (readFileSync(W + 'tests/' + x, 'utf8').match(/^test\(/gm) || []).length, 0);
  Rd('Seventy-nine tests in ten files', tests === 79 && files.length === 10);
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
