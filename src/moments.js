// Key moments of a cast, found while it runs.
//
// A cast here is one back cast and one forward cast, however the rod is being
// driven (the demo's script, the stroke keys, a drag). The detector only reads
// the rig: `sample(t, hand, rig)` is called from inside the hand callback the
// solver already makes (as src/caster-run.js reads its 480 Hz tip path), and
// `step(rig)` after every 1/60 s sim step. Neither writes to the rig, so the
// physics is the same with or without it.
//
// The definitions are caster-run.js's wherever it has one, restated so they
// need no knowledge of the script:
//
//   backStart  the back stroke's power comes on: the butt's rotation reaches
//              half its peak rate (caster-run's power-on, for the back stroke),
//              so a lift before the stroke is not counted
//   backStop   that rotation has fallen to a tenth of its peak
//   straight   the first frame the fly is the farthest thing back (caster-run's
//              back-cast turnover). If the forward cast gets to rod-straight
//              first, the frame where the back cast was most unrolled instead,
//              with that share as `value`
//   fwdStart   the forward rotation first exceeds 2% of its peak
//   peakRot    the butt's forward rotation rate at its maximum (MAV)
//   bend       minimum chord from hand to rod tip, up to rod-straight (MCL)
//   rsp        the tip crosses the butt's line after the rod's deepest
//              deflection (RSP). All times are shown against this one
//   counter    the tip farthest ahead of the butt's line in the 0.35 s after
//              rod-straight (MCF)
//   loop       the first frame after rod-straight the loop finder
//              (rodline.js findLoop) has a loop
//   mid        the loop front is half way along the line
//   turnover   the first frame the fly is the farthest thing forward, in the air
//   touchdown  the fly reaches the water after being 15 cm clear of it
//
// Some of these are only known a moment later (a peak is a peak once the rate
// has fallen). The event still carries the instant it happened; the caller
// keeps a short history of states to draw it from.
//
// A stroke is a rotation of the butt whose rate peaks above STROKE (200°/s):
// slower than that is a lift, a drift or lowering the rod, and starts nothing.
// A rod that never loads (the tip never trails the butt's line by LOAD) has
// no rod-straight, so no bend, rod-straight or counterflex is reported; a line
// that never makes a loop reports no loop moments. Nothing is guessed.
import { findLoop } from './rodline.js?v=81abe73c75';

export const MOMENTS = {
  backStart: { label: 'Back cast starts', frame: 'rod' },
  backStop: { label: 'Back stop', frame: 'rod' },
  straight: { label: 'Straight behind', frame: 'line' },
  fwdStart: { label: 'Forward starts', frame: 'rod' },
  peakRot: { label: 'Peak rotation', frame: 'rod' },
  bend: { label: 'Deepest bend', frame: 'rod' },
  rsp: { label: 'Rod straight', frame: 'rod' },
  counter: { label: 'Counterflex', frame: 'rod' },
  loop: { label: 'Loop forms', frame: 'line' },
  mid: { label: 'Mid-flight', frame: 'line' },
  turnover: { label: 'Turnover', frame: 'line' },
  touchdown: { label: 'Touchdown', frame: 'line' },
};

const HZ = 480; // rate, deflection and chord are sampled this often
const ON = 0.3; // rad/s: a rotation faster than this is a movement
const STROKE = 3.5; // rad/s: a movement that peaks above this is a casting stroke
const LOAD = 0.05; // m the tip must trail the butt's line for the rod to count as loaded
const COUNTER_S = 0.35; // s after rod-straight searched for counterflex (as caster-run.js)
const FLY_UP = 0.15; // m: the fly is in the air above this (as main.js)
const FLIGHT_S = 8; // s after rod-straight a cast is given to land

// How far the back cast has unrolled: the share of the line between the tip
// and the node farthest behind (as src/caster-run.js backUnroll).
export function backUnroll(r) {
  const { tip, n, x, segLen } = r;
  let front = tip;
  for (let i = tip + 1; i < n; i++) if (x[i] < x[front]) front = i;
  let s = 0, total = 0;
  for (let k = tip; k < n - 1; k++) { if (k < front) s += segLen[k]; total += segLen[k]; }
  return total > 0 ? s / total : 0;
}

