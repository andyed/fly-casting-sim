// Rod and line: a planar (side-view) fly-casting simulation.
//
// One particle chain from the butt of the rod to the fly. The rod part bends
// (angular springs whose stiffness falls toward the tip, the way a tapered
// blank's EI does); the line part is a near-inextensible tapered chain with
// separate normal and tangential air drag, after Robson's lumped-parameter
// line and Gatti-Bono & Perkins's tapered line (see docs/models.md).
// The caster's hand is kinematic: it sets the grip's position and angle, and
// everything else follows.
//
// Solver: XPBD with small steps (one constraint pass per substep, many
// substeps). Distance-constraint multipliers give each segment's tension,
// which is what the wave-transmission view draws.
//
// Frame: x forward (the direction of the forward cast), y up, metres; the
// water surface is y = 0. Angles are radians from +x, counter-clockwise, so a
// vertical rod is PI/2 and a back-cast stop at "1 o'clock" is about 2.0.

export const G = 9.81;
export const RHO_AIR = 1.2;

// Defaults: a 9 ft 5-weight with about 30 ft of weight-forward line and a
// 9 ft leader. Line values are typical published figures (AFTMA line weight,
// nylon density). The rod is fitted to one measured rod (ROD_PROFILES.ekander);
// the mass and EI fields here describe the original computed tube (rod: 'tube').
export const DEFAULTS = {
  hand: { x: 0, y: 1.3 },
  // The rod: a named profile (ROD_PROFILES). 'ekander' is fitted to a measured
  // 9 ft 5-weight; 'tube' is the original computed rod, from the fields below.
  rod: 'ekander',
  eiScale: 1, // multiplies the rod's bending stiffness everywhere (stiffness sweeps)
  rodLength: 2.74,
  gripLength: 0.25,
  rodSegs: 12,
  rodMuButt: 0.035, // kg/m
  rodMuTip: 0.008,
  rodDiaButt: 0.011, // m
  rodDiaTip: 0.002,
  eiButt: 48, // N·m²: graphite tube, 11 mm OD, 1 mm wall, E ≈ 120 GPa
  // EI along the blank follows diameter cubed (thin-walled tube, linear
  // taper), so the tip is about 48·(2/11)³ ≈ 0.3 N·m².
  rodDamping: 0.012, // XPBD bending damping, s
  lineOut: 9.0, // fly line beyond the rod tip at the start, m
  lineMin: 1.0, // can't strip the leader knot through the tip-top
  lineMax: 20.0,
  leader: 2.7,
  seg: 0.15, // line segment length, m
  // Weight-forward line, by distance from its front end: front taper, belly
  // (together the head), then thin running line.
  // Belly sized so the first 30 ft (9.144 m: front taper + belly) weigh
  // 140 grains (9.07 g), the AFTMA 5-weight standard:
  // 1.8 m x (0.40 + 1.06)/2 + 7.344 m x 1.06 = 9.07 g.
  lineMu: 0.00106, // kg/m
  lineTipMu: 0.0004, // front end of the front taper
  frontTaper: 1.8,
  head: 9.1, // m
  lineDia: 0.00115,
  lineTipDia: 0.0008,
  runMu: 0.00035, // running line
  runDia: 0.0009,
  leaderMuButt: 0.00022, // nylon, 0.5 mm
  leaderMuTip: 0.00002, // 0.15 mm tippet
  leaderDiaButt: 0.0005,
  leaderDiaTip: 0.00015,
  lineEA: 300, // N, axial stiffness (fly lines stretch)
  lineEI: 4e-5, // N·m², small
  cn: 1.0, // normal drag coefficient (cylinder)
  ct: 0.02, // tangential (skin friction)
  flyMass: 0.0001, // kg
  flyCdA: 4e-5, // m²
  waterDrag: 25, // 1/s, how hard the water holds line lying on it
  // The line hand. Stripping pulls line in through the guides; letting go
  // lets the line in flight pull more out (shooting). The line between the
  // hand and the tip-top is a body threaded through the guides (threadLine());
  // LUMP_LINE_HAND selects the one-lump model instead.
  stripSpeed: 1.5, // m/s, reached in stripRamp seconds
  stripRamp: 0.08,
  stripStop: 0, // s for a full-speed strip to come to rest when the hand holds; 0 = at once
  releaseCarry: true, // line let go while it is being pulled in keeps moving until tension turns it round; false = it stops at once
  runningLine: true, // the line from the line hand to the tip-top is a body threaded through the guides; false = one lump
  // Two frictions the running line's shoot leaves at zero, because any value
  // would be a guess and the haul's gain on the standard cast hangs on them:
  // the pull at the tip-top after the forward stop is about 0.05 N, so 0.02 N
  // of either turns a haul that lands 0.35 m farther (12 of 15 strokes) into
  // one that lands short (node scripts/haul-study.mjs --friction-sweep).
  // With both at zero the heavy belly outside the tip-top outweighs the thin
  // running line inside, and a line let go on a still rod runs out.
  guideStick: 0, // N to break a resting line loose in the guides when it is let go; about 0.03 holds a line hanging from a still rod
  guideSlide: 0, // N of drag on a let-go line while it slides, whatever its tension
  guideDrag: 0.02, // N
  feedMass: 0.002, // kg
  guideFriction: 0.25, // share of tip tension lost in the guides
  guideMu: 0.15, // friction coefficient, fly line on a guide ring (guessed)
  stripGuide: 0.75, // m from the butt to the stripping guide (typical; snapped to the nearest rod node)
  handLine: 0.5, // m of line between the stripping guide and the line hand (guessed)
  shotHang: 1.0, // m of loose line hanging below the hand, lifted as it shoots (guessed)
  substeps: 48,
  rodSubsteps: 16, // inner rod steps per line step (see step())
  tipLoad: 0, // N, a dead weight on the tip-top: only the rod bench uses it
};

