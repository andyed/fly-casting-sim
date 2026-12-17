// Fly casting sim: rod and line in side view, with line tension drawn
// along the line and as a time × position strip (the wave-transmission view).
//
// Input: the rod is the control. Drag left/right anywhere swings it back and
// forward like a lever, through a wrist-speed servo. ← / → / ↓ make one full
// back-cast, forward-cast or lowering stroke each, so the pause between
// strokes is exact. The line hand: hold Strip (↑) to pull line in, hold Shoot
// (Space) to let go so the line in flight pulls more out. Demo (D) plays the
// standard cast (src/standard.js) with a short shoot, from the freshly
// laid-out line every time.
//
// The sim steps at a fixed 1/60 s. The picture is drawn between the last two
// sim states, so it moves on every display frame at any playback speed.
// ?line=<m> sets the fly line out past the tip (default 9), ?slow=1 starts at
// quarter speed (?slow=0.5, 0.25, 0.125 at that speed), ?cast=<id> makes Demo play any registered cast version
// (src/casts.js; casts/index.html lists them): ?cast=old or
// ?cast=cast-0-scripted is the old keyframed overhead cast, ?cast=v1 the first
// searched one. A what-if version brings its own physics with it.
//
// Under the scene is a panel of two views that can each be shown or hidden
// (src/panel.js: ?tension=0|1, ?film=0|1, ?panel=<percent>): the tension strip,
// drawn here, and the film strip of the cast's key moments (src/filmstrip.js).

import { makeRig, step, layOut, layOutAir, findLoop, speed, lineOutOf, LUMP_LINE_HAND } from './rodline.js?v=39daae486a';
import { makeServo, makePathServo, makeArmDrag, makeStroker } from './stroke.js?v=fd913d8f26';
import { standardCast, standardStart } from './standard.js?v=6aae2e4c24';
import { castById, buildCast, castStart } from './casts.js?v=0bd1c3165c';
import { makeMouseCaster, FLICK } from './mouse.js?v=cb3c05a001';
import { makeWumpDetector, makeVoiceControl, syntheticWhump } from './voice.js?v=0d38f432ce';
import { startMic } from './mic.js?v=a651cc3e8c';
import { parseStroke, parseTravel, parsePath, designedCast, designedBack, strokeReference } from './design.js?v=ef2dae2cbf';
import { makePanel } from './panel.js?v=5a4954722a';
import { makeFilmstrip } from './filmstrip.js?v=00bc6edffd';

const params = new URLSearchParams(location.search);
// The page puts the readout and controls outside the canvas viewport.
const embedded = window.parent !== window;
const frameCast = embedded;
const lineOut = params.has('line') ? clampNum(Number(params.get('line')), 3, 18, 9) : 9;
// The rod is fitted to Ekander's measured 9 ft 5-weight; ?rod=tube casts the
// original computed tube instead (docs/models.md).
const rodName = ['tube', 'ekander'].includes(params.get('rod')) ? params.get('rod') : 'ekander';
// The line between the line hand and the tip-top is threaded through the
// guides; ?linehand=lump casts with the one-lump model instead (docs/models.md).
const lineHandOpts = params.get('linehand') === 'lump' ? LUMP_LINE_HAND : {};
// Demo's cast: the standard cast, or with ?cast=<id> a registered version by
// its id or alias (an unknown id plays the standard cast).
const demoEntry = params.has('cast') ? castById(params.get('cast')) : null;
// ?from=forward: Demo's first back cast follows a perfect forward cast (a
// false cast) instead of picking the line up off the water. The hand starts
// at the cast's own forward stop with the line straight out in front at the
// tip's height and still, so no slack and no water drag on the pickup loads
// the rod early: the back cast is the stroke alone. The scripted cast (under
// 5.25 m of line) has no such start and still picks up.
// The designer page switches it through the probe (probe.from).
let demoFrom = params.get('from') === 'forward' ? 'forward' : 'pickup';

// ?drag=path: a drag turns the rod and the hand keeps to the demo cast's own
// path (makePathServo in src/stroke.js). Without it a drag only turns the rod.
// ?drag=stops is the same with the rod held between the cast's two stops, so
// only the speed of a drag is the player's.
// ?stroke=110:30,185:160,...: the demo's forward stroke is this curve of rod
// rotation speed against time (src/design.js), drawn on the designer page.
let design = parseStroke(params.get('stroke'));
// ?travel=60:1.05,150:2.67,...: with ?stroke, the hand's speed through that
// stroke on the same clock, so the arm and the wrist are timed apart.
let designTravel = parseTravel(params.get('travel'));
// ?path=0:0,8:9,...: with ?stroke, the hand's path through it, drawn on the
// designer page: offsets in cm (forward, up) from where the hand starts.
let designPath = parsePath(params.get('path'));
let backDesign = {};
// Separate peaks so the pickup and forward stroke cannot mask the back cast.
const castResult = { tip: 0, backTip: 0, lands: null, from: Infinity, backFrom: Infinity };
const dragParam = params.get('drag');
const dragStops = dragParam === 'stops';
const dragPath = dragStops || dragParam === 'path';
const dragArm = !dragPath && dragParam !== 'rotate';

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const read = document.getElementById('read');
const btn = {
  demo: document.getElementById('demo'),
  pause: document.getElementById('pause'),
  strip: document.getElementById('strip'),
  shoot: document.getElementById('shoot'),
  slow: document.getElementById('slow'),
  reset: document.getElementById('reset'),
  back: document.getElementById('back'),
  forward: document.getElementById('forward'),
  down: document.getElementById('down'),
};

// The panel under the scene and its film strip. Both only read the rig.
const panel = makePanel({ params, externalControls: embedded, onChange: () => resize() });
const film = makeFilmstrip({ host: document.getElementById('film'), liveBtn: document.getElementById('live') });

let rig;
let ctrl; // { at(t) } for the hand
// Playback speed. S and the speed button step through these, slower each press.
const SPEEDS = [1, 0.5, 0.25, 0.125];
const SPEED_LABEL = { 1: '1×', 0.5: '½×', 0.25: '¼×', 0.125: '⅛×' };
let playback = params.get('slow') === '1' ? 0.25 : SPEEDS.includes(Number(params.get('slow'))) ? Number(params.get('slow')) : 1;
const KYMO_ROWS = 360; // frames of history in the strip
let kymo; // ImageData: columns = 0.15 m of line out from the tip, rows = frames
const BIN = 0.15; // m of line per strip column
let scriptLine = null; // demo's line hand, (t) => mode, until someone takes over
let demoEnd = null; // sim time the demo's rod script ends, while it has the rod
// Keep the demo transport active through the landing. The core pause control
// also works when the caster has the rod.
let demoUntil = null;
let paused = false;
const pausedPlate = document.getElementById('paused');
const demoPlaying = () => demoUntil !== null && rig.time < demoUntil;
function setPaused(on) {
  paused = on;
  pausedPlate.hidden = !on;
  const action = on ? 'Resume cast' : 'Pause cast';
  btn.pause.textContent = on ? '▶' : 'Ⅱ';
  btn.pause.setAttribute('aria-label', action);
  btn.pause.title = action + ' (P)';
}
// True if it paused or resumed; false when there is no demo to pause.
function toggleDemoPause() {
  if (!demoPlaying()) return false;
  setPaused(!paused);
  return true;
}
const held = { strip: false, shoot: false }; // the player's line hand
let kymoCanvas;
// How far out the strip draws, in metres from the tip: the furthest the fly
// has been over the strip's history, so the strip is the line and not the
// empty spool past it. Grows at once, shrinks only on reset.
let stripReach = 0;
const loopTrack = []; // recent { t, x } of the loop, for its speed
const tipTrail = []; // recent { t, x, y } of the rod tip
const TRAIL_S = 1.0;
// Where the fly has touched down, newest last: x in metres. The newest is
// labelled with its distance from the caster's feet (x = FEET), which is how
// a cast is measured; the few before it stay as bare ticks to compare against.
const landings = [];
const FEET = -0.35; // the drawn caster stands here
const FLY_UP = 0.15; // m: the fly counts as in the air once it is this high
let flyUp = false;

const T_LO = 0.01; // N, bottom of the tension colour scale
const T_HI = 3;

function clampNum(v, lo, hi, dflt) {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
}

