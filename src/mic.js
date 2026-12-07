// The microphone as a level envelope for ?voice=1 (src/voice.js).
//
// Follows Psychodeli's mic input (psychodeli-webgl-port js/enhanced-audio-
// analyzer.js, js/lib/audio-permission-manager.js, js/ui/audio-ui.js):
//   - the AudioContext is made and resumed inside the user's gesture, before
//     getUserMedia is awaited, AND resumed again once getUserMedia resolves,
//     because Safari/Chrome can suspend the context across the permission prompt;
//   - the AnalyserNode feeds a muted GainNode connected to ctx.destination so
//     WebKit/Safari and Chromium always pull samples through the audio graph
//     instead of returning digital zeros;
//   - echo cancellation, noise suppression and auto gain are off: auto gain
//     flattens loudness, and loudness is the stroke's speed here; falls back
//     to plain { audio: true } if the browser rejects those constraints;
//   - NotAllowedError is the denied path, shown as a short state;
//   - any later gesture resumes a context the system suspended (iOS does on
//     backgrounding), since a resume outside a gesture is a no-op there.
//
// startMic({ onFrame, onState }) must be called from a gesture handler. It
// reads the level every FRAME_MS: onFrame(db, t, dt, info) gets the RMS level
// in dB re full scale of the samples since the last read, the audio clock t,
// the frame length dt (s), and diagnostic info { peak, rms, ctxState, wave }.
// onState(s) gets 'asking', 'on', 'suspended', 'denied', 'none' (no mic or no
// secure context) or 'off'.
export const FRAME_MS = 10; // ~100 Hz envelope: a P closes in a few ms, and the drop is judged over 40 ms

export function startMic({ onFrame, onState }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
    onState('none');
    return null;
  }
  const ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  const diag = {
    ctxState: ctx.state,
    sampleRate: ctx.sampleRate || 0,
    deviceLabel: '',
    frames: 0,
    nonZeroFrames: 0,
    lastDb: -200,
    lastPeak: 0,
    lastAt: 0,
    error: null,
  };

  const mic = {
    ctx,
    stream: null,
    timer: null,
    state: 'asking',
    diag,
    // Call from every later gesture: heals a context the system suspended.
    resume() {
      if (ctx.state === 'suspended') {
        ctx.resume()
          .then(() => {
            diag.ctxState = ctx.state;
            if (ctx.state === 'running' && mic.stream && mic.state === 'suspended') set('on');
          })
          .catch(() => {});
      } else if (ctx.state === 'running' && mic.stream && mic.state === 'suspended') {
        set('on');
      }
    },
    stop() {
      clearInterval(mic.timer);
      mic.timer = null;
      mic.stream?.getTracks().forEach((tr) => tr.stop());
      mic.stream = null;
      ctx.close().catch(() => {});
      diag.ctxState = 'closed';
      set('off');
    },
  };
  const set = (s) => {
    mic.state = s;
    onState(s);
  };
  set('asking');

  const requestStream = () =>
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .catch((err) => {
        if (err && (err.name === 'OverconstrainedError' || err.name === 'TypeError')) {
          return navigator.mediaDevices.getUserMedia({ audio: true });
        }
        throw err;
      });

  requestStream()
    .then(async (stream) => {
      if (mic.state === 'off') {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      mic.stream = stream;
      const track = stream.getAudioTracks()[0];
      diag.deviceLabel = track?.label || 'Default microphone';
      diag.sampleRate = ctx.sampleRate || track?.getSettings?.().sampleRate || 0;

      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 2048; // 43 ms at 48 kHz: room for a late timer tick
      an.smoothingTimeConstant = 0;
      // Pull the graph through a muted gain node into destination so Safari/WebKit
      // and Chromium always pump live samples into the AnalyserNode.
      const sink = ctx.createGain();
      sink.gain.value = 0;
      src.connect(an);
      an.connect(sink);
      sink.connect(ctx.destination);

      // Re-resume after the async permission prompt; if still suspended, report it
      // honestly instead of showing "Listening" while silently dropping frames.
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {}
      }
      diag.ctxState = ctx.state;
      ctx.addEventListener?.('statechange', () => {
        diag.ctxState = ctx.state;
        if (mic.stream) {
          if (ctx.state === 'running' && mic.state === 'suspended') set('on');
          else if (ctx.state === 'suspended' && mic.state === 'on') set('suspended');
        }
      });

      const buf = new Float32Array(an.fftSize);
      let last = ctx.currentTime;
      mic.timer = setInterval(() => {
        diag.ctxState = ctx.state;
        if (ctx.state !== 'running') return;
        const t = ctx.currentTime;
        const dt = t - last;
        if (dt <= 0) return;
        last = t;
        an.getFloatTimeDomainData(buf);
        // The samples since the last read (the newest are at the end), so the
        // frames tile the signal with no gap or overlap while the timer keeps up.
        const n = Math.max(32, Math.min(buf.length, Math.round(dt * ctx.sampleRate)));
        let s = 0;
        let peak = 0;
        for (let i = buf.length - n; i < buf.length; i++) {
          const v = buf[i];
          s += v * v;
          const av = v < 0 ? -v : v;
          if (av > peak) peak = av;
        }
        const rms = Math.sqrt(s / n);
        const db = 10 * Math.log10(s / n + 1e-20);
        diag.frames++;
        if (peak > 1e-7) diag.nonZeroFrames++;
        diag.lastDb = db;
        diag.lastPeak = peak;
        diag.lastAt = performance.now();
        onFrame(db, t, Math.min(dt, buf.length / ctx.sampleRate), { peak, rms, ctxState: ctx.state });
      }, FRAME_MS);

      track?.addEventListener('ended', () => mic.stop());
      set(ctx.state === 'running' ? 'on' : 'suspended');
    })
    .catch((err) => {
      diag.error = err ? `${err.name || 'Error'}: ${err.message || ''}`.trim() : 'Unknown error';
      ctx.close().catch(() => {});
      diag.ctxState = 'closed';
      set(err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'denied' : 'none');
    });
  return mic;
}