// makeRig options for the lump line hand: one 2 g mass behind the tip-top and
// a let-go that zeroes the feed. The sim page takes
// it as ?linehand=lump.
export const LUMP_LINE_HAND = { runningLine: false, releaseCarry: false };

const lerp = (a, b, t) => a + (b - a) * t;

// ---- rod profiles ------------------------------------------------------------
// Tables along the blank by distance from the tip-top, d (m). `mu` is linear
// between points (a repeated d is a step, as at a ferrule); `ei` is linear in
// log EI. A profile with neither falls back to the tube rule (DEFAULTS).
export const ROD_PROFILES = {
  // The original rod: mass linear from 35 g/m at the butt to 8 g/m at the
  // tip, EI from a graphite tube (DEFAULTS). Computed, not measured.
  tube: null,
  // Fitted to the 9 ft 5-weight Ekander measured (willmanco.se, "Verification
  // fly rod"; read 2026-12-04). Mass: his three upper sections (3.49, 7.81 and
  // 15.33 g, taken as 0.685 m pieces) with each section's taper set by his
  // balance points; the butt section, which he couldn't weigh, is a guess.
  // EI: fitted to his tip drops and angles under four loads and his clamped
  // first mode, with the sim run at its own solver settings
  // (scripts/rod-fit.mjs). Fitted, not measured section by section.
  ekander: {
    mu: [
      [0, 0.00431], [0.685, 0.00587],
      [0.685, 0.00825], [1.37, 0.01455],
      [1.37, 0.0121], [2.055, 0.0326],
      [2.055, 0.036], [2.74, 0.04],
    ],
    // Log-linear EI (N·m²) by distance from the tip-top; 2.49 m is the top of
    // the grip. Fitted 2026-12-04 to his complete-rod loads and frequency and
    // his three section tests, with a smoothness prior (scripts/rod-fit.mjs).
    ei: [[0, 0.0385], [0.6, 0.418], [1.2, 2.89], [1.9, 10.5], [2.49, 29.7]],
  },
};

function table1(rows, d, log) {
  if (d <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    const [d0, v0] = rows[i - 1];
    const [d1, v1] = rows[i];
    if (d <= d1 && d1 > d0) {
      const t = (d - d0) / (d1 - d0);
      return log ? Math.exp(lerp(Math.log(v0), Math.log(v1), t)) : lerp(v0, v1, t);
    }
  }
  return rows.at(-1)[1];
}
const muAt = (p, d) => (p.mu ? table1(p.mu, d, false) : null);
const eiAt = (p, d) => table1(p.ei, d, true);
const geo = (a, b, t) => a * Math.pow(b / a, t);

// Mass per length and diameter of the line at line coordinate c: metres from
// the fly line's front end toward the reel; the leader is c < 0, its tippet
// at c = -leader.
export function lineProps(o, c) {
  if (c < 0) {
    const t = Math.min(1, -c / o.leader);
    return [geo(o.leaderMuButt, o.leaderMuTip, t), geo(o.leaderDiaButt, o.leaderDiaTip, t)];
  }
  if (c < o.frontTaper) {
    const t = c / o.frontTaper;
    return [lerp(o.lineTipMu, o.lineMu, t), lerp(o.lineTipDia, o.lineDia, t)];
  }
  if (c < o.head) return [o.lineMu, o.lineDia];
  return [o.runMu, o.runDia];
}