// The forward loop's front (the line node farthest forward) and how far along
// the line it is, with measure.js loopGeometry's test for a loop in the air.
export function fwdLoop(r) {
  const { tip, n, x, y, segLen } = r;
  let front = tip + 1;
  for (let i = tip + 2; i < n; i++) if (x[i] > x[front]) front = i;
  let s = 0, total = 0;
  for (let k = tip; k < n - 1; k++) { if (k < front) s += segLen[k]; total += segLen[k]; }
  const ahead = x[front] >= x[tip] + 0.3;
  return {
    front,
    progress: total > 0 ? s / total : 0,
    loop: ahead && front >= tip + 3 && front <= n - 3 && y[front] >= 0.2,
    turned: ahead && front === n - 1 && y[n - 1] > 0.05,
  };
}

export function makeMoments() {
  let lastT, lastA, nextT; // the previous 480 Hz sample
  let mv; // the rotation in progress: { dir, ts, ws, peak, tPeak, half, ... }
  let phase; // 'idle' | 'pause' | 'fwd' | 'flight' | 'done'
  let cast = null; // { seq, t: { id: time } }
  let seq = 0;
  let queue = [];
  let flyUp, touched;
  let uMax, tUMax; // the back cast's closest approach to straight
  let fwd; // the forward stroke of this cast, once its peak is known
  let cMax, tCMax; // counterflex so far
  let flightFrom;

  function reset() {
    lastT = undefined;
    nextT = -Infinity;
    mv = null;
    phase = 'idle';
    queue = [];
    flyUp = false;
    touched = false;
    fwd = null;
  }
  reset();

  function emit(id, t, value) {
    if (!cast || cast.t[id] !== undefined || !Number.isFinite(t)) return;
    cast.t[id] = t;
    queue.push(value === undefined ? { id, t, cast: cast.seq } : { id, t, value, cast: cast.seq });
  }

  // When a rotation's rate last rose through `frac` of its peak, before the peak.
  function riseStart(m, frac) {
    let i = m.iPeak;
    while (i > 0 && m.ws[i - 1] >= frac * m.peak) i--;
    return m.ts[i];
  }

  function endMove(tEnd) {
    const m = mv;
    mv = null;
    if (m.peak < STROKE) return;
    if (m.dir > 0) emit('backStop', tEnd);
    else if (fwd && fwd.m === m) fwd.tEnd = tEnd;
  }

  function closeBack() {
    if (cast.t.straight === undefined && uMax > 0.2) emit('straight', tUMax, uMax);
  }

  function sample(t, hp, rig) {
    if (t < nextT) return;
    if (lastT !== undefined && t - lastT > 1e-6) {
      const w = (hp.a - lastA) / (t - lastT);
      // A jump in the hand (a new script taking over) is not a rotation.
      if (Math.abs(w) < 80) rate((t + lastT) / 2, w, t);
      else mv = null;
    }
    lastT = t;
    lastA = hp.a;
    nextT = t + 1 / HZ - 1e-9;
    if (phase !== 'pause' && phase !== 'fwd' && !(phase === 'flight' && fwd && fwd.tRsp != null && !fwd.counterDone)) return;
    // Rod load, as caster-run.js: the tip's offset across the butt's line
    // (+ when it trails a forward stroke) and the chord from hand to tip.
    const { tip, x, y } = rig;
    const defl = Math.cos(hp.a) * (y[tip] - hp.y) - Math.sin(hp.a) * (x[tip] - hp.x);
    if (mv && mv.dir < 0) {
      const chord = Math.hypot(x[tip] - hp.x, y[tip] - hp.y);
      if (defl > mv.load) { mv.load = defl; mv.tLoad = t; }
      if (chord < mv.chord) { mv.chord = chord; mv.tChord = t; }
    }
    if (phase === 'pause') return;
    const f = fwd;
    if (f.tRsp === undefined) {
      if (f.m === mv) { f.load = mv.load; f.tLoad = mv.tLoad; f.chord = mv.chord; f.tChord = mv.tChord; }
      if (defl <= 0 && f.load >= LOAD && t > f.tLoad) {
        f.tRsp = t;
        emit('bend', f.tChord);
        emit('rsp', t);
        closeBack();
        cMax = 0;
        tCMax = NaN;
        flightFrom = t;
      } else if (f.tEnd !== undefined && t > f.tEnd + 0.25) {
        // The stroke is over and the rod never came through straight.
        f.tRsp = null;
        closeBack();
        flightFrom = t;
      }
    } else if (f.tRsp !== null && !f.counterDone) {
      if (-defl > cMax) { cMax = -defl; tCMax = t; }
      if (t > f.tRsp + COUNTER_S || (cMax > 0.01 && defl >= 0)) {
        f.counterDone = true;
        if (cMax > 0.01) emit('counter', tCMax, cMax);
      }
    }
  }

  function rate(tm, w, t) {
    const dir = w > 0 ? 1 : -1;
    const v = Math.abs(w);
    if (mv && dir !== mv.dir && v > ON) endMove(tm);
    if (!mv) {
      if (v <= ON) return;
      mv = { dir, ts: [], ws: [], peak: 0, tPeak: tm, iPeak: 0, half: false, load: -Infinity, tLoad: tm, chord: Infinity, tChord: tm };
    }
    const m = mv;
    const s = w * m.dir;
    m.ts.push(tm);
    m.ws.push(s);
    if (s > m.peak) { m.peak = s; m.tPeak = tm; m.iPeak = m.ws.length - 1; }
    // A slow movement that never becomes a stroke: start over rather than
    // keep its history.
    if (m.peak < STROKE && m.ts.length > 4 * HZ) { mv = null; return; }
    // A stroke's peak is known once the rate has halved. A back stroke starts
    // a cast, whatever the last one got to.
    if (!m.half && m.dir > 0 && m.peak >= STROKE && s <= 0.5 * m.peak) {
      m.half = true;
      cast = { seq: ++seq, t: {} };
      queue.push({ id: 'cast', t: riseStart(m, 0.5), cast: seq });
      emit('backStart', riseStart(m, 0.5));
      phase = 'pause';
      uMax = 0;
      tUMax = NaN;
      fwd = null;
    }
    // The forward stroke's (MAV/2).
    if (!m.half && m.dir < 0 && phase === 'pause' && m.peak >= STROKE && s <= 0.5 * m.peak) {
      m.half = true;
      fwd = { m, load: m.load, tLoad: m.tLoad, chord: m.chord, tChord: m.tChord };
      emit('fwdStart', riseStart(m, 0.02));
      emit('peakRot', m.tPeak, m.peak);
      phase = 'fwd';
    }
    if (s < Math.max(ON / 2, 0.1 * m.peak) && m.ws.length - 1 > m.iPeak) endMove(t);
  }

  // After every sim step. Returns the events confirmed since the last call,
  // oldest first: { id, t, cast, value? }, and { id: 'cast' } when a new cast begins.
  function step(rig) {
    const { n, y } = rig;
    const fy = y[n - 1];
    if (fy > FLY_UP) flyUp = true;
    else if (flyUp && fy <= 1e-3) { flyUp = false; touched = true; }
    if (phase === 'pause' || (phase === 'fwd' && fwd.tRsp === undefined)) {
      if (cast.t.straight === undefined) {
        const u = backUnroll(rig);
        if (u >= 0.999) emit('straight', rig.time);
        else if (u > uMax) { uMax = u; tUMax = rig.time; }
      }
    } else if (phase === 'fwd' || phase === 'flight') {
      phase = 'flight';
      const g = fwdLoop(rig);
      if (cast.t.loop === undefined && findLoop(rig, 1) > 0) emit('loop', rig.time);
      if (cast.t.loop !== undefined && cast.t.mid === undefined && g.loop && g.progress >= 0.5) emit('mid', rig.time);
      if (cast.t.loop !== undefined && g.turned) emit('turnover', rig.time);
      if (touched) { emit('touchdown', rig.time); phase = 'done'; }
      else if (rig.time > flightFrom + FLIGHT_S) phase = 'done';
    }
    touched = false;
    const out = queue;
    queue = [];
    return out;
  }

  return { sample, step, reset, get cast() { return cast; }, get phase() { return phase; } };
}
