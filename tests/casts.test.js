// The cast registry (src/casts.js), the generated record in casts/
// (scripts/casts.mjs) and the code must agree. Regenerate casts/ with
// `node scripts/casts.mjs` after changing a cast, the measures or the figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CASTS, STANDARD_ID, buildCast, castById, castOptions } from '../src/casts.js';
import { standardCast, standardVersion, STANDARD_PLAN } from '../src/standard.js';
import { runCaster } from '../src/caster-run.js';
import { renderOne, sha256, platformTag, MEASURES, EVENTS, inPublished, contrast, PALETTE } from '../scripts/casts.mjs';
import { INK, PAPER, WATER } from '../scripts/strobe.mjs';

const at = (p) => new URL(`../casts/${p}`, import.meta.url);
const manifest = JSON.parse(readFileSync(at('casts.json'), 'utf8'));
const STATUSES = ['standard', 'superseded', 'candidate', 'what-if'];

test('registry: permanent ids in the stated scheme, one standard, and the manifest lists the same entries', () => {
  const ids = CASTS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const c of CASTS) {
    assert.match(c.id, /^(cast|whatif)-\d+-[a-z0-9-]+$/, c.id);
    assert.ok(STATUSES.includes(c.status), `${c.id}: status ${c.status}`);
    assert.equal(c.id.startsWith('whatif-'), c.status === 'what-if', `${c.id}: what-if ids and status go together`);
    assert.equal(Object.keys(c.physics).length > 0, c.status === 'what-if', `${c.id}: only a what-if changes the physics`);
    for (const k of ['name', 'fn', 'file', 'why', 'wrong']) assert.ok(typeof c[k] === 'string' && c[k].length > 0, `${c.id}.${k}`);
    assert.match(c.introduced.date, /^\d{4}-\d\d-\d\d$/);
    assert.match(c.introduced.commit, /^[0-9a-f]{7,40}$/);
    assert.ok(c.lengths.length > 0);
    for (const a of c.aliases) assert.equal(castById(a).id, c.id);
  }
  // Numbers run in order with no gaps, so a new cast can only take the next one.
  for (const kind of ['cast', 'whatif']) {
    const ns = ids.filter((i) => i.startsWith(`${kind}-`)).map((i) => Number(i.split('-')[1]));
    assert.deepEqual(ns, ns.map((_, i) => (kind === 'cast' ? i : i + 1)), `${kind} numbers`);
  }
  assert.equal(CASTS.filter((c) => c.status === 'standard').length, 1, 'exactly one standard');
  assert.deepEqual(manifest.casts.map((c) => c.id), ids);
  manifest.casts.forEach((m, i) => {
    const c = CASTS[i];
    for (const k of ['name', 'fn', 'file', 'preset', 'status', 'why', 'wrong']) assert.equal(m[k], c[k], `${c.id}.${k} in casts/casts.json`);
    assert.deepEqual(m.lengths, c.lengths, `${c.id} lengths`);
    assert.deepEqual(m.physics, c.physics, `${c.id} physics`);
    assert.deepEqual(m.introduced, c.introduced);
  });
});

test('the standard entry is what standardCast plays, and every row of its plan is a registered cast', () => {
  const hand = { x: 0, y: 1.3 };
  assert.deepEqual(manifest.standardPlan.map((r) => r.id), STANDARD_PLAN.map((r) => r.id));
  for (const row of STANDARD_PLAN) assert.ok(castById(row.id), `${row.id} is registered`);
  assert.ok(STANDARD_PLAN.some((r) => r.id === STANDARD_ID));
  const std = castById(STANDARD_ID);
  let played = 0;
  for (const L of [3, 5, 6, 6.75, 7.5, 8.25, 9, 9.75, 10.5, 11.25, 12, 15, 18]) {
    const id = standardVersion(L);
    const a = standardCast(1, hand, { lineOut: L, power: 1.08, pauseAdd: -0.08 });
    const b = buildCast(id, 1, hand, { lineOut: L, power: 1.08, pauseAdd: -0.08 });
    assert.equal(a.id, id);
    assert.equal(a.end, b.end, `${L} m`);
    for (let t = 0.9; t < a.end + 0.2; t += 0.017) assert.deepEqual(a.at(t), b.at(t), `${L} m at ${t.toFixed(2)} s`);
    if (id === STANDARD_ID) played++;
  }
  for (const L of std.lengths) assert.equal(castOptions(STANDARD_ID, L).lineOut, L);
  assert.equal(standardVersion(9), STANDARD_ID, 'the standard version plays at 9 m');
  assert.ok(played >= 3, `the standard version plays at ${played} of the lengths tried`);
});