export function makeRig(options = {}) {
  const o = { ...DEFAULTS, ...options };
  // Segment list: grip, rod segments, line, leader. Arrays are sized for the
  // longest line; rig.n is the live node count.
  const segs = [o.gripLength];
  const rodRest = o.rodLength - o.gripLength;
  for (let i = 0; i < o.rodSegs; i++) segs.push(rodRest / o.rodSegs);
  const tip = segs.length; // node index of the rod tip
  const lineSegs = Math.max(1, Math.round(o.lineOut / o.seg));
  const leaderSegs = Math.max(1, Math.round(o.leader / o.seg));
  for (let i = 0; i < lineSegs; i++) segs.push(o.lineOut / lineSegs);
  for (let i = 0; i < leaderSegs; i++) segs.push(o.leader / leaderSegs);
  const n = segs.length + 1;
  const cap = tip + 1 + Math.ceil((o.lineMax + o.leader) / (o.seg * 0.5)) + 4;
  const F = () => new Float64Array(cap);

  const rig = {
    o,
    n,
    cap,
    tip,
    segLen: F(),
    segMu: F(),
    segDia: F(),
    mass: F(),
    w: F(),
    bendK: F(),
    lc: F(), // line coordinate of each line node (see lineProps)
    x: F(),
    y: F(),
    vx: F(),
    vy: F(),
    px: F(),
    py: F(),
    tension: F(), // N, per segment, last frame's mean
    hand: { x: o.hand.x, y: o.hand.y, a: 0.26 },
    tipForce: { x: 0, y: 0 },
    tipTension: 0,
    lineHand: 'hold', // 'hold' | 'strip' | 'shoot' | 'reel' (toward reelTarget)
    reelTarget: 0,
    feedV: 0, // m/s, line moving out through the tip (+) or in (-)
    // lineHand 'haul': the hand pulls line in at haulAt(t) m/s (absolute time;
    // negative gives line back), read every line step.
    haulAt: null,
    // A timed let-go, checked every line step: { on: 'time', at } or
    // { on: 'straight', after } (the first time the rod passes straight after
    // `after`), with an optional `hold` (s) after which the hand pinches again.
    // The step it fires is written to release.t.
    release: null,
    handTension: 0, // N at the line hand (running-line model only)
    guide0: 0, // rod node of the stripping guide (running-line model only)
    gFx: null, // force of the threaded line on each rod node, beyond the tip force
    gFy: null,
    time: 0,
  };
  rig.segLen.set(segs);

  // Rod segments: taper in mass and diameter; bending stiffness at joints.
  // A named profile (ROD_PROFILES) replaces the tube rule's mass and EI with
  // tables along the blank; diameter (air drag) stays the linear taper.
  const prof = typeof o.rod === 'string' ? ROD_PROFILES[o.rod] : o.rod;
  let s = 0;
  for (let k = 0; k < tip; k++) {
    const t = (s + segs[k] / 2) / o.rodLength;
    rig.segMu[k] = prof ? muAt(prof, o.rodLength - (s + segs[k] / 2)) : lerp(o.rodMuButt, o.rodMuTip, t);
    rig.segDia[k] = lerp(o.rodDiaButt, o.rodDiaTip, t);
    s += segs[k];
  }
  s = segs[0];
  for (let i = 1; i < tip; i++) {
    const t = s / o.rodLength;
    const ei = o.eiScale * (prof ? eiAt(prof, o.rodLength - s) : o.eiButt * Math.pow(lerp(o.rodDiaButt, o.rodDiaTip, t) / o.rodDiaButt, 3));
    rig.bendK[i] = ei / ((segs[i - 1] + segs[i]) / 2);
    s += segs[i];
  }
  rig.rodTipMass = (rig.segMu[tip - 1] * segs[tip - 1]) / 2;
  if (o.runningLine) {
    // Guides sit on the rod's nodes from the stripping guide up to the tip-top.
    let best = 2;
    let d = segs[0] + segs[1];
    let bestErr = Infinity;
    for (let i = 2; i < tip; i++) {
      if (Math.abs(d - o.stripGuide) < bestErr) {
        bestErr = Math.abs(d - o.stripGuide);
        best = i;
      }
      d += segs[i];
    }
    rig.guide0 = best;
    rig.gFx = new Float64Array(tip + 1);
    rig.gFy = new Float64Array(tip + 1);
    rig.runT = new Float64Array(tip + 1); // line tension in each rod segment, tipward end
  }

  // Line coordinates, from the tip out to the fly.
  rig.lc[tip] = o.lineOut;
  for (let i = tip + 1; i < n; i++) rig.lc[i] = rig.lc[i - 1] - segs[i - 1];
  refreshLine(rig);
  layOut(rig);
  return rig;
}

export const lineOutOf = (rig) => rig.lc[rig.tip + 1] + rig.segLen[rig.tip];

// Recompute the line's per-segment properties, node masses and bending
// stiffness from the line coordinates (after the line feeds or the node
// list changes). The rod's own values don't change.
export function refreshLine(rig) {
  const { o, n, tip, segLen, segMu, segDia, mass, w, bendK, lc } = rig;
  lc[tip] = lc[tip + 1] + segLen[tip];
  for (let k = tip; k < n - 1; k++) {
    const [mu, dia] = lineProps(o, (lc[k] + lc[k + 1]) / 2);
    segMu[k] = mu;
    segDia[k] = dia;
  }
  mass.fill(0, 0, n);
  for (let k = 0; k < n - 1; k++) {
    const m = segMu[k] * segLen[k];
    mass[k] += m / 2;
    mass[k + 1] += m / 2;
  }
  if (o.runningLine) {
    // The line inside the guides is carried by the rod: its mass rides on the
    // rod's nodes (its motion along the rod is the feed, see threadLine).
    let c = lc[tip];
    for (let k = tip - 1; k >= rig.guide0; k--) {
      const m = lineProps(o, c + segLen[k] / 2)[0] * segLen[k];
      mass[k] += m / 2;
      mass[k + 1] += m / 2;
      c += segLen[k];
    }
  }
  mass[n - 1] += o.flyMass;
  for (let i = 0; i < n; i++) w[i] = 1 / mass[i];
  w[0] = 0;
  w[1] = 0; // butt and top of the grip are held by the hand
  // A fish on: the fly is wherever the fish's mouth is (set by the caller each
  // step), and the line has to follow.
  if (rig.pinFly) w[n - 1] = 0;
  bendK[tip] = 0; // the line hinges freely at the tip-top
  for (let i = tip + 1; i < n - 1; i++) bendK[i] = o.lineEI / ((segLen[i - 1] + segLen[i]) / 2);
}

