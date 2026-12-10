// The measured-cast fixture: Løvoll and Borger's Cast #1 as read from the
// PDF's vector figures (scripts/truth-lovoll-borger.mjs). The figures and the
// article's Table 1 are two readings of one cast, so the events read from the
// curves must fall on the table's times. That is the fixture's own check; it
// says nothing about the sim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const F = JSON.parse(readFileSync(new URL('../truth/lovoll-borger-2006-cast-1.json', import.meta.url), 'utf8'));
const argmax = (s, f = (p) => p[1]) => s.reduce((m, p) => (f(p) > f(m) ? p : m));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}, tolerance ${tol}`);

test('the curves are sampled at the film\'s 500 frames a second', () => {
  for (const s of [F.figure1.buttAngleDeg, F.figure1.chordM, F.figure2.tipSpeedMS]) {
    assert.ok(s.length > 200);
    // A few vertices are missing from the drawing (4 or 5 a curve), leaving 4 ms gaps.
    let gaps = 0;
    for (let i = 1; i < s.length; i++) {
      const d = s[i][0] - s[i - 1][0];
      if (Math.abs(d - 0.004) < 0.0003) gaps++;
      else near(d, 0.002, 0.0003, 'sample step');
    }
    assert.ok(gaps <= 6, `${gaps} gaps of 4 ms`);
  }
});

test('events read from the figures fall on Table 1\'s times', () => {
  near(argmax(F.figure1.angularVelocityDegS)[0], F.table.MAV.t, 0.004, 'peak rotation rate');
  near(argmax(F.figure1.chordM, (p) => -p[1])[0], F.table.MCL.t, 0.002, 'minimum chord');
  const after = F.figure1.chordM.filter((p) => p[0] > 0.02 && p[0] < 0.1);
  near(argmax(after, (p) => -p[1])[0], F.table.MCF.t, 0.002, 'maximum counterflex');
  // "maximum tip speed appears to occur 0.01 to 0.02 second prior to RSP"
  const peak = argmax(F.figure2.tipSpeedMS);
  assert.ok(peak[0] <= -0.008 && peak[0] >= -0.022, `tip speed peaks at ${peak[0]} s`);
});

test('the figure\'s tip speed rounds to the table\'s before RSP', () => {
  const at = (t) => F.figure2.tipSpeedMS.reduce((m, p) => (Math.abs(p[0] - t) < Math.abs(m[0] - t) ? p : m))[1];
  for (const k of ['MAV', 'MCL', 'MAV/2', 'MCF']) near(at(F.table[k].t), F.table[k].tip, 0.6, `tip speed at ${k}`);
  // At RSP the two disagree in the source: the table says 24 m/s, the figure reads under 22.
  assert.ok(at(0) < 22.5 && F.table.RSP.tip === 24);
});

test('the plotted rotation rate is the slope of the plotted angle', () => {
  assert.ok(Math.abs(F.reading.angleSlopeVsPlottedVelocity.meanDegS) < 1);
  assert.ok(F.reading.angleSlopeVsPlottedVelocity.rmsDegS < 10);
});