function hold(h) {
  const p = { x: h.x, y: h.y, a: h.a };
  return { at: () => p };
}

// A rig is typed arrays, two small records (hand, tipForce) and scalars; `o`
// is read-only options and can be shared.
function copyRig(src) {
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (ArrayBuffer.isView(v)) out[k] = v.slice();
    else if (k !== 'o' && v && typeof v === 'object') out[k] = { ...v };
    else out[k] = v;
  }
  return out;
}

// The line as laid out and given time to drop onto the water. Stepped once
// per starting pose and copied from then on, so every demo casts the same
// line from the same hand position, and no press stalls the page for the
// settling steps. Reset and the page start from the rod at rest (one second
// of settling); the standard cast starts from its own pose, the rod tip at
// the water, with the 90 settling frames its figures use.
const laidOut = new Map();
function freshRig(pose = null, air = false) {
  const key = pose ? `${pose.x},${pose.y},${pose.a}${air ? ',air' : ''}` : 'rest';
  if (!laidOut.has(key)) {
    const r = makeRig({ lineOut, rod: rodName, ...lineHandOpts, ...(demoEntry ? demoEntry.physics : {}) });
    if (pose) {
      r.hand = { x: pose.x, y: pose.y, a: pose.a };
      (air ? layOutAir : layOut)(r);
    }
    // A line laid out in the air is not let settle: it would fall to the water.
    const at = hold(r.hand).at;
    for (let i = 0; i < (air ? 0 : pose ? 90 : 60); i++) step(r, 1 / 60, at);
    laidOut.set(key, r);
  }
  return copyRig(laidOut.get(key));
}

function reset(pose = null, air = false) {
  stroker = null;
  mcast = null;
  armDrag = null;
  demoEnd = null;
  demoUntil = null;
  setPaused(false);
  rig = freshRig(pose, air);
  ctrl = hold(rig.hand);
  prev.n = 0; // nothing to draw between yet
  film.reset(); // the strip and any held moment are of the old line: cleared
  const cols = Math.ceil((rig.o.lineMax + rig.o.leader) / BIN);
  kymoCanvas = document.createElement('canvas');
  kymoCanvas.width = cols;
  kymoCanvas.height = KYMO_ROWS;
  kymo = kymoCanvas.getContext('2d').createImageData(cols, KYMO_ROWS);
  scriptLine = null;
  // Rows not yet recorded are the page background, so an unfilled history
  // reads as empty rather than as a black panel.
  for (let i = 0; i < kymo.data.length; i += 4) kymo.data.set([10, 10, 15, 255], i);
  loopTrack.length = 0;
  tipTrail.length = 0;
  landings.length = 0;
  stripReach = 0;
  flyUp = false;
}

// A touchdown is the fly reaching the water (the solver holds it at y = 0)
// after being clear of it, so a fly dragged along the surface on the pickup
// never counts, and one that ticks the water behind on a low back cast does.
function trackFly(r) {
  const fy = r.y[r.n - 1];
  if (fy > FLY_UP) flyUp = true;
  else if (flyUp && fy <= 1e-3) {
    flyUp = false;
    landings.push(r.x[r.n - 1]);
    if (r.time > castResult.from && castResult.lands === null) castResult.lands = r.x[r.n - 1] - FEET;
    if (landings.length > 4) landings.shift();
  }
}

// Start a scripted cast. It begins from the laid-out line, not from wherever
// the last cast left things: a demo that inherited the line its predecessor
// shot (9.0, 10.0, 10.6 m...) and the lowered hand was a different cast each
// time. The manual controls still carry state over.
function startDemo() {
  // A searched cast picks the line up with the tip at the water; the scripted
  // cast (and the standard cast below its shortest preset) starts with the rod
  // at rest.
  const from = demoFrom;
  const start = demoEntry ? castStart(demoEntry.id, rig.o.hand, lineOut, { from }) : standardStart(rig.o.hand, lineOut, { from });
  const atRest = start.x === rig.o.hand.x && start.y === rig.o.hand.y;
  const kind = (demoEntry ? buildCast(demoEntry.id, 0, rig.o.hand, { lineOut }) : standardCast(0, rig.o.hand, { lineOut })).kind;
  const air = from === 'forward' && kind === 'reference';
  reset(atRest ? null : start, air);
  // The false cast's back stroke starts at once, before the still line drops.
  const t0 = rig.time + (air ? 0 : 0.05);
  const base = demoEntry
    ? buildCast(demoEntry.id, t0, rig.o.hand, { lineOut: lineOutOf(rig), from })
    : standardCast(t0, rig.o.hand, { lineOut: lineOutOf(rig), from });
  const back = designedBack(base, backDesign);
  const s = design ? designedCast(back, design, designTravel, designPath) : back;
  ctrl = { at: (t) => s.at(t) };
  // The demo lets go of the line just after the forward stop and pinches it
  // again 0.2 s later: a short shoot (about 0.9 m at 9 m of line) that still
  // turns the leader over; held 0.1 s longer the line outruns the loop. The
  // stop is the cast's own forward stop.
  const stop = s.stops.fwd;
  scriptLine = (t) => (t > stop + 0.1 && t < stop + 0.3 ? 'shoot' : 'hold');
  demoEnd = s.end;
  demoUntil = s.end + 3;
  probe.demo = { kind: s.kind, id: s.id, stop, end: s.end, from: air ? 'forward' : 'pickup' };
  castResult.tip = 0;
  castResult.lands = null;
  castResult.from = s.stops.fwdStart;
  castResult.backFrom = s.stops.liftEnd;
  castResult.backTip = 0;
}

// ---- drawing between sim states ----------------------------------------------

// The state before the latest sim step, and the positions actually drawn: a
// blend of that state and the current one by how far the display has run past
// the last step. Drawing only whole steps showed 15 pictures a second at
// quarter speed.
const prev = { n: 0, x: null, y: null, hx: 0, hy: 0 };
const pose = { x: null, y: null, hx: 0, hy: 0, t: 0 };

function keepPrev() {
  if (!prev.x || prev.x.length !== rig.cap) {
    prev.x = new Float64Array(rig.cap);
    prev.y = new Float64Array(rig.cap);
  }
  prev.x.set(rig.x.subarray(0, rig.n));
  prev.y.set(rig.y.subarray(0, rig.n));
  prev.n = rig.n;
  prev.hx = rig.hand.x;
  prev.hy = rig.hand.y;
}

// u = 0 draws the previous state, 1 the current one.
function blendPose(u, dt) {
  const { n, tip, x, y, cap } = rig;
  if (!pose.x || pose.x.length !== cap) {
    pose.x = new Float64Array(cap);
    pose.y = new Float64Array(cap);
  }
  const a = prev.n > 0 && Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 1;
  // Strip and shoot add or remove the node next to the tip, so line nodes are
  // matched counting back from the fly; a node with no earlier self is drawn
  // where it is now.
  const shift = n - prev.n;
  for (let i = 0; i < n; i++) {
    const j = i <= tip ? i : i - shift;
    if (a < 1 && (i <= tip || j > tip)) {
      pose.x[i] = prev.x[j] + (x[i] - prev.x[j]) * a;
      pose.y[i] = prev.y[j] + (y[i] - prev.y[j]) * a;
    } else {
      pose.x[i] = x[i];
      pose.y[i] = y[i];
    }
  }
  pose.hx = a < 1 ? prev.hx + (rig.hand.x - prev.hx) * a : rig.hand.x;
  pose.hy = a < 1 ? prev.hy + (rig.hand.y - prev.hy) * a : rig.hand.y;
  pose.t = rig.time - (1 - a) * dt;
}

// Tension → colour. Log scale, dark teal to cream; the ramp's luminance rises
// monotonically so the strip reads as one quantity.
const RAMP = [
  [34, 52, 64], // slack line still has to show against the night background
  [16, 62, 82],
  [30, 132, 150],
  [127, 211, 227],
  [240, 226, 160],
  [255, 250, 235],
];
function rampColor(T) {
  const u = Math.min(1, Math.max(0, Math.log(Math.max(T, T_LO) / T_LO) / Math.log(T_HI / T_LO)));
  const f = u * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(f));
  const t = f - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// One row per frame: tension by distance out along the line from the tip,