// The line hand, once per line step: move line through the tip, then keep
// the first segment within half to one and a half normal lengths by adding
// or removing the node next to the tip.
function feed(rig, h) {
  const { o, tip } = rig;
  const out = lineOutOf(rig);
  if (rig.release) checkRelease(rig);
  const v0 = rig.feedV;
  if (rig.lineHand === 'haul') {
    const v = rig.haulAt ? rig.haulAt(rig.time) : 0;
    rig.feedV = Number.isFinite(v) ? 0 - v : 0;
  } else if (rig.lineHand === 'strip') {
    rig.feedV = Math.max(-o.stripSpeed, rig.feedV - (o.stripSpeed / o.stripRamp) * h);
  } else if (rig.lineHand === 'reel') {
    // Bringing a fish in: take line toward rig.reelTarget (m out past the
    // tip), never faster than stripSpeed, never giving line.
    const want = (rig.reelTarget - out) / 0.12;
    rig.feedV = Math.max(-o.stripSpeed, Math.min(0, want));
  } else if (rig.lineHand === 'shoot') {
    // The line in flight pulls through the guides against friction and the
    // inertia of the line behind the tip; it can't push line back in.
    if (o.runningLine) {
      rig.feedV = shootThreaded(rig, h);
    } else if (o.releaseCarry && rig.feedV < 0) {
      // Let go mid-haul: the lump is still moving in. Tension, and friction
      // (which now opposes the inward motion), turn it round; it leaves this
      // branch at rest and shoots from there.
      const back = rig.tipTension * (1 + o.guideFriction) + o.guideDrag;
      rig.feedV = Math.min(0, rig.feedV + (back / o.feedMass) * h);
    } else {
      const pull = rig.tipTension * (1 - o.guideFriction) - o.guideDrag;
      rig.feedV = Math.max(0, rig.feedV + (pull / o.feedMass) * h);
    }
  } else if (o.stripStop > 0 && rig.feedV < 0) {
    // Holding after a strip or haul: the hand slows to rest, it doesn't stop dead.
    rig.feedV = Math.min(0, rig.feedV + (o.stripSpeed / o.stripStop) * h);
  } else {
    rig.feedV = 0;
  }
  if ((rig.feedV > 0 && out >= o.lineMax) || (rig.feedV < 0 && out <= o.lineMin)) rig.feedV = 0;
  rig.feedA = (rig.feedV - v0) / h;
  if (rig.feedV === 0) return;
  rig.segLen[tip] = Math.max(1e-4, rig.segLen[tip] + rig.feedV * h);
  let changed = false;
  while (rig.segLen[tip] > 1.5 * o.seg && rig.n < rig.cap) {
    splitAtTip(rig);
    changed = true;
  }
  while (rig.segLen[tip] < 0.5 * o.seg && rig.lc[tip + 2] > 0) {
    mergeAtTip(rig);
    changed = true;
  }
  if (changed || rig.feedV !== 0) refreshLine(rig);
}

const NODE_ARRAYS = ['x', 'y', 'vx', 'vy', 'px', 'py', 'lc', 'mass', 'w', 'bendK'];
const SEG_ARRAYS = ['segLen', 'segMu', 'segDia', 'tension'];

// New node between the tip and the next node, one normal segment short of
// that node, so the line coming out of the tip-top gets its own segment.
function splitAtTip(rig) {
  const { o, tip, n } = rig;
  const A = tip + 1;
  for (const k of NODE_ARRAYS) rig[k].copyWithin(A + 1, A, n);
  for (const k of SEG_ARRAYS) rig[k].copyWithin(A + 1, A, n - 1);
  rig.n = n + 1;
  const L = rig.segLen[tip];
  const f = (L - o.seg) / L; // where the new node sits on tip -> old A
  const B = A + 1; // old A
  const { x, y, vx, vy } = rig;
  x[A] = x[tip] + (x[B] - x[tip]) * f;
  y[A] = y[tip] + (y[B] - y[tip]) * f;
  vx[A] = vx[tip] + (vx[B] - vx[tip]) * f;
  vy[A] = vy[tip] + (vy[B] - vy[tip]) * f;
  rig.lc[A] = rig.lc[B] + o.seg;
  rig.segLen[tip] = L - o.seg;
  rig.segLen[A] = o.seg;
  rig.tension[A] = rig.tension[tip];
}