test('every registered cast has its figure and record at every length it covers', () => {
  for (const m of manifest.casts) {
    assert.deepEqual(m.files.map((f) => f.lineOut), m.lengths, m.id);
    for (const f of m.files) {
      assert.ok(existsSync(at(f.svg)), f.svg);
      const rec = JSON.parse(readFileSync(at(f.json), 'utf8'));
      assert.equal(rec.id, m.id);
      assert.equal(rec.lineOut, f.lineOut);
      assert.equal(rec.status, m.status);
      assert.equal(rec.generated.commit, manifest.generated.commit, `${f.json} was generated with the rest`);
      for (const [k] of MEASURES) assert.ok(k in rec.measures, `${f.json}: ${k}`);
      for (const [k, , , , published] of EVENTS) {
        const e = rec.events[k];
        assert.ok(e, `${f.json}: ${k}`);
        if (e.mean != null) assert.equal(e.verdict, inPublished(e.mean, published) ? 'inside' : 'outside', `${f.json} ${k} verdict`);
      }
      const svg = readFileSync(at(f.svg), 'utf8');
      assert.ok(svg.includes(`Version ${m.id} · status: ${m.status} · drawn by code at commit ${manifest.generated.commit}`), `${f.svg} header`);
    }
  }
  const page = readFileSync(at('index.html'), 'utf8');
  for (const m of manifest.casts) assert.ok(page.includes(`id="${m.id}"`) && page.includes(`../?cast=${m.id}`), `page has ${m.id}`);
});

// Redrawing reproduces the committed record. Numbers: each plain-stroke
// measure within 0.02 plus 2% of the committed value (another machine rounds
// some arithmetic differently, and a cast amplifies that a little). Figures:
// byte for byte, by the hash in the manifest, on the platform that generated
// them; elsewhere the header and size are checked instead.
test('regenerating every figure and record reproduces what is committed', () => {
  const same = platformTag() === manifest.generated.platform;
  for (const m of manifest.casts) for (const f of m.files) {
    const got = renderOne(m.id, f.lineOut, manifest.generated.commit);
    const rec = JSON.parse(readFileSync(at(f.json), 'utf8'));
    for (const [k] of [...MEASURES, ...EVENTS]) {
      const a = got.plain[k];
      const b = (rec.measures[k] ?? rec.events[k]).plain;
      if (a == null || b == null) { assert.equal(a, b, `${f.json} ${k}`); continue; }
      assert.ok(Math.abs(a - b) <= 0.02 + 0.02 * Math.abs(b), `${f.json} ${k}: ${a} now, ${b} committed`);
    }
    if (same) assert.equal(sha256(got.svg), f.svgSha256, `${f.svg} is not what the code draws now`);
    else assert.ok(Math.abs(got.svg.length - readFileSync(at(f.svg), 'utf8').length) < 0.05 * got.svg.length, `${f.svg} size`);
  }
});

test('figures and page are legible: text at least 14 px and at least 8:1 on its background', () => {
  assert.ok(contrast(INK, PAPER) >= 8, `ink on paper ${contrast(INK, PAPER).toFixed(1)}:1`);
  assert.ok(contrast(INK, WATER) >= 8, `ink on the water band ${contrast(INK, WATER).toFixed(1)}:1`);
  for (const m of manifest.casts) for (const f of m.files) {
    const svg = readFileSync(at(f.svg), 'utf8');
    const texts = svg.match(/<text [^>]*>/g) ?? [];
    assert.ok(texts.length > 10, f.svg);
    for (const t of texts) {
      assert.ok(Number(/font-size="([\d.]+)"/.exec(t)[1]) >= 14, `${f.svg}: ${t}`);
      assert.equal(/fill="(#[0-9a-f]{6})"/.exec(t)[1], INK, `${f.svg}: text is ink, never the colour ramp`);
    }
  }
  for (const fg of ['cream', 'muted', 'accent']) for (const bg of ['bg', 'raised']) {
    assert.ok(contrast(PALETTE[fg], PALETTE[bg]) >= 8, `${fg} on ${bg}: ${contrast(PALETTE[fg], PALETTE[bg]).toFixed(1)}:1`);
  }
  const page = readFileSync(at('index.html'), 'utf8');
  assert.match(page, /font: 500 17px/);
  assert.ok(!/font-size:\s*(0\.[0-8]\d*rem|1[0-5]px)/.test(page), 'no text under 16 px');
});

// The first searched cast keeps the guard it had as the standard cast.
test('cast-1-clean-loop is as it was: a clean forward loop at 7.5 and 10.5 m', () => {
  for (const L of [7.5, 10.5]) {
    const m = runCaster(castOptions('cast-1-clean-loop', L));
    assert.ok(m.backUnrollAtPower >= 0.95, `${L} m: back cast ${m.backUnrollAtPower.toFixed(2)} unrolled`);
    assert.ok(m.tailEarlyCm < 5, `${L} m: tail ${m.tailEarlyCm.toFixed(1)} cm`);
    assert.ok(m.tipDipCm < 9 && m.loopCm < 115, `${L} m: dip ${m.tipDipCm.toFixed(1)} cm, loop ${m.loopCm.toFixed(0)} cm`);
    assert.ok(m.layout >= 0.9 && m.leaderLayout >= 0.75, `${L} m: laid out ${m.layout.toFixed(2)}`);
  }
});