// in BIN-metre columns; the fly's column is marked cream (so line shot or
// stripped moves that edge), the loop white.
function pushKymo(loopNode) {
  const { width: wpx, height: hpx, data } = kymo;
  data.copyWithin(wpx * 4, 0, wpx * (hpx - 1) * 4); // newest row on top
  const { tip, n, segLen, tension } = rig;
  let k = tip;
  let s0 = 0; // arc length at the start of segment k
  let loopCol = -1;
  let flyMarked = false;
  for (let c = 0; c < wpx; c++) {
    const mid = (c + 0.5) * BIN;
    while (k < n - 1 && s0 + segLen[k] < mid) {
      s0 += segLen[k];
      k++;
      if (k === loopNode) loopCol = c;
    }
    const past = k >= n - 1;
    const [r, g, b] = past ? [10, 10, 15] : rampColor(tension[k]);
    data[c * 4] = r;
    data[c * 4 + 1] = g;
    data[c * 4 + 2] = b;
    if (past && !flyMarked) {
      data.set([240, 226, 160], c * 4); // the fly
      flyMarked = true;
      stripReach = Math.max(stripReach, (c + 1) * BIN);
    }
  }
  if (loopCol >= 0) data.set([255, 255, 255], loopCol * 4);
  kymoCanvas.getContext('2d').putImageData(kymo, 0, 0);
}

// ---- view ------------------------------------------------------------------

const WORLD0 = { x0: -13.5, x1: 16, y0: -0.8, y1: 8.2 };
const WORLD = { ...WORLD0 };
// The camera widens to keep a long (shot) line in frame: out quickly, back in
// slowly, never tighter than the starting view.
// On a screen taller than it is wide the whole 29.5 m casting field is a
// strip a hundred pixels high. There the camera holds a fixed 17.5 m window
// instead, at 1.7 times the scale, and pans to keep the caster and the
// line in frame. The scale never changes, so the rod, the loop and the water
// keep one size and only the view slides; when the line is longer than the
// window, the fly's end of it stays in view.
const PORTRAIT_SPAN = 17.5; // the caster and a 15 m landing fit together
const portrait = () => embedded ? window.innerWidth < 600 : window.innerWidth < window.innerHeight;
let camX = null; // centre of the portrait window, metres
function followWorld() {
  // A moment held from the film strip is what the window should show.
  const { n, x, tip } = film.held || rig;
  let lo = FEET - 0.6;
  let hi = FEET + 0.6;
  for (let i = 0; i < n; i++) {
    if (x[i] < lo) lo = x[i];
    if (x[i] > hi) hi = x[i];
  }
  const fly = x[n - 1];
  const half = PORTRAIT_SPAN / 2 - 0.8;
  let tgt;
  if (hi - lo <= 2 * half) tgt = (lo + hi) / 2;
  else tgt = fly < x[tip] ? lo + half : hi - half;
  if (!Number.isFinite(tgt)) return;
  camX = camX === null ? tgt : camX + (tgt - camX) * 0.08;
  WORLD.x0 = camX - PORTRAIT_SPAN / 2;
  WORLD.x1 = camX + PORTRAIT_SPAN / 2;
  resize();
}
// Desktop shows the back and forward casts in one field. Reserve the starting
// line, leader, rod and a short shoot on either side of the hand. Keep any
// extra room a longer manual shoot actually uses until the rig resets.
const desktopPointer = matchMedia('(pointer: fine)');
let desktopField = null;
// Touch screens follow the rod and line to keep the stop readable.
let castWindow = null;
function frameCurrentCast() {
  const subject = film.held || rig;
  const sameSubject = castWindow?.subject === subject;
  const fixed = desktopPointer.matches;
  if (!fixed && !desktopField && sameSubject && castWindow.time === rig.time) return;
  const elapsed = sameSubject ? Math.max(0, rig.time - castWindow.time) : Infinity;
  let left = FEET - 0.5;
  let right = FEET + 0.5;
  let subjectTop = 2;
  for (let i = 0; i < subject.n; i++) {
    left = Math.min(left, subject.x[i]);
    right = Math.max(right, subject.x[i]);
    subjectTop = Math.max(subjectTop, subject.y[i]);
  }
  // The trace stays visible after the rod has moved on. Fit its drawn extent
  // along with the current pose, including a moment held in the film strip.
  for (const trail of [film.path, tipTrail]) {
    for (const point of trail) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      subjectTop = Math.max(subjectTop, point.y);
    }
  }
  if (fixed) {
    const centre = rig.o.hand.x;
    const reach = lineOut + rig.o.leader + rig.o.rodLength + 2;
    const previous = desktopField?.rig === rig ? desktopField : null;
    const radius = Math.max(previous?.radius ?? reach, centre - left, right - centre);
    const top = Math.max(previous?.top ?? WORLD0.y1, subjectTop);
    if (previous && previous.radius === radius && previous.top === top) return;
    desktopField = { rig, centre, radius, top };
    castWindow = null;
    resize();
    return;
  }
  desktopField = null;
  const top = Math.max(5.5, subjectTop);
  const span = Math.max(11.5, right - left + 2);
  const centre = (left + right) / 2;
  const previous = castWindow || { span, centre, top };
  // Ease back in after the line straightens. Clamp the moving centre so the
  // fly and caster stay inside the frame even at the fast end of a stroke.
  const zoomRetention = Math.exp(-1.5 * elapsed);
  const panRetention = Math.exp(-6 * elapsed);
  const width = Math.max(span, span + (previous.span - span) * zoomRetention);
  const middle = Math.max(right + 0.45 - width / 2, Math.min(left - 0.45 + width / 2,
    centre + (previous.centre - centre) * panRetention));
  // The narrow screen has room above and below the line. Fit its horizontal
  // extent with pixel margins for the loop marker, even after a paused resize.
  const narrowSpan = Math.max(6, right - left);
  const retainedSpan = (previous.narrowSpan ?? narrowSpan) - narrowSpan;
  castWindow = { subject, time: rig.time, span: width, centre: middle,
    narrowSpan: narrowSpan + Math.max(0, retainedSpan) * Math.exp(-8 * elapsed),
    narrowCentre: centre, subjectTop,
    top: Math.max(top, top + (previous.top - top) * zoomRetention) };
  WORLD.x0 = middle - width / 2;
  WORLD.x1 = middle + width / 2;
  WORLD.y1 = castWindow.top + 0.8;
  resize();
}
function fitWorld() {
  if (frameCast) return frameCurrentCast();
  if (portrait()) return followWorld();
  if (WORLD.x1 - WORLD.x0 < WORLD0.x1 - WORLD0.x0 - 1e-6) {
    // Back from a portrait window (the phone turned): the full field again.
    WORLD.x0 = WORLD0.x0;
    WORLD.x1 = WORLD0.x1;
    camX = null;
  }
  const { n, x } = rig;
  let lo = WORLD0.x0;
  let hi = WORLD0.x1;
  for (let i = 0; i < n; i++) {
    if (x[i] - 1 < lo) lo = x[i] - 1;
    if (x[i] + 1 > hi) hi = x[i] + 1;
  }
  const ease = (cur, tgt, grow) => cur + (tgt - cur) * (grow ? 0.25 : 0.01);
  const x0 = ease(WORLD.x0, lo, lo < WORLD.x0);
  const x1 = ease(WORLD.x1, hi, hi > WORLD.x1);
  if (Math.abs(x0 - WORLD.x0) > 1e-3 || Math.abs(x1 - WORLD.x1) > 1e-3) {
    WORLD.x0 = x0;
    WORLD.x1 = x1;
    resize();
  }
}
let view = { s: 1, ox: 0, oy: 0, w: 0, h: 0, sideTop: 0, sideBottom: 0, stripTop: 0, stripBottom: 0, tension: true, dpr: 1 };

// A short touch viewport gives the cast the entire area above the hand controls.
const compactCast = matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
const pagesButton = document.getElementById('pages');
const pages = document.getElementById('foot');
function showPages(open) {
  pages.hidden = compactCast.matches && !open;
  pagesButton.setAttribute('aria-expanded', String(open));
}
function applyLayout() {
  document.documentElement.classList.toggle('cast-landscape', compactCast.matches);
  showPages(false);
  resize();
}
pagesButton.addEventListener('click', () => showPages(pages.hidden));
document.addEventListener('pointerdown', e => {
  if (compactCast.matches && !pages.hidden && !pages.contains(e.target) && !pagesButton.contains(e.target)) showPages(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && compactCast.matches && !pages.hidden) {
    showPages(false);
    pagesButton.focus();
  }
});
compactCast.addEventListener('change', applyLayout);

