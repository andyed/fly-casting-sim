// Voice casting (?voice=1): a caster says "whump" for each stroke, and this
// turns the sound into the stroke. One WUMP is one stroke:
//
//   WH, the onset   the stroke starts: the hand moves first, the wrist locked.
//   U, the swell    loudness is the hand's speed; the loudness curve is the
//                   acceleration. A longer, louder WUMP carries the hand farther.
//   P, the cut-off  the stop: the wrist snap fires there (src/mouse.js), so the
//                   stop is never timed separately.
//
// With the rod low a WUMP is the back cast (the sim's own back stroke, or the
// pickup from the water); with the rod up it is the forward stroke, driven
// through the mouse caster. Silence between WUMPs is the pause.
//
// This file holds no browser code: the detector reads a level envelope (dB,
// one frame every ~10 ms) and emits events, and makeVoiceControl maps those
// events onto the casting calls. src/mic.js feeds the envelope from the mic.

// Thresholds, all in dB relative to the adaptive noise floor unless noted.
export const VOICE = {
  // A WUMP starts when the level rises this far above the noise floor. 12 dB
  // is four times the amplitude: well clear of room noise wobbling by a few
  // dB, and still reached by a quiet spoken word at arm's length.
  onsetDb: 12,
  // ...and stays up this long, so a click or a knock on the desk is not a stroke.
  onsetHold: 0.02, // s
  // Below this level (dB re full scale) nothing is a WUMP, so a dead-silent
  // input (a floor near -inf) does not turn hiss into strokes.
  minDb: -65,
  // The floor never goes below this (dB re full scale). A mic that opens on
  // digital silence would otherwise learn a floor near -200 dB, and no sound
  // after a WUMP could ever fall back near it, so no WUMP would end.
  floorMin: -80,
  // The P: the level falls at least dropDb within dropWindow, landing within
  // goneDb of the floor. A spoken P closes the lips and the sound stops in a
  // few ms; the U falling into the M of "whump" drops 10 dB or so but stays
  // well above the floor, so it does not count.
  dropDb: 15,
  dropWindow: 0.04, // s
  goneDb: 15,
  // A WUMP that fades out with no P ends when the level sinks this close to
  // the floor. It still ends the stroke, with a slower wrist (fadeSnap).
  releaseDb: 6,
  // Loudness to hand speed: the drive runs from 0 at releaseDb above the floor
  // to 1 at releaseDb + spanDb. 36 dB covers a murmur to a shout.
  spanDb: 36,
  // The hand at full drive: wheel pixels a second fed to the mouse caster
  // (MOUSE.pxPerPath, 800, is the standard 0.76 m forward path). In node
  // casts on 9 m of line, swells of 0.1 to 0.4 s at drives of 0.3 to 0.6 put
  // 0.1 to 0.7 m on the hand and land 12.0 to 13.7 m; at 4000 a loud 0.4 s
  // WUMP ran the hand its full 1.5 m with the wrist locked and the fly ticked
  // the water behind. At 3000 that WUMP is 1.1 m and lands 8.6 m: still the
  // overpowered stroke it is, without making every loud WUMP one.
  pxPerS: 3000,
  // A fade (no P) is a soft stop: the wrist takes this many times the snap.
  fadeSnap: 1.6,
  // A WUMP held longer than this ends as a fade: someone talking or a noise
  // that rose and stayed.
  maxWump: 2, // s
  // After a stop, no new WUMP for this long: the burst of air as a P is
  // released would otherwise start the next stroke.
  refractory: 0.15, // s
  // How fast the floor follows the room while no WUMP is on: quickly down
  // (the room got quieter), slowly up (so a WUMP's tail is not learned as
  // the floor). Faster up while disarmed, after a long sound, so a new steady
  // noise becomes the floor instead of a string of strokes.
  floorDown: 0.15, // s, time constant
  floorUp: 3, // s
  floorUpDisarmed: 0.5, // s
  // A new WUMP needs the level to have fallen back below onsetDb - armDb.
  armDb: 3,
  // A WUMP with the rod low while a back cast is still under way (sim s since
  // it began) is the forward stroke come early, not another back cast. The
  // pickup from the water takes 1.08 s to the back stop.
  backBusy: 1.2,
  // Optional input gain trim in dB (0 = unity), for quiet mics or headsets.
  gainDb: 0,
  // Diagnostic ring buffer length in frames (~4 s at 100 Hz).
  historyLen: 400,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Generate a synthetic WH-U-P envelope (frames of { db, dt }) for the audio
// diagnostic's "Test whump" button so the pipeline can be verified without
// speaking into a mic.
export function syntheticWhump({ floor = -58, peak = -18, swell = 0.3, dt = 0.01 } = {}) {
  const segs = [
    [0.05, floor + 14, peak - 12], // WH onset
    [swell, peak - 12, peak], // U swell
    [0.02, peak, floor], // P sharp cut-off
    [0.12, floor, floor], // settle
  ];
  const out = [];
  for (const [len, a, b] of segs) {
    const n = Math.max(1, Math.round(len / dt));
    for (let i = 0; i < n; i++) out.push({ db: a + ((b - a) * i) / n, dt });
  }
  return out;
}

// The detector. push(db, t, dt, peakSample) takes one envelope frame (level in
// dB re full scale, its time and length in seconds) and returns the events it
// made, each { type, t, ... }:
//   { type: 'onset', t }               the WH: t is when the level first crossed
//   { type: 'level', t, dt, drive, db } every frame of a WUMP, drive 0..1
//   { type: 'stop', t, kind }          kind 'p' (a sharp cut-off), 'fade' or 'long'
export function makeWumpDetector(opts = {}) {
  const o = { ...VOICE, ...opts };
  const st = { phase: 'idle', floor: null, armed: true, above: null, since: null, stopT: -Infinity, recent: [], peak: -Infinity, lastDb: -200, lastDrive: 0 };
  const history = [];
  const det = {
    st,
    o,
    history,
    configure(patch = {}) {
      if (Number.isFinite(patch.onsetDb)) o.onsetDb = clamp(patch.onsetDb, 4, 40);
      if (Number.isFinite(patch.dropDb)) o.dropDb = clamp(patch.dropDb, 6, 40);
      if (Number.isFinite(patch.gainDb)) o.gainDb = clamp(patch.gainDb, -12, 24);
    },
    push(rawDb, t, dt = 0.01, peakSample = 0) {
      const out = [];
      let db = Number.isFinite(rawDb) ? rawDb + (o.gainDb || 0) : -200;
      if (db > 0) db = 0;
      st.lastDb = db;
      if (st.floor === null) st.floor = Math.max(o.floorMin, db);
      const rel = db - st.floor;
      const record = (evs, drive = 0) => {
        st.lastDrive = drive;
        if (o.historyLen > 0) {
          let evTag = null;
          for (const e of evs) {
            if (e.type === 'onset') evTag = 'onset';
            else if (e.type === 'stop') evTag = e.kind;
          }
          history.push({ t, db, rawDb: Number.isFinite(rawDb) ? rawDb : -200, floor: st.floor, phase: st.phase, drive, peak: peakSample, ev: evTag });
          if (history.length > o.historyLen) history.shift();
        }
        return evs;
      };

      if (st.phase === 'idle') {
        // The floor follows the room only between WUMPs.
        const tau = db < st.floor ? o.floorDown : st.armed ? o.floorUp : o.floorUpDisarmed;
        st.floor = Math.max(o.floorMin, st.floor + (db - st.floor) * Math.min(1, dt / tau));
        if (rel < o.onsetDb - o.armDb) st.armed = true;
        const loud = rel >= o.onsetDb && db >= o.minDb;
        if (loud && st.armed && t - st.stopT >= o.refractory) {
          if (st.above === null) st.above = t;
          if (t - st.above >= o.onsetHold - 1e-9) {
            st.phase = 'wump';
            st.since = st.above;
            st.above = null;
            st.recent = [];
            st.peak = db;
            out.push({ type: 'onset', t: st.since });
          }
        } else st.above = null;
        if (st.phase === 'idle') return record(out, 0);
      }

      // In a WUMP: the floor is held where it was at the onset.
      const r = db - st.floor;
      st.recent.push({ t, db });
      while (st.recent.length && t - st.recent[0].t > o.dropWindow + 1e-9) st.recent.shift();
      let hi = -Infinity;
      for (const s of st.recent) hi = Math.max(hi, s.db);
      st.peak = Math.max(st.peak, db);
      if (hi - db >= o.dropDb && r <= o.goneDb) return record([...out, det.end(t, 'p')], 0);
      if (r <= o.releaseDb) return record([...out, det.end(t, 'fade')], 0);
      const drive = clamp((r - o.releaseDb) / o.spanDb, 0, 1);
      out.push({ type: 'level', t, dt, db, drive });
      if (t - st.since >= o.maxWump) out.push(det.end(t, 'long'));
      return record(out, drive);
    },
    end(t, kind) {
      st.phase = 'idle';
      st.stopT = t;
      st.armed = false;
      return { type: 'stop', t, kind, length: t - st.since, peak: st.peak - st.floor };
    },
  };
  return det;
}

// Detector events to casting calls. `now()` is the sim clock (rig.time), so
// every call is stamped in sim time and slow motion still works. `rodUp()`
// says whether the rod is up (past the vertical, at the back stop);
// `backCast()` plays the back stroke; `startForward()` begins a forward stroke
// and returns its mouse caster (src/mouse.js, mode 'voice'). `snap` is the
// caster's snap time, for the slower snap of a fade. `rate()` is the playback
// speed: the swell's length counts in sim time, so at quarter speed a WUMP
// four times as long, said at the pace of the slow picture, carries the hand
// as far as a normal one does at full speed. (The detector's own windows, the
// onset hold and the P's 40 ms, stay in real time: they are about speech.)
//
// Returns { event(ev), stroke } where event() returns 'back' or 'forward' for
// an onset, and `stroke` is the current WUMP's kind ('back', 'forward', null).
export function makeVoiceControl({ now, rodUp, backCast, startForward, snap = 0.25, rate = () => 1, opts = {} }) {
  const o = { ...VOICE, ...opts };
  let caster = null, backAt = -Infinity;
  const ctl = {
    stroke: null,
    event(ev) {
      if (ev.type === 'onset') {
        const t = now();
        if (!rodUp() && t - backAt >= o.backBusy) {
          backAt = t;
          caster = null;
          backCast();
          return (ctl.stroke = 'back');
        }
        caster = startForward();
        caster.begin();
        return (ctl.stroke = 'forward');
      }
      // A back-cast WUMP's swell and P are spent: the back stroke is the sim's own.
      if (!caster) {
        if (ev.type === 'stop') ctl.stroke = null;
        return;
      }
      if (ev.type === 'level') caster.scroll(ev.drive * o.pxPerS * ev.dt * rate(), now());
      else if (ev.type === 'stop') {
        caster.snapWrist(now(), false, ev.kind === 'p' ? 1 : o.fadeSnap);
        caster = null;
        ctl.stroke = null;
      }
    },
  };
  return ctl;
}
