// Mouse casting (?mouse=click, ?mouse=move): the forward stroke split as a
// caster splits it, the arm and then the wrist.
//
//   The scroll wheel is the arm. Every scroll moves the hand forward along the
//   standard cast's own forward path, as fast as the wheel turns, with the
//   rod's angle held (the wrist locked). Either scroll direction moves it
//   forward, so the wheel's or the trackpad's direction setting does not
//   matter.
//
//   The wrist is a snap of a set size and time: the rod turns from wherever it
//   is to the cast's forward stop in `snap` seconds, its speed peaking late as
//   in a casting stroke, and the hand stops with it. The player times when it
//   comes, not how it ends.
//
//   ?mouse=click: press the button to begin the stroke and let go of it for
//   the snap. A trackpad cannot scroll with the button held, so a stroke the
//   wheel begins (begin()) snaps on the next press instead. Either way the
//   rod is then lowered for you.
//   ?mouse=move: the wheel drives the hand from the first scroll, and a quick
//   move of the mouse to the right, or a click, is the snap.
//
//   In both, a forward stroke the wheel began snaps on its own when the wheel
//   goes quiet (main.js), so a turn of the wheel alone is a forward cast; the
//   rod is lowered after the stop.
//   ?voice=1 (src/voice.js) drives the same caster in mode 'voice': the WUMP's
//   onset is begin(), its loudness the scroll, its cut-off the snap.
//
// The back cast stays on the Back key (or ←).
import { shape } from './stroke.js?v=fd913d8f26';
import { forwardPath } from './design.js?v=0bed4bdf3d';

const deg = (d) => (d * Math.PI) / 180;

export const MOUSE = {
  snap: 0.25, // s the wrist takes to turn the rod to the forward stop, for an arm at refHand
  // The wrist keeps pace with the arm: the snap's time is snap x refHand / the
  // hand's mean speed from the first turn of the wheel to the snap, so a
  // faster turn of the wheel is a faster stroke all through. A mean, not a
  // peak, because a mouse wheel arrives in 100 px notches, often bunched into
  // one busy frame. refHand is the standard stroke's mean hand speed to half
  // its travel (0.38 m in 0.216 s).
  refHand: 1.76, // m/s
  snapMin: 0.15, // s; quicker snaps tail by 1.5 m and more in scripted casts
  snapMax: 0.5, // s
  // With no click or flick, the wrist snaps once the hand is this share of
  // the way along the standard path: the arm leads and the wrist comes in
  // mid-stroke, as in a casting stroke. Scripted, a snap at half the travel
  // lays the line out; one at the end of it, after the arm has stopped, tails.
  snapAlong: 0.5,
  pxPerPath: 800, // wheel pixels that carry the hand the length of the standard path
  handMax: 6, // m/s, as src/caster.js's HUMAN_LIMITS.handSpeed
  lower: 0.8, // s to lower the rod after the stroke
  lowerAfter: 0.05, // s after the stop that ?mouse=click lowers the rod
};