// Layout, top to bottom: side view, the panel (src/panel.js places the tension
// strip, the film strip and its own bar, by what is shown and how tall), then
// the control band (its own band, measured, so buttons never cover the scene).
// The side view takes what the panel leaves. Portrait: it sits under the
// readout at the camera's fixed scale (followWorld), so a box shorter than
// 9 m of that scale puts the top of the sky behind the readout.
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Only resize the backing store when the window changes (fitWorld calls
  // this every frame while the camera eases).
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  const W = WORLD.x1 - WORLD.x0;
  const H = WORLD.y1 - WORLD.y0;
  // The control band's height, measured (it wraps to two rows on a phone).
  const band = document.getElementById('controls').getBoundingClientRect();
  const compact = embedded ? w < 600 : compactCast.matches;
  const avail = embedded ? h : compact ? band.top - 4 : Math.min(h - 64, band.top - 8);
  const sideTop = embedded || w >= h ? 0 : 150; // portrait: below the readout
  const lay = panel.place({ w, h, top: sideTop, bottom: avail, compact });
  const sideBottom = lay.sceneBottom;
  let s = frameCast ? Math.min(w / W, (sideBottom - sideTop) / H) : !portrait() ? Math.min((compact ? band.width : w) / W, (sideBottom - sideTop) / H) : w / W;
  let centreX = WORLD.x0 + W / 2;
  let waterY = sideBottom + s * WORLD.y0;
  if (desktopField) {
    centreX = desktopField.centre;
    waterY = sideBottom - 24;
    s = Math.min((w - 40) / (2 * desktopField.radius),
      (waterY - sideTop - 20) / desktopField.top);
  } else if (frameCast && castWindow && h > w) {
    const padding = 22;
    s = Math.min((w - 2 * padding) / castWindow.narrowSpan,
      (sideBottom - sideTop - 2 * padding) / castWindow.subjectTop);
    centreX = castWindow.narrowCentre;
    waterY = (sideTop + sideBottom + s * castWindow.subjectTop) / 2;
  }
  view = {
    s,
    ox: (!embedded && compactCast.matches ? band.left + band.width / 2 : w / 2) - s * centreX,
    oy: waterY,
    w,
    h,
    sideTop,
    sideBottom,
    stripTop: lay.tensionTop,
    stripBottom: lay.tensionBottom,
    tension: lay.tension,
    dpr,
  };
}
const sx = (x) => view.ox + x * view.s;
const sy = (y) => view.oy - y * view.s;

function draw(loopNode) {
  const { w, h, sideBottom, stripBottom, dpr } = view;
  const { tip, n, segDia, tension } = rig;
  const { x, y } = pose;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0a0a0f';
  ctx.fillRect(0, 0, w, h);

  // Water.
  ctx.fillStyle = '#0f1d24';
  ctx.fillRect(0, sy(0), w, sideBottom - sy(0));
  ctx.strokeStyle = '#2d5866';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, sy(0));
  ctx.lineTo(w, sy(0));
  ctx.stroke();

  if (frameCast) {
    // A metre reference travels with the camera scale, independent of zoom.
    const y = sideBottom - 8;
    ctx.strokeStyle = '#c2d8d1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(12, y - 4);
    ctx.lineTo(12, y);
    ctx.lineTo(12 + view.s, y);
    ctx.lineTo(12 + view.s, y - 4);
    ctx.stroke();
    ctx.fillStyle = '#d9e9e3';
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('1 m', 18 + view.s, y + 4);
  }

  // Fly touchdowns: earlier ones as short ticks, the newest as a cream tick
  // with its distance, set in the water band under it (where line lying on
  // the water can't cross the label), or above the surface if the band is thin.
  for (let k = 0; k < landings.length; k++) {
    const newest = k === landings.length - 1;
    const px = sx(landings[k]);
    ctx.strokeStyle = newest ? '#efe9dc' : '#4b6470';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, sy(0) - (newest ? 12 : 7));
    ctx.lineTo(px, sy(0) + (newest ? 12 : 7));
    ctx.stroke();
    if (!newest) continue;
    const d = landings[k] - FEET;
    const label = d >= 0 ? `${d.toFixed(1)} m` : `${(-d).toFixed(1)} m behind`;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const below = sideBottom - sy(0) >= 34;
    ctx.textBaseline = below ? 'top' : 'bottom';
    ctx.fillStyle = '#EDEDF2'; // 15:1 on the water, 17:1 on the night sky
    ctx.fillText(label, Math.min(w - 50, Math.max(50, px)), below ? sy(0) + 14 : sy(0) - 14);
    ctx.textAlign = 'left';
  }

  // Caster: a standing figure with an upper arm and forearm from the shoulder
  // to the hand. The elbow is placed so both keep their length (it hangs
  // below the line from shoulder to hand), so the hand's travel reads as the
  // arm moving and the rod turning about the hand as the wrist.
  const hx = pose.hx;
  const hy = pose.hy;
  const SH = { x: -0.3, y: 1.45 }, UPPER = 0.33, FORE = 0.33;
  const elbow = (() => {
    const dx = hx - SH.x, dy = hy - SH.y, len = Math.hypot(dx, dy) || 1;
    const d = Math.min(UPPER + FORE - 1e-6, Math.max(Math.abs(UPPER - FORE) + 1e-6, len));
    const along = (d * d + UPPER * UPPER - FORE * FORE) / (2 * d);
    const off = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
    const ux = dx / len, uy = dy / len;
    // The perpendicular that points down: the elbow hangs below the line.
    const flip = -ux <= 0 ? 1 : -1;
    return { x: SH.x + ux * along + uy * off * flip, y: SH.y + uy * along - ux * off * flip };
  })();
  ctx.strokeStyle = '#5b6570';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, view.s * 0.12);
  ctx.beginPath();
  ctx.moveTo(sx(-0.35), sy(0));
  ctx.lineTo(sx(SH.x), sy(SH.y));
  ctx.lineTo(sx(elbow.x), sy(elbow.y));
  ctx.lineTo(sx(hx), sy(hy));
  ctx.stroke();
  ctx.fillStyle = '#5b6570';
  ctx.beginPath();
  ctx.arc(sx(-0.3), sy(1.72), Math.max(4, view.s * 0.13), 0, Math.PI * 2);
  ctx.fill();

  // Line and leader, coloured by tension.
  for (let k = tip; k < n - 1; k++) {
    const [r, g, b] = rampColor(tension[k]);
    ctx.strokeStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.lineWidth = Math.max(1, segDia[k] * 1800);
    ctx.beginPath();
    ctx.moveTo(sx(x[k]), sy(y[k]));
    ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
    ctx.stroke();
  }
  // Fly.
  ctx.fillStyle = '#f0e2a0';
  ctx.beginPath();
  ctx.arc(sx(x[n - 1]), sy(y[n - 1]), 3, 0, Math.PI * 2);
  ctx.fill();
  // Loop marker.
  if (loopNode > 0) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx(x[loopNode]), sy(y[loopNode]), 9, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawArc(drag !== null || (stroker !== null && rig.time < strokeLit));

  // Rod-tip path over the last second, fading with age. Its shape is the
  // casting instructor's diagnostic: a straight path makes a tight loop, a
  // domed path a wide one, a dip a tailing loop.
  // The trail holds whole sim steps; its newest point is ahead of the drawn
  // rod, so the path ends at the drawn tip instead.
  const nowTip = { t: pose.t, x: x[tip], y: y[tip] };
  // Under it, the whole path of the latest cast (src/filmstrip.js keeps and
  // draws it: back stroke dashed, forward solid, an arrowhead at the back
  // stop), so it stays to be read after the bright second has faded. It too
  // ends at the drawn tip.
  film.drawPath(ctx, sx, sy, { until: pose.t, end: nowTip });
  let ends = tipTrail.length;
  while (ends > 0 && tipTrail[ends - 1].t >= pose.t) ends--;
  for (let k = 1; k <= ends; k++) {
    const p0 = tipTrail[k - 1];
    const p1 = k < ends ? tipTrail[k] : nowTip;
    const age = pose.t - p1.t;
    const u = Math.max(0, 1 - age / TRAIL_S);
    ctx.strokeStyle = `rgba(230,228,210,${(0.7 * u).toFixed(3)})`; // rod colour: it is the rod's path
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx(p0.x), sy(p0.y));
    ctx.lineTo(sx(p1.x), sy(p1.y));
    ctx.stroke();
  }

  // Rod, tapering.
  ctx.strokeStyle = '#e6e4d2';
  for (let k = 0; k < tip; k++) {
    ctx.lineWidth = Math.max(1.2, segDia[k] * 420);
    ctx.beginPath();
    ctx.moveTo(sx(x[k]), sy(y[k]));
    ctx.lineTo(sx(x[k + 1]), sy(y[k + 1]));
    ctx.stroke();
  }

  // Tension strip: x = position along the line from rod tip (left) to fly
  // (right); time runs down, newest at top. Only the line's own reach is
  // drawn, so the strip's columns are as wide as the screen allows.
  if (!view.tension) return; // hidden in the panel (its default in the short landscape layout)
  const top = view.stripTop;
  const pad = 12;
  const imgTop = top + 30;
  const imgBot = stripBottom - 26;
  const reach = Math.min(kymo.width * BIN, Math.max(stripReach, lineOutOf(rig) + rig.o.leader) + 0.6);
  const cols = Math.min(kymo.width, Math.ceil(reach / BIN));
  ctx.imageSmoothingEnabled = false;
  if (imgBot - imgTop > 8) ctx.drawImage(kymoCanvas, 0, 0, cols, KYMO_ROWS, pad, imgTop, w - pad * 2, imgBot - imgTop);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#c2cbd0'; // 12:1 on --bg
  // Title at the left, the colour key at the right: the line's colour is the
  // quantity the whole picture is about, so it gets a labelled scale.
  const secs = (KYMO_ROWS / 60).toFixed(0);
  const narrow = w < 560;
  const title = narrow ? `Tension · last ${secs} s ↓` : `Line tension, tip → fly · last ${secs} s, newest at top`;
  ctx.textAlign = 'left';
  ctx.fillText(title, pad, top + 20);
  const keyW = narrow ? 64 : 110;
  const hiLbl = `${T_HI} N`;
  const loLbl = `${T_LO} N`;
  const hiW = ctx.measureText(hiLbl).width;
  const loW = ctx.measureText(loLbl).width;
  const keyX = w - pad - hiW - 8 - keyW;
  if (keyX - loW - 8 > pad + ctx.measureText(title).width + 16) {
    for (let px = 0; px < keyW; px++) {
      const T = T_LO * Math.pow(T_HI / T_LO, px / (keyW - 1));
      const [r, g, b] = rampColor(T);
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.fillRect(keyX + px, top + 9, 1, 12);
    }
    ctx.fillStyle = '#c2cbd0';
    ctx.textAlign = 'right';
    ctx.fillText(loLbl, keyX - 8, top + 20);
    ctx.textAlign = 'left';
    ctx.fillText(hiLbl, keyX + keyW + 8, top + 20);
  }
  // Distance ticks under the strip, in metres out from the rod tip.
  const pxPerM = (w - pad * 2) / (cols * BIN);
  const stepM = pxPerM * 2 >= 44 ? 2 : pxPerM * 5 >= 44 ? 5 : 10;
  ctx.strokeStyle = '#4b6470';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#c2cbd0';
  ctx.textAlign = 'center';
  const maxM = cols * BIN;
  for (let m = 0; m <= maxM + 1e-6; m += stepM) {
    const px = pad + m * pxPerM;
    ctx.beginPath();
    ctx.moveTo(px, imgBot);
    ctx.lineTo(px, imgBot + 5);
    ctx.stroke();
    const last = m + stepM > maxM;
    const lbl = m === 0 ? 'tip' : last ? `${m} m` : `${m}`;
    ctx.textAlign = m === 0 ? 'left' : last && px > w - pad - 30 ? 'right' : 'center';
    ctx.fillText(lbl, m === 0 ? pad : Math.min(px, w - pad), imgBot + 20);
  }
  ctx.textAlign = 'left';
}