// Remove the node next to the tip; its segment joins the first one.
function mergeAtTip(rig) {
  const { tip, n } = rig;
  const A = tip + 1;
  rig.segLen[tip] += rig.segLen[A];
  for (const k of NODE_ARRAYS) rig[k].copyWithin(A, A + 1, n);
  for (const k of SEG_ARRAYS) rig[k].copyWithin(A, A + 1, n - 1);
  rig.n = n - 1;
}

// How far the rod is bent: the angle (rad) from the grip's axis to the chord
// from the top of the grip to the tip-top. Positive when the tip trails
// counter-clockwise of the grip, as it does through a forward stroke; it
// passes zero at rod-straight and goes negative in the counterflex.
export function rodBend(rig) {
  const { x, y, tip, hand } = rig;
  let b = Math.atan2(y[tip] - y[1], x[tip] - x[1]) - hand.a;
  while (b > Math.PI) b -= 2 * Math.PI;
  while (b < -Math.PI) b += 2 * Math.PI;
  return b;
}

// The timed let-go (rig.release), once per line step, before the feed.
function checkRelease(rig) {
  const rel = rig.release;
  if (rel.done) return;
  if (rel.t == null) {
    let fire = false;
    if (rel.on === 'straight') {
      if (rig.time >= (rel.after ?? 0)) {
        const b = rodBend(rig);
        if (!rel.sign) rel.sign = Math.sign(b); // which way the rod was bent when armed
        else fire = b * rel.sign <= 0;
      }
    } else fire = rig.time >= rel.at;
    if (!fire) return;
    rig.lineHand = 'shoot';
    rel.t = rig.time;
    if (rel.hold == null) rel.done = true;
  } else if (rig.time >= rel.t + rel.hold) {
    rig.lineHand = 'hold';
    rel.done = true;
  }
}

// ---- the running line (o.runningLine) -----------------------------------------
// The line between the line hand and the tip-top, as one inextensible body
// threaded through the guides: hand -> stripping guide -> a guide at every rod
// node -> tip-top. It has one degree of freedom, its speed along that path
// (rig.feedV), the real line's mass per metre, and Coulomb friction at each
// guide by the capstan rule: across a guide where the line turns through
// angle phi, tension changes by a factor exp(guideMu * phi), falling in the
// direction the line is moving. Its tension pulls on the rod at every guide,
// so the tip-top feels only the turn the line makes there and the rest is
// carried down the blank.
//
// Left out: stretch of the line inside the rod, the line's weight and
// centrifugal pull along the rod, the line hand's position (it rides with the
// rod hand, on the grip's axis), tangles and line slap.

// Wrap angles and unit tangents along the path, from the stripping guide up.
// Returns the total wrap; fills rig.runPhi[i] (turn at node i) for i = guide0..tip.
function linePath(rig) {
  const { x, y, tip, guide0 } = rig;
  const phi = (rig.runPhi ??= new Float64Array(tip + 1));
  const tx = (rig.runTx ??= new Float64Array(tip + 1));
  const ty = (rig.runTy ??= new Float64Array(tip + 1));
  // Direction k is the path leaving node k toward the tip; guide0 - 1 is the
  // run from the hand (at the butt) to the stripping guide; tip is the line
  // leaving the tip-top.
  for (let k = guide0 - 1; k <= tip; k++) {
    const a = k < guide0 ? 0 : k;
    const b = k < guide0 ? guide0 : k + 1;
    let dx = x[b] - x[a];
    let dy = y[b] - y[a];
    if (k === tip) {
      const f = rig.tipForce;
      const fl = Math.hypot(f.x, f.y);
      if (fl > 1e-9) {
        dx = f.x / fl;
        dy = f.y / fl;
      }
    }
    const l = Math.hypot(dx, dy) || 1;
    tx[k] = dx / l;
    ty[k] = dy / l;
  }
  let sum = 0;
  for (let i = guide0; i <= tip; i++) {
    const c = tx[i - 1] * tx[i] + ty[i - 1] * ty[i];
    const s = tx[i - 1] * ty[i] - ty[i - 1] * tx[i];
    phi[i] = Math.abs(Math.atan2(s, c));
    sum += phi[i];
  }
  return sum;
}

// Mass of the line on path piece k (k = guide0 - 1 is hand to stripping guide).
function runMass(rig, k) {
  const { o, tip, guide0, segLen, lc } = rig;
  let c = lc[tip];
  for (let j = tip - 1; j > k && j >= guide0; j--) c += segLen[j];
  const L = k < guide0 ? o.handLine : segLen[k];
  return lineProps(o, c + L / 2)[0] * L;
}

