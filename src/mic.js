// The microphone as a level envelope for ?voice=1 (src/voice.js).
//
// Follows Psychodeli's mic input (psychodeli-webgl-port js/enhanced-audio-
// analyzer.js, js/lib/audio-permission-manager.js, js/ui/audio-ui.js):
//   - the AudioContext is made and resumed inside the user's gesture, before
//     getUserMedia is awaited, because Safari and iOS only start audio from a
//     gesture and the await would leave it;
//   - echo cancellation, noise suppression and auto gain are off: auto gain
//     flattens loudness, and loudness is the stroke's speed here;
//   - NotAllowedError is the denied path, shown as a short state;
//   - any later gesture resumes a context the system suspended (iOS does on
//     backgrounding), since a resume outside a gesture is a no-op there.
//
// startMic({ onFrame, onState }) must be called from a gesture handler. It
// reads the level every FRAME_MS: onFrame(db, t, dt) gets the RMS level in dB
// re full scale of the samples since the last read, the audio clock t and the
// frame length dt (s). onState(s) gets 'asking', 'on', 'denied', 'none'
// (no mic or no secure context) or 'off'.
export const FRAME_MS = 10; // ~100 Hz envelope: a P closes in a few ms, and the drop is judged over 40 ms

export function startMic({ onFrame, onState }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
    onState('none');
    return null;
  }
  const ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const mic = { ctx, stream: null, timer: null, state: 'asking',
    // Call from every later gesture: heals a context the system suspended.
    resume() { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    stop() {
      clearInterval(mic.timer);
      mic.stream?.getTracks().forEach((tr) => tr.stop());
      ctx.close().catch(() => {});
      set('off');
    },
  };
  const set = (s) => { mic.state = s; onState(s); };
  set('asking');
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
    .then((stream) => {
      mic.stream = stream;
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 2048; // 43 ms at 48 kHz: room for a late timer tick
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      let last = ctx.currentTime;
      mic.timer = setInterval(() => {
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
        for (let i = buf.length - n; i < buf.length; i++) s += buf[i] * buf[i];
        onFrame(10 * Math.log10(s / n + 1e-20), t, Math.min(dt, buf.length / ctx.sampleRate));
      }, FRAME_MS);
      stream.getAudioTracks()[0]?.addEventListener('ended', () => mic.stop());
      set('on');
    })
    .catch((err) => {
      ctx.close().catch(() => {});
      set(err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'denied' : 'none');
    });
  return mic;
}