// The casting arc: a caster's clock face around the grip, drawn from the rod
// on the water (0°) to past the back stop. Its two marks are the stroke's
// stops (forward at 62°, about 11 o'clock; back at 120°, 1 o'clock), and the
// bead is where the rod butt points now. It is the drag's mapping made
// visible: drag right and the bead runs forward round the arc. It brightens
// while the rod is being driven by hand.
const ARC_LO = 0;
const ARC_HI = (140 * Math.PI) / 180;
const STOPS = [62, 120].map((d) => (d * Math.PI) / 180);
function drawArc(active) {
  const cx = sx(pose.hx);
  const cy = sy(pose.hy);
  const R = Math.min(110, Math.max(30, view.s * 1.6)); // inside the rod's 2.7 m
  ctx.lineCap = 'round';
  ctx.strokeStyle = active ? '#4f7f8e' : '#26343d';
  ctx.lineWidth = active ? 3 : 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, -ARC_HI, -ARC_LO); // canvas y is down: rod angle a draws at -a
  ctx.stroke();
  ctx.strokeStyle = active ? '#9fb4bd' : '#4b6470';
  ctx.lineWidth = 2;
  for (const a of STOPS) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (R - 6), cy - Math.sin(a) * (R - 6));
    ctx.lineTo(cx + Math.cos(a) * (R + 6), cy - Math.sin(a) * (R + 6));
    ctx.stroke();
  }
  const a = Math.min(ARC_HI, Math.max(ARC_LO, rig.hand.a));
  ctx.fillStyle = active ? '#e6e4d2' : '#7d8a92';
  ctx.beginPath();
  ctx.arc(cx + Math.cos(a) * R, cy - Math.sin(a) * R, active ? 6 : 4.5, 0, Math.PI * 2);
  ctx.fill();
}

// ---- loop -------------------------------------------------------------------

// Readout: line out as a header, then four speeds as bars on one shared
// 0-40 m/s scale with a peak-hold tick each. The number is the held peak:
// a stroke's top speeds last a tenth of a second, too short to read live.
// The rod tip's track carries the 22-26 m/s band of filmed casts
// (docs/models.md), so a hand-made stroke can be judged against it.
const V_MAX = 40;
const HOLD_S = 4; // the peak holds long enough to read after the fly lands, then falls
const FALL = 12; // m/s per second
const READ_ROWS = [
  ['tip', 'rod tip', [22, 26]],
  ['loop', 'loop', null],
  ['leg', 'fly leg', null],
  ['fly', 'fly', null],
];
const meter = {};
{
  const hd = document.createElement('div');
  hd.className = 'hd';
  hd.innerHTML = '<span>line <b id="r-out"></b> m</span><span>peak m/s</span>';
  read.append(hd);
  for (const [k, label, ref] of READ_ROWS) {
    const l = document.createElement('span');
    l.className = 'meter-label';
    l.textContent = label;
    const trk = document.createElement('div');
    trk.className = 'trk';
    if (ref) {
      const r = document.createElement('div');
      r.className = 'ref';
      r.style.left = `${(ref[0] / V_MAX) * 100}%`;
      r.style.width = `${((ref[1] - ref[0]) / V_MAX) * 100}%`;
      trk.append(r);
    }
    const bar = document.createElement('div');
    bar.className = 'bar';
    const pk = document.createElement('div');
    pk.className = 'pk';
    trk.append(bar, pk);
    const v = document.createElement('span');
    v.className = 'v';
    read.append(l, trk, v);
    meter[k] = { bar, pk, v, peak: 0, at: -Infinity, shown: '' };
  }
}
const outEl = document.getElementById('r-out');
const pct = (v) => `${(Math.min(V_MAX, Math.max(0, v)) / V_MAX) * 100}%`;
function put(k, v, t) {
  const m = meter[k];
  const live = Number.isFinite(v) ? v : 0;
  if (live >= m.peak) {
    m.peak = live;
    m.at = t;
  } else if (t - m.at > HOLD_S) {
    m.peak = Math.max(live, m.peak - FALL / 60);
  }
  m.bar.style.width = pct(live);
  m.pk.style.left = pct(m.peak);
  const txt = m.peak >= 0.05 ? m.peak.toFixed(1) : '–';
  if (txt !== m.shown) m.v.textContent = m.shown = txt;
}