// Line let go: the flying line's pull at the tip-top, less friction at every
// guide, accelerates the whole threaded line, and loose line below the hand
// is picked up from rest (a force of mu * v^2) and lifted. Returns the new feed speed.
function shootThreaded(rig, h) {
  const { o, tip, guide0 } = rig;
  linePath(rig);
  const v = rig.feedV;
  const dir = v < 0 ? -1 : 1; // at rest, try to move out
  const muShot = lineProps(o, lineOutOf(rig) + o.rodLength)[0];
  // Force at the hand end of the path: nothing holds a line that is moving
  // in; loose line resists one that is moving out. guideStick is what it takes
  // to break a resting line loose and guideSlide a drag once it slides (both
  // zero by default: see DEFAULTS); otherwise only the capstan friction acts.
  const R = dir > 0 ? muShot * (v * v + G * o.shotHang) + (v === 0 ? o.guideStick : o.guideSlide) : -o.guideSlide;
  // Tension is A + B * a going up the path; at the tip-top it must equal the
  // flying line's pull.
  let A = R;
  let B = runMass(rig, guide0 - 1);
  for (let i = guide0; i <= tip; i++) {
    const e = Math.exp(dir * o.guideMu * rig.runPhi[i]);
    A *= e;
    B *= e;
    if (i < tip) B += runMass(rig, i);
  }
  const a = (rig.tipTension - A) / B;
  let vNew = v + a * h;
  // Coulomb friction: a line at rest stays there unless the pull beats it; a
  // moving one stops at rest rather than reversing within a step. Once out,
  // the line can't be pushed back in.
  if (v < 0) vNew = Math.min(0, vNew);
  else vNew = Math.max(0, vNew);
  return vNew;
}

// Once per line step, after the line pass: the tension along the threaded
// line and its force on each rod node (rig.gFx, gFy), beyond the tip force
// the rod already gets. Also rig.handTension.
function threadLine(rig) {
  const { o, tip, guide0, gFx, gFy, runT } = rig;
  linePath(rig);
  const { runPhi: phi, runTx: tx, runTy: ty } = rig;
  const v = rig.feedV;
  // Which way friction acts: with the motion, and smoothly through rest so a
  // held line doesn't chatter.
  const dir = Math.max(-1, Math.min(1, v / 0.05));
  const a = Number.isFinite(rig.feedA) ? rig.feedA : 0;
  gFx.fill(0);
  gFy.fill(0);
  // Down the path from the tip-top. T is the tension just below each guide.
  let T = rig.tipTension;
  for (let i = tip; i >= guide0; i--) {
    const above = T; // tension in the line leaving node i toward the tip
    T = Math.max(0, T * Math.exp(-dir * o.guideMu * phi[i]));
    runT[i] = T;
    // The guide feels the line on both sides. The tip-top's outward side is
    // already applied as rig.tipForce.
    if (i < tip) {
      gFx[i] += above * tx[i];
      gFy[i] += above * ty[i];
    }
    gFx[i] -= T * tx[i - 1];
    gFy[i] -= T * ty[i - 1];
    // Along the piece below, the line's own inertia takes up tension.
    T = Math.max(0, T - runMass(rig, i - 1) * a);
  }
  rig.handTension = T;
}

// Rod held still at the hand's angle, line running from the tip down to the
// water and straight out along it.
export function layOut(rig) {
  const { n, tip, segLen, x, y, vx, vy, hand } = rig;
  const ca = Math.cos(hand.a);
  const sa = Math.sin(hand.a);
  x[0] = hand.x;
  y[0] = hand.y;
  for (let i = 1; i <= tip; i++) {
    x[i] = x[i - 1] + ca * segLen[i - 1];
    y[i] = y[i - 1] + sa * segLen[i - 1];
  }
  // From the tip, slope down at 45° to the water, then along it.
  for (let i = tip + 1; i < n; i++) {
    const L = segLen[i - 1];
    if (y[i - 1] > 0) {
      const d = Math.min(L * Math.SQRT1_2, y[i - 1]);
      y[i] = y[i - 1] - d;
      x[i] = x[i - 1] + Math.sqrt(Math.max(0, L * L - d * d));
    } else {
      y[i] = 0;
      x[i] = x[i - 1] + L;
    }
  }
  vx.fill(0);
  vy.fill(0);
}

// Rod held still at the hand's angle, line straight out in front of the tip
// at the tip's height and still: the line as a perfect forward cast leaves
// it the moment it turns over, before it starts to fall. The start of a
// false cast's back stroke (casterCast's from: 'forward').
export function layOutAir(rig) {
  const { n, tip, segLen, x, y, vx, vy, hand } = rig;
  const ca = Math.cos(hand.a);
  const sa = Math.sin(hand.a);
  x[0] = hand.x;
  y[0] = hand.y;
  for (let i = 1; i <= tip; i++) {
    x[i] = x[i - 1] + ca * segLen[i - 1];
    y[i] = y[i - 1] + sa * segLen[i - 1];
  }
  for (let i = tip + 1; i < n; i++) {
    x[i] = x[i - 1] + segLen[i - 1];
    y[i] = y[tip];
  }
  vx.fill(0);
  vy.fill(0);
}

