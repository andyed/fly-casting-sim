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
//   ?mouse=move: the wheel drives the hand from the first scroll, a quick move
//   of the mouse to the right is the snap, and a click lowers the rod.
//   ?voice=1 (src/voice.js) drives the same caster in mode 'voice': the WUMP's
//   onset is begin(), its loudness the scroll, its cut-off the snap, and the
//   rod is lowered after the stop as in ?mouse=click.
//
// The back cast stays on the Back key (or ←).
import { shape } from './stroke.js?v=24f1ab3274';
import { forwardPath } from './design.js?v=cae61a0076';

const deg = (d) => (d * Math.PI) / 180;

export const MOUSE = {
  snap: 0.25, // s the wrist takes to turn the rod to the forward stop
  pxPerPath: 800, // wheel pixels that carry the hand the length of the standard path
  maxTravel: 1.5, // m, the farthest the hand goes along (and past) the path
  handMax: 6, // m/s, as src/caster.js's HUMAN_LIMITS.handSpeed
  lower: 0.8, // s to lower the rod after the stroke
  lowerAfter: 0.05, // s after the stop that ?mouse=click lowers the rod
};

export function makeMouseCaster(hand, cast, { mode = 'click', snap = MOUSE.snap, wn = 40 } = {}) {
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
  const st = { phase: mode === 'move' ? 'stroke' : 'ready', held: false, t: null, a: hand.a, d: 0, v: 0, target: 0, snapT: null, snapA: null, stopT: null, stopAt: null, lowT: null };

  const caster = {
    st,
    mode,
    // A wheel event of `px` pixels (either sign) at sim time t.
    scroll(px, t) {
      if (st.phase !== 'stroke' && st.phase !== 'snap') return;
      st.target = Math.min(MOUSE.maxTravel, st.target + Math.abs(px) * perPx);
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
      } else if (st.phase === 'stroke' || st.phase === 'stopped') caster.lowerRod(t);
    },
    release(t) {
      if (mode === 'click' && st.phase === 'stroke' && st.held) caster.snapWrist(t);
      st.held = false;
    },
    // The mouse moved to the right quickly (?mouse=move).
    flick(t) {
      if (mode === 'move' && st.phase === 'stroke') caster.snapWrist(t);
    },
    // `dur` overrides the snap time for this stroke (a voice fade's soft stop).
    snapWrist(t, dur = snap) {
      if (st.phase !== 'stroke' && st.phase !== 'ready') return;
      caster.at(t);
      st.phase = 'snap';
      st.snapT = t;
      st.snapA = st.a;
      st.snapDur = Number.isFinite(dur) && dur > 0 ? dur : snap;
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
      if (st.phase === 'stopped' && (mode === 'click' || mode === 'voice') && t - st.stopT >= MOUSE.lowerAfter) caster.lowerRod(t);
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
export const FLICK = { speed: 600, px: 24 };

