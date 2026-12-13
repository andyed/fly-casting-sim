// Every cast the repo has had, by a permanent version id.
//
// Ids are never reused or renumbered. `cast-<n>-<slug>` is a cast of the sim
// as shipped, numbered in the order it was made; `whatif-<n>-<slug>` is a
// stroke searched under other physics than the sim ships, kept to show what
// the physics would allow. A new stroke gets the next number; an old entry is
// never edited to mean something else, only marked superseded.
//
// Status: exactly one entry is 'standard' (what standardCast plays wherever
// its presets reach: src/standard.js STANDARD_PLAN says which version plays at
// each length); 'superseded' was the standard or the only cast once;
// 'candidate' is a shipped-physics cast that is not the standard; 'what-if'
// needs the physics beside it and is never a default.
//
// scripts/casts.mjs draws every entry at every length it covers and writes
// its measures to casts/; tests/casts.test.js fails when this file, those
// files and the code drift apart.
import { casterCast, REFERENCE_V1, REFERENCE_HIGH_BACK, REFERENCE_LEVEL, REFERENCE_LEVEL_RUNNING, REFERENCE_LEVEL_CONTINUOUS, REFERENCE_HIGH_BACK_CONTINUOUS, WHATIF_LOW_LINE_DRAG, WHATIF_LOW_DRAG_LOW_DAMPING } from './caster.js?v=53ea2fbde2';
import { presetOptions, oldCast } from './standard.js?v=6aae2e4c24';