// `snap` fixes the wrist's time (?snap=); left out, it follows the arm's speed.
// In mode 'voice' the P is the stop, so no snap comes on its own halfway.
export function makeMouseCaster(hand, cast, { mode = 'click', snap = null, wn = 40, snapAlong = mode === 'voice' ? 0 : MOUSE.snapAlong } = {}) {
  const path = forwardPath(cast);
  const p0 = path.along(0);
  // The path is the standard cast's, moved to start where the hand is.
  const at0 = (d) => {
    const p = path.along(d);
    return { x: hand.x + p.x - p0.x, y: hand.y + p.y - p0.y };
  };
  const fwdStop = cast.at(cast.stops.fwd).a;
  const castStop = cast.at(cast.stops.fwd), castEnd = cast.at(cast.end);
  const perPx = path.total / MOUSE.pxPerPath;
  // phase: 'ready' (waiting for the stroke), 'stroke' (the wheel drives the
  // hand), 'snap', 'stopped', 'lower', 'done'.
  const st = { phase: mode === 'move' ? 'stroke' : 'ready', held: false, t: null, a: hand.a, d: 0, v: 0, tFirst: null, snapDur: null, target: 0, snapT: null, snapA: null, stopT: null, stopAt: null, lowT: null };

  const caster = {
    st,
    mode,
    // A wheel event of `px` pixels (either sign) at sim time t.
    // The hand goes no farther than the standard stroke's own travel: past it
    // the drawn arm only reaches, and the wrist is what is left to do.
    scroll(px, t) {
      if (st.phase !== 'stroke') return;
      if (st.tFirst === null) st.tFirst = t;
      st.target = Math.min(path.total, st.target + Math.abs(px) * perPx);
    },
    // The wheel began the stroke, with no button down.
    begin() {
      if (st.phase === 'ready') st.phase = 'stroke';
    },
    press(t) {
      if (mode === 'click') {
        if (st.phase === 'ready') {
          st.phase = 'stroke';
          st.held = true;
        } else if (st.phase === 'stroke' && !st.held) caster.snapWrist(t);
      } else if (st.phase === 'stroke') caster.snapWrist(t);
    },
    release(t) {
      if (mode === 'click' && st.phase === 'stroke' && st.held) caster.snapWrist(t);
      st.held = false;
    },
    // The mouse moved to the right quickly (?mouse=move).
    flick(t) {
      if (mode === 'move' && st.phase === 'stroke') caster.snapWrist(t);
    },
    // `inside`: called from at(), which has already brought the state to t.
    // `scale` stretches this stroke's snap (a voice fade's soft stop).
    snapWrist(t, inside = false, scale = 1) {
      if (st.phase !== 'stroke' && st.phase !== 'ready') return;
      if (!inside) caster.at(t);
      // The arm gives way to the wrist: the hand coasts to a stop in a few
      // hundredths of a second, so what turns the rod is the wrist.
      st.target = Math.min(path.total, st.d + Math.max(0, st.v) * 0.03);
      st.phase = 'snap';
      const mean = st.tFirst === null || t <= st.tFirst ? 0 : st.d / (t - st.tFirst);
      // Reward progressive acceleration: blend ending hand speed with mean speed
      // so a textbook slow-start / fast-finish stroke gets a crisp wrist snap.
      const pace = st.tFirst === null ? 0 : Math.max(mean, 0.7 * Math.max(0, st.v) + 0.3 * mean);
      st.snapDur = snap ?? Math.min(MOUSE.snapMax, Math.max(MOUSE.snapMin, (MOUSE.snap * MOUSE.refHand) / Math.max(1e-3, pace)));
      st.snapDur *= Number.isFinite(scale) && scale > 0 ? scale : 1;
      st.snapT = t;
      st.snapA = st.a;
    },
    lowerRod(t) {
      if (st.phase === 'lower' || st.phase === 'done') return;
      const p = at0(st.d);
      st.phase = 'lower';
      st.lowT = t;
      st.stopAt = { a: st.a, x: p.x, y: p.y };
    },
    at(t) {
      if (st.t === null) st.t = t;
      const dt = Math.min(0.01, Math.max(0, t - st.t));
      st.t = t;
      if (st.phase === 'stroke' || st.phase === 'snap') {
        // The hand: a critically damped follower on distance along the path,
        // so separate wheel clicks become one movement, with a hand's top speed.
        const acc = wn * wn * (st.target - st.d) - 2 * wn * st.v;
        st.v = Math.max(-MOUSE.handMax, Math.min(MOUSE.handMax, st.v + acc * dt));
        st.d = Math.max(0, st.d + st.v * dt);
        if (st.phase === 'stroke') {
          if (snapAlong && !st.held && st.d >= snapAlong * path.total) caster.snapWrist(t, true);
        }
      }
      if (st.phase === 'snap') {
        const u = Math.min(1, (t - st.snapT) / st.snapDur);
        st.a = st.snapA + (fwdStop - st.snapA) * shape(u);
        if (u >= 1) {
          // The stop: rod and hand stop together.
          st.phase = 'stopped';
          st.stopT = t;
          st.v = 0;
          st.target = st.d;
        }
      }
      if (st.phase === 'stopped' && t - st.stopT >= MOUSE.lowerAfter) caster.lowerRod(t);
      if (st.phase === 'lower' || st.phase === 'done') {
        // The standard cast's follow-through, from where this stroke stopped,
        // and held there once it is down.
        const u = Math.min(1, (t - st.lowT) / MOUSE.lower);
        const s = (1 - Math.cos(Math.PI * u)) / 2;
        const p = st.stopAt;
        if (u >= 1) st.phase = 'done';
        return { a: p.a + (castEnd.a - castStop.a) * s, x: p.x + (castEnd.x - castStop.x) * s, y: p.y + (castEnd.y - castStop.y) * s };
      }
      const p = at0(st.d);
      return { a: st.a, x: p.x, y: p.y };
    },
  };
  return caster;
}

// How fast the pointer must move right, in px per second of real time, for
// ?mouse=move to read it as the snap, and over how many px.
export const FLICK = { speed: 550, px: 36 }; // responsive to a deliberate flick while ignoring resting drift