let last = performance.now();
function frame(now) {
  const dtReal = Math.min(0.05, (now - last) / 1000);
  last = now;
  const dt = 1 / 60; // fixed sim step; slow motion advances it less often
  let steps = 0;
  // Paused: the clock stops accumulating, so the picture holds and no time is owed on resume.
  if (!paused) frame.acc = (frame.acc || 0) + dtReal * playback;
  while (frame.acc >= dt && steps < 3) {
    keepPrev();
    rig.lineHand = held.shoot ? 'shoot' : held.strip ? 'strip' : scriptLine ? scriptLine(rig.time) : 'hold';
    step(rig, dt, film.tap(ctrl.at, rig));
    if (mouseMode) wheelQuiet();
    trackFly(rig);
    if (rig.time > castResult.from) castResult.tip = Math.max(castResult.tip, speed(rig, rig.tip));
    else if (rig.time > castResult.backFrom) castResult.backTip = Math.max(castResult.backTip, speed(rig, rig.tip));
    film.step(rig);
    if (probe.onStep) probe.onStep(rig);
    frame.acc -= dt;
    steps++;
  }
  if (steps === 3) frame.acc = 0;
  // Dropped frames: the sim is behind the clock, so draw its newest state.
  blendPose(steps === 3 ? 1 : frame.acc / dt, dt);
  // Demo stays lit while its cast plays: at quarter speed the pickup takes
  // half a second to move the rod a pixel, and the press has to show at once.
  btn.demo.classList.toggle('held', demoEnd !== null && rig.time < demoEnd);

  // The loop: look for it in the direction the rod last drove the line.
  const dir = rig.hand.a > Math.PI / 2 ? -1 : 1;
  const loopNode = findLoop(rig, dir);
  if (steps > 0) {
    tipTrail.push({ t: rig.time, x: rig.x[rig.tip], y: rig.y[rig.tip] });
    while (tipTrail.length && rig.time - tipTrail[0].t > TRAIL_S) tipTrail.shift();
    pushKymo(loopNode);
    if (loopNode > 0) loopTrack.push({ t: rig.time, x: rig.x[loopNode] });
    else loopTrack.length = 0;
    while (loopTrack.length > 8) loopTrack.shift();
  }
  let loopV = NaN;
  let legV = NaN;
  if (loopTrack.length >= 6) {
    const a = loopTrack[0];
    const b = loopTrack[loopTrack.length - 1];
    loopV = Math.abs(b.x - a.x) / (b.t - a.t);
  }
  if (loopNode > 0) {
    let sum = 0;
    for (let i = loopNode; i < rig.n; i++) sum += speed(rig, i);
    legV = sum / (rig.n - loopNode);
  }
  const simT = rig.time;
  if (!paused) {
    put('tip', speed(rig, rig.tip), simT);
    put('loop', loopV, simT);
    put('leg', legV, simT);
    put('fly', speed(rig, rig.n - 1), simT);
  }
  const out = lineOutOf(rig).toFixed(1);
  if (outEl.textContent !== out) outEl.textContent = out;
  fitWorld();
  draw(loopNode);
  film.overlay(ctx, view); // a held moment, over the live scene
  requestAnimationFrame(frame);
}

// ---- input --------------------------------------------------------------------

// While a demo plays, its button pauses and resumes it; R then Demo starts it over.
btn.pause.onclick = () => setPaused(!paused);
btn.demo.onclick = () => { if (!toggleDemoPause()) startDemo(); };

let stroker = null;
let strokeLit = 0; // sim time until which a keyed stroke lights the arc
function stroke(kind) {
  strokeLit = rig.time + 1.2;
  scriptLine = null;
  demoEnd = null;
  demoUntil = null;
  setPaused(false);
  mcast = null;
  armDrag = null;
  if (!stroker) {
    stroker = makeStroker({ ...rig.hand });
    const sk = stroker;
    ctrl = { at: (t) => sk.at(t) };
  }
  // The pickup. The demo's cast starts with the rod tip at the water; a hand
  // cast starts with the rod at rest above it. Drop with the rod already low
  // puts the tip at the water, in the demo cast's starting pose, and Back from
  // there is that cast's own pickup: the lift running into the back cast.
  const c = pathCast();
  const h = stroker.at(rig.time);
  if (c.start && c.start.a < 0) {
    if (kind === 'down' && h.a < LOW) return stroker.moveTo(c.start, rig.time, 0.6);
    if (kind === 'back' && Math.abs(h.a - c.start.a) < 0.04 && Math.hypot(h.x - c.start.x, h.y - c.start.y) < 0.05) {
      const t0 = rig.time;
      return stroker.follow((t) => c.at(t - t0), t0, t0 + c.stops.back);
    }
  }
  stroker.command(kind, rig.time);
}
const LOW = (16 * Math.PI) / 180; // at or below the lowered rod (12°) and the rod at rest (15°)
btn.reset.onclick = () => reset();
for (const kind of ['back', 'forward', 'down']) btn[kind].onclick = () => stroke(kind);
function showSpeed() {
  btn.slow.setAttribute('aria-pressed', String(playback < 1));
  btn.slow.title = `Playback at ${SPEED_LABEL[playback]}; press for slower`;
  if (!embedded) btn.slow.innerHTML = `${SPEED_LABEL[playback]} <kbd>S</kbd>`;
}
btn.slow.onclick = () => {
  playback = SPEEDS[(SPEEDS.indexOf(playback) + 1) % SPEEDS.length];
  showSpeed();
};
showSpeed();

// Line hand: hold Strip (↑) to pull line in, hold Shoot (Space) to let go.
// Either one takes the line hand back from the demo.
function lineHand(kind, on) {
  held[kind] = on;
  btn[kind].classList.toggle('held', on);
  if (on) { scriptLine = null; demoUntil = null; setPaused(false); }
}
for (const kind of ['strip', 'shoot']) {
  const b = btn[kind];
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture(e.pointerId);
    lineHand(kind, true);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => lineHand(kind, false));
  for (const type of ['keydown', 'keyup']) b.addEventListener(type, (e) => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) lineHand(kind, type === 'keydown');
  });
  b.addEventListener('blur', () => lineHand(kind, false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
addEventListener('keyup', (e) => {
  if (e.code === 'ArrowUp') lineHand('strip', false);
  else if (e.code === 'Space') lineHand('shoot', false);
});
addEventListener('blur', () => {
  lineHand('strip', false);
  lineHand('shoot', false);
});

// Escape also releases a held film-strip moment (src/filmstrip.js). Note whether
// one was held before any handler runs, so one press does one thing.
let escapeHadHold = false;
addEventListener('keydown', (e) => { if (e.code === 'Escape') escapeHadHold = !!film.heldFrame; }, true);

addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target === pagesButton || pages.contains(e.target)) return;
  const rodKeys = { ArrowLeft: 'back', ArrowRight: 'forward', ArrowDown: 'down' };
  if (rodKeys[e.code]) {
    e.preventDefault();
    stroke(rodKeys[e.code]);
  } else if (e.code === 'ArrowUp') {
    e.preventDefault();
    lineHand('strip', true);
  } else if (e.code === 'Space') {
    e.preventDefault();
    // During a demo Space pauses and resumes; otherwise it is the line hand letting go.
    if (!toggleDemoPause()) lineHand('shoot', true);
  } else if (e.code === 'Escape') {
    if (!escapeHadHold && !(compactCast.matches && !pages.hidden)) toggleDemoPause();
  } else if (e.code === 'KeyP') {
    e.preventDefault();
    btn.pause.click();
  } else if (e.code === 'KeyD') btn.demo.click();
  else if (e.code === 'KeyS') btn.slow.click();
  else if (e.code === 'KeyR') btn.reset.click();
});

