// A longer pull with later rotation: does it raise the rod tip's speed just
// before the stop? Hand travel x rotation delay on the forward stroke, at 9
// and 12 m, about the reference cast (src/caster.js REFERENCE).
//   Pass A: arc and the forward stroke's time held fixed.
//   Pass B: peak rod load held fixed (the stroke's power is solved for, cell
//           by cell, to match the reference stroke's load).
// The back cast is the reference's in every cell (its time is pinned), the
// human limits are off so nothing stretches a stroke's time, and each cell is
// the mean of the 3 x 3 family (power x0.85..1.15, pause +-0.08 s).
//   node scripts/caster-pull.mjs [--jobs=N] [--lines=9,12] [--json]
import { makePool, FAMILY, withFamily, stats, defaultJobs } from './caster-pool.mjs';
import { casterCast, REFERENCE_V1 as REFERENCE } from '../src/caster.js';

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const LINES = arg('lines', '9,12').split(',').map(Number);
const TRAVEL = [0.2, 0.3, 0.45, 0.6, 0.75];
const DELAY = [0, 0.1, 0.2, 0.35, 0.5];
const KEYS = ['tipSpeed', 'tipSpeedAt', 'tipSpeedPreStop', 'peakFly', 'loadCm', 'tipDipCm', 'tipDipWholeCm', 'domeCm', 'loopCm', 'tailEarlyCm', 'layout', 'fwdTime', 'rotPeak'];
const pool = makePool(Number(arg('jobs', defaultJobs())));
const out = {};

for (const L of LINES) {
  const base = { ...(REFERENCE[L] ?? {}), lineOut: L, scaling: 'none', limits: null };
  const ref = casterCast(0, { x: 0, y: 1.3 }, base);
  const pinned = { ...base, backTime: ref.stroke.backTime };
  const cells = [];
  for (const travel of TRAVEL) for (const rotationDelay of DELAY) cells.push({ travel, rotationDelay });
  const family = async (list) => {
    const rows = await pool.all(list.flatMap((o) => FAMILY.map((f) => withFamily(o, f))));
    return list.map((_, i) => stats(rows.slice(i * FAMILY.length, (i + 1) * FAMILY.length), KEYS));
  };
  // Pass A: the forward stroke takes the reference's time whatever the cell.
  // (The family's power then moves only the pause's partner, so here the
  // family is three pauses, each run three times over: the spread is pause.)
  const A = await family(cells.map((c) => ({ ...pinned, ...c, fwdTime: ref.stroke.fwdTime })));
  // Pass B: solve each cell's power for the reference's rod load.
  const target = (await pool.run(pinned)).loadCm;
  let lo = cells.map(() => 0.1);
  let hi = cells.map(() => 4);
  for (let it = 0; it < 9; it++) {
    const mid = cells.map((_, i) => Math.sqrt(lo[i] * hi[i]));
    const res = await pool.all(cells.map((c, i) => ({ ...pinned, ...c, power: mid[i] })));
    res.forEach((r, i) => { if (r.loadCm > target) hi[i] = mid[i]; else lo[i] = mid[i]; });
  }
  const power = cells.map((_, i) => Math.sqrt(lo[i] * hi[i]));
  const B = await family(cells.map((c, i) => ({ ...pinned, ...c, power: power[i] })));
  out[L] = { base: REFERENCE[L] ?? 'defaults', refFwdTime: ref.stroke.fwdTime, targetLoadCm: target, cells: cells.map((c, i) => ({ ...c, A: A[i], B: { power: power[i], ...B[i] } })) };
}
await pool.close();

if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else {
  const f = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const table = (L, pass, key, d, label, spread = false) => {
    console.log(`  ${label}`);
    console.log('    travel\\delay ' + DELAY.map((x) => String(x).padStart(spread ? 18 : 8)).join(''));
    for (const t of TRAVEL) {
      console.log('    ' + `${t} m`.padEnd(13) + DELAY.map((dl) => {
        const c = out[L].cells.find((q) => q.travel === t && q.rotationDelay === dl)[pass];
        const s = key === 'power' ? { mean: c.power } : c[key];
        return (spread ? `${f(s.mean, d)} (${f(s.min, d)}..${f(s.max, d)})` : f(s.mean, d)).padStart(spread ? 18 : 8);
      }).join(''));
    }
  };
  for (const L of LINES) {
    for (const [pass, title] of [['A', `arc and stroke time fixed (${f(out[L].refFwdTime, 3)} s)`], ['B', `rod load fixed (${f(out[L].targetLoadCm, 0)} cm)`]]) {
      console.log(`\n=== ${L} m, ${title} ===`);
      if (pass === 'B') table(L, pass, 'power', 2, 'power solved for');
      table(L, pass, 'tipSpeedPreStop', 1, 'tip speed, peak in the 50 ms before the stop, m/s (family min..max)', true);
      table(L, pass, 'tipSpeed', 1, 'tip speed, peak, m/s');
      table(L, pass, 'tipSpeedAt', 3, 'when the peak comes, s after the stop (negative: before)');
      table(L, pass, 'peakFly', 1, 'fly peak speed, m/s');
      table(L, pass, 'loadCm', 0, 'rod load, cm');
      table(L, pass, 'tipDipCm', 1, 'tip-path dip in the power stroke, cm (family min..max)', true);
      table(L, pass, 'tipDipWholeCm', 1, 'tip-path dip, whole forward stroke, cm');
      table(L, pass, 'loopCm', 0, 'loop, cm');
      table(L, pass, 'tailEarlyCm', 0, 'tail drop, cm');
      table(L, pass, 'layout', 2, 'layout');
    }
  }
}
