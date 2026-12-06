// A pool of worker threads that each run casts with src/caster-run.js.
// Results come back in task order whatever the number of workers.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { runCaster } from '../src/caster-run.js';

if (!isMainThread && workerData === 'caster-pool') {
  parentPort.on('message', ({ id, opts, rig, noGravity, shoot, moments }) => {
    let res;
    try { res = runCaster(opts, { rig, noGravity, shoot, moments }); } catch (e) { res = { error: String(e) }; }
    parentPort.postMessage({ id, res });
  });
}

export const defaultJobs = () => Math.max(1, Math.min(30, os.availableParallelism() - 2));

export function makePool(jobs = defaultJobs()) {
  const workers = [];
  const idle = [];
  const queue = [];
  const pump = () => {
    while (idle.length && queue.length) {
      const w = idle.pop();
      const job = queue.shift();
      w.once('message', ({ res }) => { idle.push(w); job.resolve(res); pump(); });
      w.postMessage({ id: 0, opts: job.opts, rig: job.rig, noGravity: job.noGravity, shoot: job.shoot, moments: job.moments });
    }
  };
  for (let i = 0; i < jobs; i++) {
    const w = new Worker(new URL(import.meta.url), { workerData: 'caster-pool' });
    workers.push(w);
    idle.push(w);
  }
  return {
    run: (opts, rig) => new Promise((resolve) => { queue.push({ opts, rig, resolve }); pump(); }),
    all: (list) => Promise.all(list.map((t) => new Promise((resolve) => { queue.push({ opts: t.opts ?? t, rig: t.rig, noGravity: t.noGravity, shoot: t.shoot, moments: t.moments, resolve }); pump(); }))),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}

// The robustness family: powers x pauses about a stroke.
export const FAMILY = [];
for (const pm of [0.85, 1, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY.push({ pm, pauseAdd });
// The fifteen strokes scripts/figures.mjs uses: five powers x three pauses.
export const FAMILY15 = [];
for (const pm of [0.85, 0.92, 1, 1.08, 1.15]) for (const pauseAdd of [-0.08, 0, 0.08]) FAMILY15.push({ pm, pauseAdd });
export const withFamily = (opts, f) => ({ ...opts, power: (opts.power ?? 0.7) * f.pm, pauseAdd: (opts.pauseAdd ?? 0) + f.pauseAdd });

export function stats(rows, keys) {
  const o = {};
  for (const k of keys ?? Object.keys(rows[0])) {
    const a = rows.map((r) => r[k]).filter(Number.isFinite);
    o[k] = a.length ? { mean: a.reduce((x, y) => x + y, 0) / a.length, min: Math.min(...a), max: Math.max(...a), n: a.length } : { mean: NaN, min: NaN, max: NaN, n: 0 };
  }
  return o;
}