export const CASTS = [
  {
    id: 'cast-0-scripted',
    aliases: ['old'],
    name: 'The scripted overhead cast',
    fn: 'overheadCast', file: 'src/stroke.js', preset: null, presets: null,
    lengths: [6, 7.5, 9, 10.5, 12],
    physics: {},
    status: 'superseded',
    introduced: { date: '2026-12-04', commit: '0e963c8' },
    why: 'The first cast: five keyframed moves, enough to get a loop out and write the essay.',
    wrong: 'Its forward stroke starts on a back cast a third unrolled, the fly leg drops about 90 cm below the rod leg, and only the pause changes with line length.',
  },
  {
    id: 'cast-1-clean-loop',
    aliases: ['v1'],
    name: 'First searched cast: a clean forward loop',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_V1', presets: REFERENCE_V1,
    lengths: [6, 7.5, 9, 10.5, 12],
    physics: {},
    status: 'superseded',
    introduced: { date: '2026-12-04', commit: '812f19a' },
    why: 'Searched for a forward cast with no tail, a straight tip path and a line that lays out; it was the standard cast from 76d98aa.',
    wrong: 'Nothing in its score looked at the back cast, which sags through a 1.2 s pause until the fly touches the water behind the caster on 6 of 15 strokes.',
  },
  {
    id: 'cast-2-high-back',
    aliases: [],
    name: 'Back cast kept up by throwing it high',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_HIGH_BACK', presets: REFERENCE_HIGH_BACK,
    lengths: [6, 6.75, 7.5, 9, 10.5, 12],
    physics: {},
    status: 'candidate',
    introduced: { date: '2026-12-04', commit: '6b67cce' },
    why: 'Searched again with the back cast in the score: at least 2 m of clearance behind the caster, less sink, published half-cycle time.',
    wrong: 'It gets its clearance with a steeple cast: the back cast goes 24° up, the fly turns over 9 m high and the forward cast is thrown down at the water.',
  },
  {
    id: 'cast-3-level',
    aliases: ['level'],
    name: 'Level back cast',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_LEVEL', presets: REFERENCE_LEVEL,
    lengths: Object.keys(REFERENCE_LEVEL).map(Number).sort((a, b) => a - b),
    physics: {},
    status: 'superseded',
    introduced: { date: '2026-12-04', commit: 'ff7f7d1' },
    why: 'Searched with the trajectory held to an overhead cast: back cast between level and 20° up, forward cast in line with it, nothing behind the caster under 1 m.',
    wrong: 'The fly leg still sags to little more than 1 m behind the caster on its way through, and the tip path dips several centimetres. At 7.5 and 8.25 m the leader fails to turn over on some of the fifteen strokes.',
  },
  {
    id: 'cast-4-level',
    aliases: [],
    name: 'Level back cast, searched with the running line',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_LEVEL_RUNNING', presets: REFERENCE_LEVEL_RUNNING,
    lengths: Object.keys(REFERENCE_LEVEL_RUNNING).map(Number).sort((a, b) => a - b),
    physics: {},
    status: 'superseded',
    introduced: { date: '2026-12-05', commit: '7474a5d' },
    why: 'The level search with the line threaded through the guides: strokes at 6.75 and 7.5 m that turn the leader over on all fifteen strokes, with cast-3-level\'s own strokes at 6, 9 and 10.5 m.',
    wrong: 'Off the plain stroke the fly leg drops as much as 17 cm below the rod leg at 7.5 and 8.25 m, and at 6 m the line lands 0.85 to 0.87 straight. Between the lift and the back stroke the rod\'s rotation falls from 131 to 31°/s at 9 m before it builds again.',
  },
  {
    id: 'cast-5-level',
    aliases: [],
    name: 'Level back cast with a continuous pickup',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_LEVEL_CONTINUOUS', presets: REFERENCE_LEVEL_CONTINUOUS,
    lengths: Object.keys(REFERENCE_LEVEL_CONTINUOUS).map(Number).sort((a, b) => a - b),
    physics: {},
    status: 'standard',
    introduced: { date: '2026-12-05', commit: '59cd968' },
    why: 'The level cast with the pickup as one motion: the rod keeps turning at the rate the lift ended on until the back stroke\'s own turn-over reaches that rate, then finishes at the back stop. Searched with that rule in place at nine lengths from 5.25 to 10.5 m; the 9 m stroke keeps cast-4-level\'s forward stroke.',
    wrong: 'The fly leg comes through as low as 1.0 m behind the caster at 9 m and beyond, the tip path dips up to 10 cm in the power stroke at 9 m, and at 6 m and under the line lands 0.85 to 0.87 straight.',
  },
  {
    id: 'cast-6-high-back',
    aliases: [],
    name: 'High back cast with a continuous pickup',
    fn: 'casterCast', file: 'src/caster.js', preset: 'REFERENCE_HIGH_BACK_CONTINUOUS', presets: REFERENCE_HIGH_BACK_CONTINUOUS,
    lengths: [10.5, 12],
    physics: {},
    status: 'candidate',
    introduced: { date: '2026-12-05', commit: '3a3413f' },
    why: 'The high back cast with the pickup as one motion, for the lengths past 10.5 m where the standard cast plays it: strokes at 10.5 and 12 m.',
    wrong: 'At 12 m the tip\'s speed falls back 0.4 m/s in the pickup, and on its weakest stroke the back cast is 0.87 unrolled when the power comes on.',
  },
  {
    id: 'whatif-1-low-line-drag',
    aliases: [],
    name: 'What if the line slid through the air more easily',
    fn: 'casterCast', file: 'src/caster.js', preset: 'WHATIF_LOW_LINE_DRAG', presets: WHATIF_LOW_LINE_DRAG,
    lengths: [9],
    physics: { ct: 0.005 },
    status: 'what-if',
    introduced: { date: '2026-12-04', commit: 'ff7f7d1' },
    why: 'The level search with the line\'s tangential drag at a quarter of the shipped guess, the one setting that speeds the back cast\'s unroll.',
    wrong: 'It is not the shipped sim, and its tip is still slower at rod-straight (19 m/s) than measured casts (22 to 26).',
  },
  {
    id: 'whatif-2-low-drag-low-damping',
    aliases: [],
    name: 'What if the line slid more easily and the rod rang longer',
    fn: 'casterCast', file: 'src/caster.js', preset: 'WHATIF_LOW_DRAG_LOW_DAMPING', presets: WHATIF_LOW_DRAG_LOW_DAMPING,
    lengths: [9],
    physics: { ct: 0.005, rodDamping: 0.002 },
    status: 'what-if',
    introduced: { date: '2026-12-04', commit: 'ff7f7d1' },
    why: 'The same search with rod damping cut as well, the pair a convergence study found brings tip speed into the published range.',
    wrong: 'No clean cast was found: the back cast is three-quarters unrolled when the power comes on and the loop tails 7 to 28 cm.',
  },
];

export const STANDARD_ID = CASTS.find((c) => c.status === 'standard').id;
export const castById = (id) => CASTS.find((c) => c.id === id || c.aliases.includes(id)) ?? null;

// casterCast options for a version at a length of line (interpolated between
// its presets, the nearest one beyond them), or null for the scripted cast.
export function castOptions(id, lineOut = 9, family = {}) {
  const c = castById(id);
  if (!c) throw new Error(`no cast ${id}`);
  return c.presets ? presetOptions(c.presets, lineOut, family) : null;
}

// One cast of a version, in standardCast's shape: { at, end, keys, start, stops, id }.
export function buildCast(id, t0, hand, { lineOut = 9, power = 1, pauseAdd = 0, from = 'pickup' } = {}) {
  const c = castById(id);
  const o = castOptions(id, lineOut, { power, pauseAdd });
  if (o) return { ...casterCast(t0, hand, { ...o, from }), kind: 'reference', id: c.id };
  return { ...oldCast(t0, hand, { lineOut, power, pauseAdd }), id: c.id };
}

// The pose the hand holds before a version's cast: lay the rig out from it.
export const castStart = (id, hand, lineOut = 9, { from = 'pickup' } = {}) => buildCast(id, 0, hand, { lineOut, from }).start;
