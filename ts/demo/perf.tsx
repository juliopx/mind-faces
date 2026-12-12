import { useEffect, useRef, useState } from 'react';
import { avatarGpu } from 'mind-faces/avatar';
import { faceLoop } from 'mind-faces/cube';
import { useMessages } from './language.js';

/*
 * The performance overlay (docs/design.md): what the page's frames cost,
 * refreshed twice a second, and the scripted minute of the iPhone bench.
 * - page: frames per second of the page's own rAF, the frames dropped (an interval over 25 ms, a 60 Hz
 *   frame missed) and the worst interval;
 * - faces: the main thread's time the shared loop spent driving every face per frame (mean, worst);
 * - gpu: the backend (webgpu, webgl2, none), body frames per second, exposures per body frame, the
 *   main thread's time encoding them, the targets' and meshes' memory, the canvases and the losses.
 * The bench runs `drive(step)` every 2.5 s for 60 s (the demo cycles its states), then shows the totals.
 */

const BENCH_MS = 60_000;
const BENCH_STEP_MS = 2500;
const DROPPED_MS = 25;

interface Window {
  frames: number;
  dropped: number;
  worst: number;
  loopMs: number;
  loopWorst: number;
}

const fresh = (): Window => ({ frames: 0, dropped: 0, worst: 0, loopMs: 0, loopWorst: 0 });

// The page's GPU, for a remote inspector (Safari's Web Inspector on the iPhone bench).
(window as unknown as { avatarGpu: typeof avatarGpu }).avatarGpu = avatarGpu;

export function PerfOverlay({ open: startOpen = false, bench = false, drive }: { open?: boolean; bench?: boolean; drive?: (step: number) => void }) {
  // Closed by default it is one small button, so it covers none of the page.
  const [open, setOpen] = useState(startOpen || bench);
  const [text, setText] = useState('…');
  const [benching, setBenching] = useState(bench);
  const [result, setResult] = useState<string | null>(null);
  const label = useMessages().perf;
  const totals = useRef<Window & { started: number }>({ ...fresh(), started: 0 });

  useEffect(() => {
    let raf = 0;
    let last: number | null = null;
    let window = fresh();
    let windowStart = performance.now();
    let gpuFrames = 0, gpuExposures = 0, gpuMs = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (last !== null) {
        const gap = now - last;
        const loop = faceLoop().lastFrameMs;
        for (const w of [window, totals.current]) {
          w.frames += 1;
          if (gap > DROPPED_MS) w.dropped += 1;
          w.worst = Math.max(w.worst, gap);
          w.loopMs += loop;
          w.loopWorst = Math.max(w.loopWorst, loop);
        }
      }
      last = now;
      if (now - windowStart < 500) return;
      const gpu = avatarGpu();
      const backend = gpu.backend;
      const stats = backend?.stats;
      const frames = (stats?.frames ?? 0) - gpuFrames, exposures = (stats?.exposures ?? 0) - gpuExposures;
      const ms = (stats?.cpuMs ?? 0) - gpuMs;
      gpuFrames = stats?.frames ?? 0; gpuExposures = stats?.exposures ?? 0; gpuMs = stats?.cpuMs ?? 0;
      const seconds = (now - windowStart) / 1000;
      setText([
        `page   ${(window.frames / seconds).toFixed(0)} fps · dropped ${window.dropped} · worst ${window.worst.toFixed(1)} ms`,
        `faces  ${(window.loopMs / Math.max(1, window.frames)).toFixed(2)} ms/frame · worst ${window.loopWorst.toFixed(2)} ms`,
        `gpu    ${backend === undefined ? 'choosing…' : backend?.kind ?? 'none'} · losses ${gpu.losses.webgpu}/${gpu.losses.webgl2}`,
        `bodies ${(frames / seconds).toFixed(0)}/s · ${frames ? (exposures / frames).toFixed(1) : '0'} exp · ${frames ? (ms / frames).toFixed(2) : '0'} ms`,
        `memory ${((stats?.targetBytes ?? 0) / 1048576).toFixed(1)} MB targets · ${((stats?.canvasBytes ?? 0) / 1048576).toFixed(1)} MB canvases · ${((stats?.meshBytes ?? 0) / 1024).toFixed(0)} KB meshes · ${stats?.surfaces ?? 0} canvases`,
      ].join('\n'));
      window = fresh();
      windowStart = now;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!benching) return;
    totals.current = { ...fresh(), started: performance.now() };
    let step = 0;
    drive?.(step);
    const timer = setInterval(() => { step += 1; drive?.(step); }, BENCH_STEP_MS);
    const end = setTimeout(() => {
      const t = totals.current;
      const seconds = (performance.now() - t.started) / 1000;
      setResult(`minute: ${(t.frames / seconds).toFixed(1)} fps · dropped ${t.dropped} · worst ${t.worst.toFixed(1)} ms · `
        + `faces ${(t.loopMs / Math.max(1, t.frames)).toFixed(2)} ms/frame (worst ${t.loopWorst.toFixed(2)})`);
      setBenching(false);
    }, BENCH_MS);
    return () => { clearInterval(timer); clearTimeout(end); };
  }, [benching, drive]);

  if (!open) {
    return (
      <aside className="perf perf-closed" aria-label={label.label}>
        <button type="button" onClick={() => setOpen(true)}>{label.label}</button>
      </aside>
    );
  }
  return (
    <aside className="perf" aria-label={label.label}>
      {text}
      {result ? `\n${result}` : ''}
      {'\n'}
      <button type="button" disabled={benching} onClick={() => { setResult(null); setBenching(true); }}>
        {benching ? label.benching : label.bench}
      </button>{' '}
      <button type="button" disabled={benching} onClick={() => setOpen(false)}>{label.close}</button>
    </aside>
  );
}
