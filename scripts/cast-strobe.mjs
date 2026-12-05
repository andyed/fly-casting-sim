// Draw one stroke as a strobe figure in SVG (the design in scripts/strobe.mjs).
// For the registered casts use scripts/casts.mjs, which writes casts/.
//   node scripts/cast-strobe.mjs --cast=cast-3-level --line=9 --out=cast.svg [--title="..."]
//   node scripts/cast-strobe.mjs --stroke=@stroke.json --line=9 [--rig=@options.json] --out=cast.svg
import { readFileSync, writeFileSync } from 'node:fs';
import { casterCast } from '../src/caster.js';
import { CASTS, castById, buildCast, STANDARD_ID } from '../src/casts.js';
import { runBuilt } from '../src/caster-run.js';
import { strobeSvg } from './strobe.mjs';

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const json = (v) => (v == null ? null : JSON.parse(v.startsWith('@') ? readFileSync(v.slice(1), 'utf8') : v));
const L = Number(arg('line', 9));
const stroke = json(arg('stroke', null));
const entry = stroke ? null : castById(arg('cast', STANDARD_ID));
if (!stroke && !entry) throw new Error(`no such cast; have ${CASTS.map((c) => c.id).join(', ')}`);
const rigOpts = json(arg('rig', null)) ?? entry?.physics ?? {};
const build = stroke
  ? (t0, hand, lineOut) => casterCast(t0, hand, { scaling: 'none', ...stroke, lineOut: lineOut ?? L })
  : (t0, hand, lineOut) => buildCast(entry.id, t0, hand, { lineOut: lineOut ?? L });
const run = runBuilt(build, { lineOut: L, rig: rigOpts, record: true });
const out = arg('out', 'cast-strobe.svg');
const title = arg('title', stroke ? `searched stroke, ${L} m of line` : `${entry.id}: ${entry.name}, ${L} m`);
writeFileSync(out, strobeSvg(run, { title, L, rigOpts }));
console.log(`${out}: ${title}`);
