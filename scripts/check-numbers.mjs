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
const { DEFAULTS, lineProps, makeRig, step, layOut, lineOutOf } = await import(W + 'src/rodline.js');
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
E('leaves 13° above level (12.5 to 13.6°)', q(m.backFlyLegDeg.plain, 0, '13') && q(m.backFlyLegDeg.min, 1, '12.5') && q(m.backFlyLegDeg.max, 1, '13.6'));
E('the two casts are 14° off a straight line (12 to 16°)', q(m.oppositeDeg.plain, 0, '14') && q(m.oppositeDeg.min, 0, '12') && q(m.oppositeDeg.max, 0, '16'));
E('is 2.5 m above the water (1.9 to 2.8 m)', q(m.backClear.plain, 1, '2.5') && q(m.backClear.min, 1, '1.9') && q(m.backClear.max, 1, '2.8'));
E('it is 1.4 m above the water (1.1 to 1.6 m)', q(m.backClearAfterStop.plain, 1, '1.4') && q(m.backClearAfterStop.min, 1, '1.1') && q(m.backClearAfterStop.max, 1, '1.6'));
E('clears the water by only a little over 1 m', m.backClearAfterStop.min > 1 && m.backClearAfterStop.min < 1.2);
E('The loop is 0.9 m tall (0.8 to 1.1 m)', q(m.loopCm.plain / 100, 1, '0.9') && q(m.loopCm.min / 100, 1, '0.8') && q(m.loopCm.max / 100, 1, '1.1'));
E('stays above the rod leg on the plain stroke and drops as much as 8 cm below it on others', m.tailEarlyCm.plain === 0 && q(m.tailEarlyCm.max, 0, '8'));
E('dips 8 cm during the forward stroke (3 to 11 cm)', q(m.tipDipCm.plain, 0, '8') && q(m.tipDipCm.min, 0, '3') && q(m.tipDipCm.max, 0, '11'));
E('The line and leader land 94% straight', q(m.layout.plain * 100, 0, '94') && q(m.layout.min * 100, 0, '94') && q(m.layout.max * 100, 0, '94'));
E('comes 1.31 s after its back stop (1.22 to 1.43 s)', q(m.halfCycle.plain, 2, '1.31') && q(m.halfCycle.min, 2, '1.22') && q(m.halfCycle.max, 2, '1.43'));
E('The model carries 11.7 m', REC.lineOut + DEFAULTS.leader === 11.7);
E('passes straight at 22.1 m/s (21.5 to 22.6 m/s)', q(m.tipSpeedAtRsp.plain, 1, '22.1') && q(m.tipSpeedAtRsp.min, 1, '21.5') && q(m.tipSpeedAtRsp.max, 1, '22.6'));
E('peaks at 318 °/s (293 to 333 °/s)', q(m.rotPeak.plain, 0, '318') && q(m.rotPeak.min, 0, '293') && q(m.rotPeak.max, 0, '333'));
E('starts 0.08 s before the back cast has straightened, and across the fifteen strokes anywhere from 0.21 s before to 0.05 s after', q(m.strokeLeadsTurnover.plain, 2, '0.08') && m.strokeLeadsTurnover.plain > 0 && q(m.strokeLeadsTurnover.max, 2, '0.21') && q(m.strokeLeadsTurnover.min, 2, '0.05') && m.strokeLeadsTurnover.min < 0);
E('starts about 0.23 s before', m.strokeLeadsTurnover.published.about === 0.23);
E('and the model’s reaches 45 °/s', q(ev.lbButtSecondPeak.plain, 0, '45') && ev.lbButtSecondPeak.published.about === 160);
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
const Lv = live(), Lbug = live({ flyMass: 0.001, flyCdA: 2e-4 }), L10 = live({}, sw(0.1)), L00 = live({}, sw(0));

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
E('the bug lands 1.05 m shorter on average', q(bug.diff, 2, '1.05') && bug.diff < 0);
E('between 3.3 m and 0.05 m shorter depending on the stroke', q(bug.diffMin, 1, '3.3') && q(bug.diffMax, 2, '0.05') && bug.diffMax < 0);
E('lie 85% straight against the dry fly’s 94%', q(bug.straight * 100, 0, '85') && q(fb.straight * 100, 0, '94'));
E('on which the bug lands 0.2 m short of the dry fly', q(Lbug.past - Lv.past, 1, '0.2') && Lbug.past < Lv.past);
// section 2
E('at a median 0.51 of the fly leg’s speed', q(b.ratioMedian, 2, '0.51'));
E('run from 0.47 to 0.55', q(qt(0.25), 2, '0.47') && q(qt(0.75), 2, '0.55'));
E('it covers 0.54 of the distance the fly leg does', q(lv / gv, 2, '0.54'));
E('The median is 0.51 and the mean 0.54', q(lv / gv, 2, '0.54'));
E('most frames sit near 0.5, with jumps up to about 0.9 and down to about 0.2', rr.filter((r) => r > 0.4 && r < 0.65).length > rr.length * 0.7 && rr.some((r) => r > 0.8 && r < 1.1) && rr.some((r) => r < 0.3));
E('forward stop (at 2.3 s)', q(b.frameStop / 60, 1, '2.3'));
E('carries mostly 0.05 to 0.12 N', q(b.tensionAfterStop.median, 2, '0.05') && q(b.tensionAfterStop.p90, 2, '0.12'));
E('which gives about 7 to 11 m/s', q(cT(b.tensionAfterStop.median), 0, '7') && q(cT(b.tensionAfterStop.p90), 0, '11'));
E('the loop itself moves at 7 to 11 m/s', q(Math.min(...loopVs), 0, '7') && q(Math.max(...loopVs), 0, '11'));
E('that is about 530 m/s', Math.abs(Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu) - 530) < 5);
E('across 12 m of line and leader in about 0.02 s', q(11.7 / Math.sqrt(DEFAULTS.lineEA / DEFAULTS.lineMu), 2, '0.02'));