function setHeld(rig) {
  const { x, y, hand, segLen } = rig;
  x[0] = hand.x;
  y[0] = hand.y;
  x[1] = hand.x + Math.cos(hand.a) * segLen[0];
  y[1] = hand.y + Math.sin(hand.a) * segLen[0];
}

// Advance dt seconds. `handAt(t)` returns { x, y, a } for absolute time t.
//
// The rod and the line are stepped separately each substep. A tapered blank
// is far stiffer than a fly line, so the rod gets `rodSubsteps` inner steps
// per line step, which it needs to stay stable and to resolve its own
// dynamics, with the line's pull at the tip as an external force; the line
// then sees the tip as a moving anchor. The rod's step also sets how stiff it
// is: the damping term softens the static bend in proportion to `rodDamping`
// times that step, so at the defaults the rod delivers 0.89 to 0.93 of its
// written EI, and all of it at zero damping. The rod has 13 nodes, so this
// is cheap.
export function step(rig, dt, handAt) {
  const { o, tip, tension } = rig;
  const subs = o.substeps;
  const h = dt / subs;
  const tAcc = new Float64Array(rig.cap);
  const rs = o.rodSubsteps;
  for (let sIdx = 0; sIdx < subs; sIdx++) {
    const t0 = rig.time;
    for (let r = 0; r < rs; r++) {
      const hp = handAt(t0 + (h * (r + 1)) / rs);
      rig.hand.x = hp.x;
      rig.hand.y = hp.y;
      rig.hand.a = hp.a;
      substep(rig, h / rs, 0, tip, rig.tipForce, null);
    }
    rig.time = t0 + h;
    feed(rig, h);
    substep(rig, h, tip, rig.n - 1, null, tAcc);
    if (o.runningLine) threadLine(rig);
  }
  for (let k = 0; k < rig.n - 1; k++) tension[k] = tAcc[k] / subs;
}