// Drag works like a lever, anywhere on the screen: left swings the rod back,
// right swings it forward, relative to where the drag began. Pointing at the
// rod's angle made touch players cover the caster with their finger; a
// relative drag leaves the finger free to sit in the tension strip (the
// natural thumb zone in portrait). A third of the screen width spans the
// full casting arc, low on the water to the back stop.
const ARC = (108 * Math.PI) / 180;
let drag = null;
// The cast whose hand path a ?drag=path drag follows: the demo's, for the line
// that is out now (to the nearest quarter metre, since shooting changes it).
let pathCastFor = null, pathCastIs = null;
function pathCast() {
  const out = Math.round(lineOutOf(rig) * 4) / 4;
  if (pathCastFor !== out) {
    pathCastFor = out;
    pathCastIs = demoEntry ? buildCast(demoEntry.id, 0, rig.o.hand, { lineOut: out }) : standardCast(0, rig.o.hand, { lineOut: out });
  }
  return pathCastIs;
}
let touchStart = null;
let armDrag = null;
function beginDrag(e, startX) {
  canvas.setPointerCapture(e.pointerId);
  stroker = null;
  scriptLine = null;
  demoEnd = null;
  demoUntil = null;
  setPaused(false);
  if (dragArm) {
    if (!armDrag) {
      armDrag = makeArmDrag({ ...rig.hand }, pathCast());
      armDrag.st.t = rig.time;
    }
    ctrl = { at: (t) => armDrag.at(t) };
    drag = { id: e.pointerId, x0: startX, arm: armDrag, dir: null };
    canvas.classList.add('dragging');
    return;
  }
  const sv = dragPath ? makePathServo({ ...rig.hand }, pathCast(), { stops: dragStops }) : makeServo({ ...rig.hand });
  sv.st.t = rig.time;
  ctrl = { at: (t) => sv.at(t) }; // keeps holding the last aim after release
  drag = { id: e.pointerId, x0: startX, a0: rig.hand.a, sv };
  canvas.classList.add('dragging');
}
// ?mouse=click and ?mouse=move (src/mouse.js): the scroll wheel is the arm,
// the button or a move to the right the wrist. The back cast stays on Back.
const mouseMode = ['click', 'move'].includes(params.get('mouse')) ? params.get('mouse') : null;
const snapS = params.has('snap') ? clampNum(Number(params.get('snap')), 0.08, 0.6, 0.25) : undefined;
let mcast = null;
const rodUp = () => rig.hand.a > (80 * Math.PI) / 180;
const mouseActive = () => mcast && ['ready', 'stroke', 'snap'].includes(mcast.st.phase);
function startMouseStroke(mode = mouseMode) {
  stroker = null;
  armDrag = null;
  scriptLine = null;
  demoEnd = null;
  demoUntil = null;
  setPaused(false);
  const opts = { mode, snap: snapS };
  // In move mode give room to flick right before the end-of-path safety rail snaps.
  if (mode === 'move') opts.snapAlong = 0.85;
  const mc = makeMouseCaster({ ...rig.hand }, pathCast(), opts);
  mc.at(rig.time);
  mcast = mc;
  castResult.tip = 0;
  castResult.lands = null;
  castResult.from = rig.time;
  ctrl = { at: (t) => mc.at(t) };
  return mc;
}
let flickRun = null; // the pointer's run to the right: { x, t } where it began
// A wheel gesture: events closer than GESTURE_GAP ms apart, so a trackpad
// swipe and the momentum scroll after it are one gesture. A new gesture with
// the rod low makes the back cast (the standard pickup from the water); with
// the rod up it begins the forward stroke. The rest of a gesture that made a
// back cast is spent, so its momentum cannot start the forward stroke.
const GESTURE_GAP = 150;
let lastWheel = -Infinity, spent = false, lastWheelSim = -Infinity;
// The wheel going quiet ends the forward stroke: the wrist snaps, unless the
// button is held (?mouse=click), where letting go is the snap. Counted in sim
// time, so in slow motion, where the wheel turns as slowly as the picture
// moves, the wait is as long in the cast as at full speed.
const WHEEL_QUIET = 0.22; // s of sim time
function wheelQuiet() {
  if (mcast && mcast.st.phase === 'stroke' && !mcast.st.held && mcast.st.target > 0 && rig.time - lastWheelSim > WHEEL_QUIET) mcast.snapWrist(rig.time);
}
// With the rod low: after a forward cast, put the tip on the water for the
// next pickup; otherwise make the back cast (from the water, the pickup).
// So the wheel runs a cycle: back cast, forward cast, rod down, back cast...
function lowInput() {
  const afterForward = mcast && ['stopped', 'lower', 'done'].includes(mcast.st.phase);
  stroke(afterForward ? 'down' : 'back');
}
// `px` of scroll; `fresh` when it begins a gesture (a turn of the wheel, a swipe).
function scrollInput(px, fresh) {
  if (fresh) spent = false;
  if (spent) return;
  if (!mouseActive()) {
    if (!fresh) return;
    if (!rodUp()) {
      lowInput();
      spent = true;
      return;
    }
    startMouseStroke();
    mcast.begin();
  } else if (mcast.st.phase === 'ready') mcast.begin();
  mcast.scroll(px, rig.time);
  lastWheelSim = rig.time;
}
// Touch: a swipe of one or two fingers, either way, is a turn of the wheel,
// the first finger's travel counted. Lifting the fingers ends the stroke.
const TOUCH_GAIN = 2; // wheel px per px of finger: a 400 px swipe on a phone is the standard stroke's 800
const TOUCH_SLOP = 6; // px a finger moves before it is a swipe, not a tap
const touches = new Map(); // pointerId -> last { x, y }
let swipe = null; // { lead: pointerId, moved, fresh }
if (mouseMode) {
  canvas.style.touchAction = 'none';
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey) return; // a pinch
    const now = performance.now();
    const fresh = now - lastWheel > GESTURE_GAP;
    lastWheel = now;
    scrollInput(Math.max(Math.abs(e.deltaY), Math.abs(e.deltaX)) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1), fresh);
  }, { passive: false });
}
function touchDown(e) {
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!swipe) swipe = { lead: e.pointerId, moved: 0, fresh: true };
}
function touchMove(e) {
  const was = touches.get(e.pointerId);
  if (!was) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!swipe || e.pointerId !== swipe.lead) return;
  const d = Math.hypot(e.clientX - was.x, e.clientY - was.y);
  if (swipe.fresh) {
    swipe.moved += d;
    if (swipe.moved < TOUCH_SLOP) return;
    swipe.fresh = false;
    scrollInput(swipe.moved * TOUCH_GAIN, true);
  } else scrollInput(d * TOUCH_GAIN, false);
}
function touchUp(e) {
  if (!touches.delete(e.pointerId)) return;
  if (swipe && e.pointerId === swipe.lead) {
    const next = touches.keys().next();
    swipe = next.done ? null : { ...swipe, lead: next.value };
  }
  if (!touches.size && mcast && mcast.st.phase === 'stroke' && !mcast.st.held && mcast.st.target > 0) mcast.snapWrist(rig.time);
}
// ?voice=1 (src/voice.js, src/mic.js): one spoken WUMP a stroke. The onset
// starts it, loudness is the hand's speed, the P cut-off is the wrist snap.
// With the rod low a WUMP is the back cast, as a turn of the wheel is in
// ?mouse; with the rod up it is the forward stroke. The mic starts on the
// first click or key in the scene (browsers start audio only from a gesture);
// that first click does nothing else.
const voiceMode = params.get('voice') === '1';
const voiceOpts = {};
if (params.has('onsetdb')) voiceOpts.onsetDb = clampNum(Number(params.get('onsetdb')), 4, 40, 12);
if (params.has('dropdb')) voiceOpts.dropDb = clampNum(Number(params.get('dropdb')), 6, 40, 15);
if (params.has('gaindb')) voiceOpts.gainDb = clampNum(Number(params.get('gaindb')), -12, 24, 0);
const voice = { mic: null, state: 'off', detector: null, control: null, log: [], enable: null, restart: null, testWhump: null };
const micPlate = document.getElementById('mic');
const MIC_LABEL = { off: 'Enable mic', asking: 'Mic…', on: 'Listening', suspended: 'Tap to resume', wump: 'Whump', denied: 'Mic blocked', none: 'No mic' };
function showMic(s) {
  voice.state = s;
  const shown = s === 'on' && voice.control?.stroke ? 'wump' : s;
  micPlate.hidden = false;
  micPlate.dataset.state = shown;
  if (micPlate.textContent !== MIC_LABEL[shown]) micPlate.textContent = MIC_LABEL[shown];
}
if (voiceMode) {
  voice.detector = makeWumpDetector(voiceOpts);
  voice.control = makeVoiceControl({
    now: () => rig.time,
    rodUp,
    backCast: () => stroke('back'),
    startForward: () => startMouseStroke('voice'),
    snap: snapS,
    rate: () => playback,
    opts: voiceOpts,
  });
  showMic('off');
  let simClock = 0;
  const onFrame = (db, t, dt, info) => {
    simClock = Math.max(simClock, t);
    for (const ev of voice.detector.push(db, t, dt, info?.peak || 0)) {
      const kind = voice.control.event(ev);
      if (ev.type !== 'level') {
        voice.log.push({ ...ev, sim: rig.time, stroke: kind ?? null, a: (rig.hand.a * 180) / Math.PI });
        if (voice.log.length > 64) voice.log.shift();
        showMic(voice.state);
      }
    }
  };
  voice.enable = () => {
    if (voice.mic && !['denied', 'none', 'off'].includes(voice.state)) {
      voice.mic.resume();
      return;
    }
    voice.mic = startMic({ onFrame, onState: showMic });
  };
  voice.restart = () => {
    voice.mic?.stop();
    voice.mic = startMic({ onFrame, onState: showMic });
  };
  let testTimer = null;
  voice.testWhump = () => {
    clearInterval(testTimer);
    setPaused(false);
    const floor = voice.detector.st.floor ?? -58;
    const frames = syntheticWhump({ floor, peak: Math.min(-10, floor + 34), swell: 0.3, dt: 0.01 });
    // Prime floor if history is empty so onset triggers cleanly.
    if (voice.detector.st.floor === null) onFrame(floor, (simClock += 0.01), 0.01, { peak: 0.001 });
    let idx = 0;
    testTimer = setInterval(() => {
      if (idx >= frames.length) {
        clearInterval(testTimer);
        testTimer = null;
        return;
      }
      const f = frames[idx++];
      simClock += f.dt;
      const peak = Math.pow(10, f.db / 20);
      onFrame(f.db, simClock, f.dt, { peak });
    }, 10);
  };
  micPlate.addEventListener('click', (e) => {
    e.stopPropagation();
    voice.enable();
  });
  // Capture phase, so the click that starts the mic reaches nothing else.
  const gesture = (e) => {
    if (e.type === 'pointerdown' && e.target === micPlate) return;
    if (voice.mic && !['denied', 'none', 'off'].includes(voice.state)) return voice.mic.resume();
    if (e.type === 'pointerdown' && e.target !== canvas) return;
    if (e.type === 'pointerdown') e.stopPropagation();
    voice.enable();
  };
  addEventListener('pointerdown', gesture, true);
  addEventListener('keydown', gesture, true);
}
canvas.addEventListener('pointerdown', (e) => {
  if (mouseMode && e.pointerType === 'touch') return touchDown(e);
  if (mouseMode && e.pointerType !== 'touch') {
    if (e.button !== 0) return;
    // ?mouse=click: with the rod low a click does what a turn of the wheel
    // does (lowInput).
    if (mouseMode === 'click' && !mouseActive() && !rodUp()) return lowInput();
    if (mouseMode === 'click' && !mouseActive() && rodUp()) startMouseStroke();
    if (mcast) mcast.press(rig.time);
    return;
  }
  if (frameCast && e.pointerType === 'touch') {
    if (e.isPrimary) touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
  } else beginDrag(e, e.clientX);
});
canvas.addEventListener('pointermove', (e) => {
  if (mouseMode && e.pointerType === 'touch') return touchMove(e);
  if (mouseMode === 'move' && e.pointerType !== 'touch' && mouseActive()) {
    // A quick move to the right: FLICK.px of travel at FLICK.speed px/s or faster.
    const now = performance.now();
    if (!flickRun || e.movementX <= 0) flickRun = { x: e.clientX, t: now };
    const run = e.clientX - flickRun.x, secs = Math.max(1e-3, (now - flickRun.t) / 1000);
    if (run >= FLICK.px && run / secs >= FLICK.speed) {
      flickRun = null;
      mcast.flick(rig.time);
    }
  }
  if (touchStart && touchStart.id === e.pointerId) {
    const dx = Math.abs(e.clientX - touchStart.x);
    const dy = Math.abs(e.clientY - touchStart.y);
    if (Math.max(dx, dy) < 6) return;
    if (dx > dy) beginDrag(e, touchStart.x);
    touchStart = null;
  }
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.arm) {
    const dx = e.clientX - drag.x0;
    if (!drag.dir) {
      if (Math.abs(dx) < 8) return;
      drag.dir = dx < 0 ? 'back' : 'fwd';
      if (drag.dir === 'fwd') {
        drag.arm.beginForward(rig.time);
        castResult.tip = 0;
        castResult.lands = null;
        castResult.from = rig.time;
      }
    }
    if (drag.dir === 'back') {
      const spanPx = Math.max(160, view.w * 0.22);
      drag.arm.dragBack(Math.max(0, -dx) / spanPx, rig.time);
    } else {
      const spanPx = Math.max(180, view.w * 0.24);
      drag.arm.dragForward((Math.max(0, dx) / spanPx) * drag.arm.fwdTotal, rig.time);
    }
    return;
  }
  const gain = ARC / Math.max(240, view.w / 3);
  const want = drag.a0 - (e.clientX - drag.x0) * gain;
  const got = drag.sv.setTarget(want);
  // Held at a stop: the drag starts again from here, so turning back answers at once.
  if (dragStops && got !== want) {
    drag.x0 = e.clientX;
    drag.a0 = got;
  }
});
const endDrag = (e) => {
  if (mouseMode && e.pointerType === 'touch') return touchUp(e);
  if (mouseMode && e.pointerType !== 'touch' && mcast && e.type === 'pointerup') mcast.release(rig.time);
  if (touchStart?.id === e.pointerId) touchStart = null;
  if (drag && e.pointerId === drag.id) {
    if (drag.arm) {
      if (drag.dir === 'fwd') drag.arm.releaseForward(rig.time);
      else if (drag.dir === 'back') drag.arm.releaseBack(rig.time);
    }
    drag = null;
    canvas.classList.remove('dragging');
  }
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// Probe handle for headless checks: the rig, the positions drawn this frame,
// and an optional onStep(rig) called after every sim step.
const probe = { get rig() { return rig; }, get ctrl() { return ctrl; }, get pose() { return pose; }, get view() { return view; }, get playingDemo() { return demoPlaying(); }, get paused() { return paused; }, onStep: null, demo: null, film, panel,
  // For the designer page (design.html): the stroke the demo casts, the demo
  // cast's own forward stroke to draw beside it, and a way to cast.
  get stroke() { return design; },
  set stroke(pts) { design = pts; },
  get travel() { return designTravel; },
  set travel(pts) { designTravel = pts; },
  get path() { return designPath; },
  set path(pts) { designPath = pts; },
  // 'pickup' or 'forward' (?from=forward): where the next demo's back cast starts.
  get from() { return demoFrom; },
  set from(v) { demoFrom = v === 'forward' ? 'forward' : 'pickup'; },
  get result() { return castResult; },
  get speed() { return playback; },
  get mouse() { return mcast; },
  get armDrag() { return armDrag; },
  get voice() { return voiceMode ? voice : null; },
  set backDesign(value) { backDesign = value; },
  ownStroke(back = false) {
    const opts = { lineOut, from: demoFrom };
    const c = demoEntry ? buildCast(demoEntry.id, 0, rig.o.hand, opts) : standardCast(0, rig.o.hand, opts);
    const ref = strokeReference(c, back);
    if (!back) {
      // The forward curves stay independent, including for a very narrow back
      // arc. Only the angles drawn on the dial follow the edited back stop.
      const moved = designedBack(c, backDesign);
      ref.startDeg = moved.at(moved.stops.fwdStart).a * 180 / Math.PI;
      ref.stopDeg = moved.at(moved.stops.fwd).a * 180 / Math.PI;
      ref.lowDeg = moved.at(moved.end).a * 180 / Math.PI;
    }
    return ref;
  },
  cast() { setPaused(false); startDemo(); } };
window.__cast = probe;

addEventListener('resize', resize);
new ResizeObserver(resize).observe(document.getElementById('controls'));
applyLayout();
reset();
requestAnimationFrame(frame);