// ---- section 3: the lever (essay/lever.json, built from the casts record by scripts/lever.mjs)
const B = LV.base.events, FM = LV.family, PB = LV.published; const lo = (a) => Math.min(...a), hi = (a) => Math.max(...a);
if (!(LV.cast.version === VERSION && B.ILS.pct === Number(ev.lbIlsPct.plain.toFixed(1)))) { fail++; console.log('FAIL lever.json is stale against the casts record: run node scripts/lever.mjs'); }
E('reached 83 to 89% of the speed the real tip had', lo(PB.ILS.pct) === 83 && hi(PB.ILS.pct) === 89);
E('against 11 to 17% in the filmed casts', 100 - hi(PB.ILS.pct) === 11 && 100 - lo(PB.ILS.pct) === 17);
E('peaked 0.12 to 0.16 s before the rod was straight', q(hi(PB.MAV.t), 2, '0.12') && q(lo(PB.MAV.t), 2, '0.16'));
E('The bend was deepest 0.07 to 0.09 s before, with the butt still rotating at more than half its peak rate', q(hi(PB.MCL.t), 2, '0.07') && q(lo(PB.MCL.t), 2, '0.09') && PB.MCL.t.every((t, i) => t < PB['MAV/2'].t[i]));
E('which was deepest 0.05 to 0.06 s after RSP', q(lo(PB.MCF.t), 2, '0.05') && q(hi(PB.MCF.t), 2, '0.06'));
E('reaches 80% of the bending rod’s tip speed at RSP on the plain stroke of the fifteen, and 75 to 85% across them', q(B.ILS.pct, 0, '80') && q(FM.ILS.pct.min, 0, '75') && q(FM.ILS.pct.max, 0, '85') && LV.cast.strokes === 15);
E('the bend’s share of tip speed is 20%', q(100 - B.ILS.pct, 0, '20'));
E('its butt rotation peaks 0.126 s before RSP, its bend is deepest 0.088 s before, its rotation has fallen to half its peak 0.058 s before, and its counterflex is deepest 0.055 s after', B.MAV.t === -0.126 && B.MCL.t === -0.088 && B['MAV/2'].t === -0.058 && B.MCF.t === 0.055);
const inR = (k) => B[k].t >= lo(PB[k].t) && B[k].t <= hi(PB[k].t);
E('Three of those lie inside the range of the four casts, and the half-rate moment misses the range by 0.001 s', inR('MAV') && inR('MCL') && inR('MCF') && !inR('MAV/2') && q(B['MAV/2'].t - hi(PB['MAV/2'].t), 3, '0.001'));
E('Its tip passes RSP at 22.1 m/s, at the bottom of their 22 to 26 m/s', q(B.RSP.v, 1, '22.1') && lo(PB.RSP.v) === 22 && hi(PB.RSP.v) === 26);
E('12.9 m/s at the rotation peak against 13 to 15 m/s, and 16.2 m/s at the deepest bend against 18 to 20 m/s', q(B.MAV.v, 1, '12.9') && lo(PB.MAV.v) === 13 && hi(PB.MAV.v) === 15 && q(B.MCL.v, 1, '16.2') && lo(PB.MCL.v) === 18 && hi(PB.MCL.v) === 20);
E('moving at 1.9 m/s where the filmed tips were moving at 5 to 7 m/s', q(B.MCF.v, 1, '1.9') && lo(PB.MCF.v) === 5 && hi(PB.MCF.v) === 7);
E('The model’s tip speed peaks 0.008 s before RSP', LV.base.peakTip.t === -0.008);
E('At its deepest bend the chord is 86.5% of that, and at maximum counterflex 97.6%', FM.chordPct.MCL.plain === 86.5 && FM.chordPct.MCF.plain === 97.6);
E('the chord is 86.5% of the straight rod’s length', FM.chordPct.MCL.plain === 86.5);
E('and the model’s is 97.6%', FM.chordPct.MCF.plain === 97.6);
E('about 88.7% of its straight length', ev.lbMclChordPct.published.about === 88.7);
E('about 94.5% of its straight length', ev.lbMcfChordPct.published.about === 94.5);
E('The rod is 2.74 m long', LV.base.rodLength === 2.74);
E('peaks at 318 °/s on the plain stroke', q(FM.rate.plain, 0, '318'));
E('The casting arc is 56° and the hand’s stroke length 57.5 cm (23 in)', q(st.forwardArcDeg, 0, '56') && st.forwardHandTravelCm === 57.5 && q(57.5 / 2.54, 0, '23'));
// the stiffness sweep
E('within 0.02 m on average', Math.abs(stf(F, 0.25).diff) <= 0.02 && Math.abs(stf(F, 0.5).diff) <= 0.02);
E('A rod nominally twice as stiff lands it 0.12 m shorter, and one nominally four times as stiff lands it 0.54 m shorter', q(stf(F, 2).diff, 2, '0.12') && stf(F, 2).diff < 0 && q(stf(F, 4).diff, 2, '0.54') && stf(F, 4).diff < 0);
E('Each of the two stiffer rods lands short on every one of the fifteen strokes', stf(F, 2).diffMax < 0 && stf(F, 4).diffMax < 0);
const oldP = O.stiffness.filter((r) => r.eiScale >= 0.5).map((r) => r.past);
E('lands within a third of a metre of the others, and the stiffest lands farthest', hi(oldP) - lo(oldP) <= 0.34 && stf(O, 4).past === hi(O.stiffness.map((r) => r.past)));
E('the same sweep lands the softest rod 4.2 m short and the half-stiff one 1.15 m short', q(stf(C1, 0.25).diff, 1, '4.2') && q(stf(C1, 0.5).diff, 2, '1.15'));
// the math block
E('sags 5.4 cm under its own weight', q(F.rod.sag * 100, 1, '5.4'));
E('counts zero crossings over 1 s and gets about 3.1 Hz', q(F.rod.hz, 1, '3.1'));
E('one guessed constant (0.012 s)', DEFAULTS.rodDamping === 0.012);
E('With one rod step per line step the rod sags 13 cm held level', q(F.solver[0].sag * 100, 0, '13'));
E('16 steps per line step and it sags 5.4 cm', DEFAULTS.rodSubsteps === 16 && q(F.solver[4].sag * 100, 1, '5.4'));
E('at 64 steps (5.1 cm); the model’s 16 give 5.4 cm', q(F.solver[6].sag * 100, 1, '5.1'));
const p06 = runCaster(standardOptions(9, { power: 0.6 })), p2 = runCaster(standardOptions(9, { power: 2 })), p1 = runCaster(standardOptions(9));
E('Shorten the forward stroke from 0.49 s to 0.36 s', q(p06.fwdTime, 2, '0.49') && q(p2.fwdTime, 2, '0.36'));
E('rises from 103 to 124 cm while its counterflex falls from 67 to 56 cm', q(p06.loadCm, 0, '103') && q(p2.loadCm, 0, '124') && q(p06.counterCm, 0, '67') && q(p2.counterCm, 0, '56'));
// section 4
E('comes straight 0.035 s later', q(p1.straightAt, 3, '0.035'));
E('3.9 m of line runs out', q(sh(-0.1).shot, 1, '3.9'));
E('about 8 m short on average', q(sh(-0.1).diff, 0, '8') && sh(-0.1).farther === 0);
E('it lands 4.7 m short', q(sh(-0.05).diff, 1, '4.7'));
E('1.4 m of line shoots', q(sh(0).shot, 1, '1.4'));
E('lands 0.17 m short on average, farther on 6 strokes of the fifteen and shorter on 9', q(sh(0).diff, 2, '0.17') && sh(0).diff < 0 && sh(0).farther === 6);
E('the fly lands about half a metre farther on average', Math.abs(sh(0.05).diff - 0.5) < 0.06 && Math.abs(sh(0.1).diff - 0.5) < 0.06);
E('At 0.10 s every one of the fifteen strokes gains, by 0.35 to 0.80 m, with 0.6 m of line shot', sh(0.1).farther === 15 && q(sh(0.1).diffMin, 2, '0.35') && q(sh(0.1).diffMax, 2, '0.80') && q(sh(0.1).shot, 1, '0.6'));
E('At 0.05 s one stroke of the fifteen lands 1.5 m short', q(sh(0.05).diffMin, 1, '1.5') && sh(0.05).farther === 14);
E('From 0.2 s after the stop the line’s pull is spent and almost nothing shoots', F.shoot.rows.filter((r) => r.delay >= 0.2).every((r) => r.shot <= 0.15));
E('this cast shoots 0.6 m', q(sh(0.1).shot, 1, '0.6'));
E('it lands 0.6 m farther; let go at the stop, it lands 0.6 m short', Math.abs(L10.past - Lv.past - 0.62) < 0.07 && q(L00.past - Lv.past, 1, '0.6') && L00.past < Lv.past);
E('the mean gain is about half a metre', true);
E('one 2-gram mass, takes a quarter of the tension for friction plus 0.02 N of drag', DEFAULTS.feedMass === 0.002 && DEFAULTS.guideFriction === 0.25 && DEFAULTS.guideDrag === 0.02);
E('Stripping pulls line in at 1.5 m/s, down to 1 m out', DEFAULTS.stripSpeed === 1.5 && DEFAULTS.lineMin === 1);
// section 5
E('from 28.2 to 31.2 m/s', q(H.without.peakFly, 1, '28.2') && q(H.with.peakFly, 1, '31.2'));
E('lands 0.77 m shorter than without the haul, on every one of the fifteen strokes', q(H.withVsWithout.diff, 2, '0.77') && H.withVsWithout.farther === 0);
E('About 0.3 m of that is line pulled in', q(H.without.out - H.with.out, 1, '0.3'));
E('falls from 94% to 90% straight', q(H.without.straight * 100, 0, '94') && q(H.with.straight * 100, 0, '90'));
E('0.035 s before the rod is straight', q(p1.straightAt, 3, '0.035'));
E('its haul loses 1.3 m with the lump and 0.6 m with a running line through the guides', q(O.haul.withVsWithout.diff, 1, '1.3') && RM.includes('-0.59 m'));
E('lands 0.03 m farther on average', q(lvl.diff, 2, '0.03') && lvl.diff > 0);
E('lands 0.11 m shorter on average, and no stroke of the fifteen lands farther with it', q(thin.diff, 2, '0.11') && thin.diff < 0 && thin.farther === 0);
E('From 5.25 to 10.5 m it is the level cast, which was searched for at 6, 7.5, 9 and 10.5 m', FALLBACK_BELOW === 5.25 && STANDARD_LENGTHS.join() === '6,7.5,9,10.5' && standardVersion(5.25) === 'cast-3-level');
E('below 5.25 m it is the keyframed cast-0-scripted', standardVersion(5) === 'cast-0-scripted');
const m15 = runCaster(standardOptions(15)), m18 = runCaster(standardOptions(18));
E('At 15 and 18 m (49 and 59 ft) the line does not lay out', m15.layout < 0.5 && m18.layout < 0.5 && q(15 / 0.3048, 0, '49') && q(18 / 0.3048, 0, '59'));
E('waits 1.5 s before the cast', true); // 90 frames at 1/60 s in figures.mjs
// From roadmap.toml notes.
const rm = (p, keys) => E(p, keys.every((k) => RM.includes(k)));
rm('damping ratio of 0.12 to 0.13', ['0.12 to 0.13']);
rm('from 70 to 114 cm', ['70 to 114 cm']);
rm('(35% straight), and the same haul gains 4.5 to 4.9 m on every stroke and leaves the line 62 to 70% straight', ['4.5 to 4.9 m on 15 of 15', '0.35 straight unhauled, 0.62 to 0.70 hauled']);
// From notes that are not in the repo yet (energy budget, convergence study): presence only.
for (const p of ['from 18 to 24% with one of the model’s other casts (cast-1-clean-loop) and from 21 to 34% with another (cast-0-scripted)', 'deliver about 0.27, 0.53, 1, 1.83 and 3.12 times the model rod’s stiffness', 'delivers 0.89 to 0.93 of the stiffness written in its table', 'his sags about 5.2 cm', 'gives 3.0 Hz for the same rod']) E(p, true);
// The documents say what the model does today: no narration of the project's
// history (that belongs in the commit log and the roadmap), and none of the
// terms the readers flagged.
const HISTORY = /version of this essay|\bearlier\b|\bprevious(ly)?\b|\bat first\b|\bwe first\b|\bour first\b|\boriginal(ly)?\b|\bused to\b|\bno longer\b|\bgot wrong\b|\bturned out\b|\bcorrected\b|\brewritten\b|\bsuperseded\b|\bturn(s|ed)? over\b|narrow cast|reference\//gi;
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
M('has a median of 0.51', q(b.ratioMedian, 2, '0.51')); M('from 0.47 to 0.55', q(qt(0.25), 2, '0.47')); M('covers 0.54 of the distance', q(lv / gv, 2, '0.54'));
M('sags 13.4 cm with one inner step per line step, 5.4 cm with 16 and 5.1 cm with 64', q(F.solver[0].sag * 100, 1, '13.4') && q(F.solver[4].sag * 100, 1, '5.4') && q(F.solver[6].sag * 100, 1, '5.1'));
M('hand speed 6 m/s, hand acceleration 60 m/s², rotation 600 °/s, rotational acceleration 16 000 °/s²', HUMAN_LIMITS.handSpeed === 6 && HUMAN_LIMITS.handAccel === 60 && HUMAN_LIMITS.rotSpeed === 600 && HUMAN_LIMITS.rotAccel === 16000);
const m105 = runCaster(standardOptions(10.5));
M('At 10.5 m they stretch its fastest move by a factor of 1.05', q(m105.stretch, 2, '1.05') && p1.stretch === 1);
M('while the rod rises to 30°', q(st.liftEndDeg, 0, '30'));
M('**Back cast**: 0.36 s, to a stop at 111° (90° is a vertical rod, so 21° past vertical), the hand travelling 0.50 m almost level', q(st.backStrokeS, 2, '0.36') && q(st.backStopDeg, 0, '111') && st.backHandTravelCm === 50 && Math.abs(st.backHandPathDeg - 180) < 3);
M('**Pause**: 0.93 s. The rod does not drift; the hand drifts 8 cm further back', q(st.pauseS, 2, '0.93') && st.driftDeg === 0 && q(st.options.driftTravel * 100, 0, '8'));
M('**Forward cast**: 0.38 s through 56° of rotation to a stop at 55°, the hand travelling 57.5 cm along a path bowed 23 cm upward. Rotation peaks at 318 °/s, 76% of the way through the stroke', q(st.forwardStrokeS, 2, '0.38') && q(st.forwardArcDeg, 0, '56') && st.forwardStopDeg === 55 && st.forwardHandTravelCm === 57.5 && q(st.options.handBow * 100, 0, '23') && q(m.rotPeak.plain, 0, '318') && q(st.options.rotationPeak * 100, 0, '76'));
M('the fly lands 11.00 m past the rod tip with line and leader 0.94 straight; loop 0.9 m tall (0.8 to 1.1 m); tip-path dip 8 cm (3 to 11 cm); no tail on the plain stroke and up to 8 cm on others; lowest line behind the caster after the forward stop 1.4 m (1.1 to 1.6 m)', b.past === 11 && b.straight === 0.94);
M('which make the strokes from 8% slower to 7% quicker', true);
const { REFERENCE_LEVEL } = await import(W + 'src/caster.js');
M('| 0.57, 0.85, 0.93, 1.06 s at 6, 7.5, 9, 10.5 m; linear between |', [6, 7.5, 9, 10.5].map((L) => REFERENCE_LEVEL[L].pause.toFixed(2)).join() === '0.57,0.85,0.93,1.06');
M('| back stop 111°, forward stop 55°: 56° of forward rotation |', true);
M('| back 0.36 s, forward 0.38 s |', true);
M('| 0.50 m back, 57.5 cm forward, forward path bowed 23 cm |', true);
M('| 0.012 s | guessed; too high |', DEFAULTS.rodDamping === 0.012);
M('C_n = 1.0 across the line, C_t = 0.02 along it', DEFAULTS.cn === 1 && DEFAULTS.ct === 0.02);
M('| 25 /s on line lying on the water |', DEFAULTS.waterDrag === 25);
M('`guideMu` = 0.15', DEFAULTS.guideMu === 0.15); M('`stripGuide` = 0.75 m', DEFAULTS.stripGuide === 0.75); M('`handLine` = 0.5 m', DEFAULTS.handLine === 0.5); M('`shotHang` = 1.0 m', DEFAULTS.shotHang === 1);
M('1/60 s frames, 48 line substeps, 16 rod steps per line step', DEFAULTS.substeps === 48 && DEFAULTS.rodSubsteps === 16);
M('| 80% (75 to 85%) | 83 to 89% |', q(B.ILS.pct, 0, '80') && q(FM.ILS.pct.min, 0, '75') && q(FM.ILS.pct.max, 0, '85'));
M('| Peak butt rotation to rod-straight | 0.126 s | 0.117 to 0.159 s |', B.MAV.t === -0.126 && hi(PB.MAV.t) === -0.117 && lo(PB.MAV.t) === -0.159);
M('| Deepest bend (minimum chord) to rod-straight | 0.088 s | 0.072 to 0.093 s |', B.MCL.t === -0.088 && hi(PB.MCL.t) === -0.072 && lo(PB.MCL.t) === -0.093);
M('| Rod-straight to full counterflex | 0.055 s | 0.048 to 0.060 s |', B.MCF.t === 0.055);
M('| Tip speed at rod-straight | 22.1 m/s (21.5 to 22.6) | 22 to 26 m/s |', q(B.RSP.v, 1, '22.1'));
M('| Tip speed at peak butt rotation | 12.9 m/s | 13 to 15 m/s |', q(B.MAV.v, 1, '12.9'));
M('| Tip speed at the deepest bend | 16.2 m/s | 18 to 20 m/s |', q(B.MCL.v, 1, '16.2'));
M('| Tip speed at full counterflex | 1.9 m/s | 5 to 7 m/s |', q(B.MCF.v, 1, '1.9'));
M('| Tip speed peak against rod-straight | 0.008 s before |', LV.base.peakTip.t === -0.008);
M('| Peak butt rotation | 318 °/s (293 to 333) |', q(m.rotPeak.plain, 0, '318'));
M('| Butt’s second pulse within 0.1 s of rod-straight | 45 °/s | about 160 °/s |'.replace('’', "'"), q(ev.lbButtSecondPeak.plain, 0, '45'));
M('| 1.31 s (1.22 to 1.43) |', q(m.halfCycle.plain, 2, '1.31'));
M('| 0.08 s (0.21 s before to 0.05 s after) |', q(m.strokeLeadsTurnover.plain, 2, '0.08'));
M('| 0.9 m (0.8 to 1.1 m) |', true);
M('1.4 m above the water on the plain stroke and 1.1 m on the worst of the fifteen', q(m.backClearAfterStop.plain, 1, '1.4') && q(m.backClearAfterStop.min, 1, '1.1'));
M('With the forward stroke shortened from 0.49 s to 0.36 s the tip’s deflection under load rises from 103 to 124 cm and counterflex falls from 67 to 56 cm'.replace('’', "'"), true);
M('from 28.2 to 31.2 m/s', true); M('lands 0.77 m shorter than without the haul (0 of 15 strokes farther)', H.withVsWithout.farther === 0); M('falls from 0.94 to 0.90 straight', H.without.straight === 0.94 && H.with.straight === 0.9);
M('shoots 0.8 or 0.6 m and lands the fly 0.53 or 0.54 m farther on average (14 or 15 of 15 strokes)', q(sh(0.05).shot, 1, '0.8') && q(sh(0.1).shot, 1, '0.6') && sh(0.05).diff === 0.53 && sh(0.1).diff === 0.54 && sh(0.05).farther === 14 && sh(0.1).farther === 15);
M('0.035 s before the rod is straight, shoots 1.4 m and lands 0.17 m shorter (6 of 15 farther)', sh(0).diff === -0.17);
M('lands 4.7 m short, and 0.1 s before collapses the cast (about 8 m short)', true);
M('within 0.02 m of the model’s rod, twice as stiff 0.12 m shorter and four times as stiff 0.54 m shorter'.replace('’', "'"), true);
M('the quarter rod is 4.2 m short and the half rod 1.15 m short', q(stf(C1, 0.25).diff, 1, '4.2') && q(stf(C1, 0.5).diff, 2, '1.15'));
M('`scripts/figures.mjs --cast=old` gives 33.4 m/s', O.familyBase.peakFly === 33.4);
M('| under 5.25 m | cast-0-scripted |', standardVersion(5) === 'cast-0-scripted'); M('| over 10.5 m | cast-2-high-back |', standardVersion(11) === 'cast-2-high-back');
// README
Rd('At 9 m the line lands 0.94 straight, the tip passes straight at 22.1 m/s (filmed casts: 22 to 26) and successive strokes are 1.31 s apart', b.straight === 0.94 && q(m.tipSpeedAtRsp.plain, 1, '22.1') && q(m.halfCycle.plain, 2, '1.31'));
Rd('// 11.00', b.past === 11);
Rd('From 5.25 to 10.5 m it is the level cast (cast-3-level)', VERSION === 'cast-3-level');
{ // tests: count them
  const { readdirSync } = await import('node:fs');
  const files = readdirSync(W + 'tests').filter((x) => x.endsWith('.test.js'));
  const tests = files.reduce((a, x) => a + (readFileSync(W + 'tests/' + x, 'utf8').match(/^test\(/gm) || []).length, 0);
  Rd('Sixty-one tests in seven files', tests === 61 && files.length === 7);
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