// One XPBD substep over nodes lo..hi. Rod pass (lo = 0): the butt is held,
// `tipForce` pulls on node hi. Line pass (lo = tip): node lo is an anchor that
// this pass does not move; the first segment's tension becomes the rod's
// tipForce for the next step.
function substep(rig, h, lo, hi, tipForce, tAcc) {
  const { o, n, tip, x, y, vx, vy, px, py, w, segLen, segDia, bendK } = rig;
  const h2 = h * h;
  const rodPass = lo === 0;
  const wOf = (i) => (rodPass ? w[i] : i === lo ? 0 : w[i]);

  // External forces: gravity, air drag split into normal and tangential.
  for (let i = Math.max(lo + (rodPass ? 2 : 1), 2); i <= hi; i++) {
    const j0 = i - 1;
    const j1 = i < n - 1 ? i + 1 : i;
    let tx = x[j1] - x[j0];
    let ty = y[j1] - y[j0];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const vt = vx[i] * tx + vy[i] * ty;
    const vnx = vx[i] - vt * tx;
    const vny = vy[i] - vt * ty;
    const vn = Math.hypot(vnx, vny);
    // Drag acts on the half-segments either side of the node.
    const dA = segDia[i - 1] * (segLen[i - 1] / 2) + (i < n - 1 ? segDia[i] * (segLen[i] / 2) : 0); // projected area
    const sA = Math.PI * dA; // wetted area, for skin friction
    // Quadratic drag, applied semi-implicitly per component
    // (v' = v / (1 + c|v|h)), which cannot overshoot or reverse.
    const cN = 0.5 * RHO_AIR * o.cn * dA * w[i];
    let cT = 0.5 * RHO_AIR * o.ct * sA * w[i];
    let fN = 1 / (1 + cN * vn * h);
    if (i === n - 1) {
      // The fly: bluff, so it brakes in every direction.
      const cF = 0.5 * RHO_AIR * o.flyCdA * w[i];
      fN /= 1 + cF * Math.hypot(vx[i], vy[i]) * h;
      cT += cF;
    }
    const vtNew = vt / (1 + cT * Math.abs(vt) * h);
    vx[i] = vnx * fN + vtNew * tx;
    vy[i] = vny * fN + vtNew * ty;
    vy[i] -= G * h;
    if (rodPass && i === hi && tipForce) {
      vx[i] += tipForce.x * w[i] * h;
      vy[i] += tipForce.y * w[i] * h;
      if (o.tipLoad) vy[i] -= o.tipLoad * w[i] * h; // a weight hung from the tip-top (rod bench)
    }
    if (rodPass && rig.gFx) {
      // The threaded line's pull at each guide (running-line model).
      vx[i] += rig.gFx[i] * w[i] * h;
      vy[i] += rig.gFy[i] * w[i] * h;
    }
    // Line lying on the water is held by it.
    if (!rodPass && y[i] <= 1e-4) {
      const k = Math.exp(-o.waterDrag * h);
      vx[i] *= k;
      if (vy[i] < 0) vy[i] = 0;
    }
  }

  for (let i = lo; i <= hi; i++) {
    px[i] = x[i];
    py[i] = y[i];
    if (wOf(i) > 0) {
      x[i] += vx[i] * h;
      y[i] += vy[i] * h;
    }
  }
  if (rodPass) setHeld(rig);

  // Distance constraints, from the anchored end outward (the driven end
  // carries the impulse out along the chain within the substep).
  for (let k = lo; k < hi; k++) {
    const a = k;
    const b = k + 1;
    const wa = wOf(a);
    const wb = wOf(b);
    const W = wa + wb;
    if (W === 0) continue;
    let dx = x[b] - x[a];
    let dy = y[b] - y[a];
    const d = Math.hypot(dx, dy) || 1e-12;
    dx /= d;
    dy /= d;
    const C = d - segLen[k];
    const comp = rodPass ? 0 : segLen[k] / o.lineEA;
    const dl = -C / (W + comp / h2);
    x[a] -= wa * dl * dx;
    y[a] -= wa * dl * dy;
    x[b] += wb * dl * dx;
    y[b] += wb * dl * dy;
    if (tAcc) {
      const T = Math.max(0, -dl / h2);
      tAcc[k] += T;
      if (k === tip) {
        rig.tipForce = { x: T * dx, y: T * dy };
        rig.tipTension = T;
      }
    }
  }

  // Bending at each middle node (rod: stiff and damped; line: slight).
  for (let i = lo + 1; i < hi; i++) {
    const k = bendK[i];
    if (k === 0) continue;
    const a = i - 1;
    const c = i + 1;
    const e1x = x[i] - x[a];
    const e1y = y[i] - y[a];
    const e2x = x[c] - x[i];
    const e2y = y[c] - y[i];
    const l1 = e1x * e1x + e1y * e1y;
    const l2 = e2x * e2x + e2y * e2y;
    if (l1 < 1e-12 || l2 < 1e-12) continue;
    const C = Math.atan2(e1x * e2y - e1y * e2x, e1x * e2x + e1y * e2y);
    // dθ/da = perp(e1)/|e1|², dθ/dc = perp(e2)/|e2|², dθ/db = -(sum).
    const gax = -e1y / l1;
    const gay = e1x / l1;
    const gcx = -e2y / l2;
    const gcy = e2x / l2;
    const gbx = -gax - gcx;
    const gby = -gay - gcy;
    const wa = wOf(a);
    const wb = wOf(i);
    const wc = wOf(c);
    const W = wa * (gax * gax + gay * gay) + wb * (gbx * gbx + gby * gby) + wc * (gcx * gcx + gcy * gcy);
    if (W === 0) continue;
    const alpha = 1 / k / h2;
    let damp = 0;
    let gamma = 0;
    if (rodPass) {
      // XPBD damping: gamma = alpha~ * beta * h, with beta = rodDamping * k.
      gamma = o.rodDamping / h;
      const dCdt =
        gax * (x[a] - px[a]) + gay * (y[a] - py[a]) +
        gbx * (x[i] - px[i]) + gby * (y[i] - py[i]) +
        gcx * (x[c] - px[c]) + gcy * (y[c] - py[c]);
      damp = gamma * dCdt;
    }
    const dl = (-C - damp) / ((1 + gamma) * W + alpha);
    x[a] += wa * dl * gax;
    y[a] += wa * dl * gay;
    x[i] += wb * dl * gbx;
    y[i] += wb * dl * gby;
    x[c] += wc * dl * gcx;
    y[c] += wc * dl * gcy;
  }

  if (!rodPass) for (let i = lo + 1; i <= hi; i++) if (y[i] < 0 && w[i] > 0) y[i] = 0; // a pinned fly may be under water

  for (let i = lo + (rodPass ? 0 : 1); i <= hi; i++) {
    vx[i] = (x[i] - px[i]) / h;
    vy[i] = (y[i] - py[i]) / h;
  }
}

// Where the loop is. Walking out from the rod tip, the rod leg runs in the
// cast's direction (dir = +1 forward cast, -1 back cast) until the line turns
// back on itself into the fly leg; the loop is that turn. Returns the node
// index, or -1 when there is none (line straight, or lying on the water).
export function findLoop(rig, dir = 1) {
  const { n, tip, x, y } = rig;
  let run = 0; // consecutive segments running in the cast's direction
  for (let i = tip + 1; i < n; i++) {
    const dx = (x[i] - x[i - 1]) * dir;
    if (dx > 0) run++;
    else if (run >= 3 && y[i] > 0.3) return i;
    else run = 0;
  }
  return -1;
}

export function speed(rig, i) {
  return Math.hypot(rig.vx[i], rig.vy[i]);
}

export function energy(rig) {
  let ke = 0;
  let pe = 0;
  for (let i = 2; i < rig.n; i++) {
    ke += 0.5 * rig.mass[i] * (rig.vx[i] ** 2 + rig.vy[i] ** 2);
    pe += rig.mass[i] * G * rig.y[i];
  }
  return { ke, pe };
}
