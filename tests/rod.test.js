import test from 'node:test';
import assert from 'node:assert/strict';
import { bench, MEASURED, AS_CAST } from '../scripts/rod-bench.mjs';

// The `ekander` rod against the measured 9 ft 5-weight it was fitted to
// (willmanco.se, "Verification fly rod"), at the sim's own solver settings.
// Loose bounds: this guards against drift, not the fit's last percent.
test('ekander rod: tip drops, section drops and first mode stay near the measured rod', () => {
  const b = bench({ rod: 'ekander' }, AS_CAST);
  b.loads.forEach((l, i) => {
    const m = MEASURED.loads[i];
    assert.ok(Math.abs(l.mm / m.mm - 1) < 0.05, `${m.g} g: ${l.mm.toFixed(0)} mm vs ${m.mm}`);
  });
  b.sections.forEach((s) => assert.ok(Math.abs(s.model / s.mm - 1) < 0.12, `section ${s.len} m: ${s.model.toFixed(1)} mm vs ${s.mm}`));
  assert.ok(Math.abs(b.hz / MEASURED.hz - 1) < 0.04, `first mode ${b.hz.toFixed(2)} Hz vs ${MEASURED.hz}`);
});

// The original rod keeps its numbers (the essay's figures come from it), and
// the bench records how far it sits from the measured rod.
test('tube rod: unchanged, and much stiffer at the tip than the measured rod', () => {
  const b = bench({}, { ...AS_CAST, sections: false });
  assert.ok(Math.abs(b.loads[0].mm - 119) < 6, `25 g drop ${b.loads[0].mm.toFixed(0)} mm (was 119)`);
  assert.ok(b.loads[0].mm < MEASURED.loads[0].mm / 2);
});
