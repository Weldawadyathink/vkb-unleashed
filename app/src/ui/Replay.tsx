import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronsLeft, ChevronsRight, FileUp, Pause, Play, StepBack, StepForward } from 'lucide-react';
import { ReplayCursor, type Capture } from '../core/replay';
import { Notice } from './shared';

export interface ReplayFile { capture: Capture; name: string }

export function OpenReplay({ open, busy, wait, initial, consumed }: {
  open: (file: ReplayFile) => void; busy: boolean; wait: (busy: boolean) => void; initial?: File[]; consumed: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker>();
  const [error, warn] = useState('');

  const read = (files: File[]) => {
    if (!files.length || busy) return;
    const finish = () => { worker.current?.terminate(); worker.current = undefined; wait(false); };
    warn(''); wait(true);
    try {
      const w = new Worker(new URL('../openCapture.worker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<ReplayFile | { error: string }>) => {
        finish();
        if ('error' in data) warn(data.error);
        else open(data);
      };
      w.onerror = () => { finish(); warn('Unable to read this recording. Check the file and try again.'); };
      w.postMessage(files);
    } catch { finish(); warn('Could not start the recording reader.'); }
  };

  useEffect(() => {
    if (initial) { read(initial); consumed(); }
    return () => worker.current?.terminate();
  }, []);
  return <section className="panel replay-open">
    <div>
      <h2>Replay a recording</h2>
      <p>Open a .vkbtest file or a CSV from Controller tester or Input monitor. Select the matching descriptor JSON with a USB CSV to use the controller’s exact input ranges.</p>
      {error && <Notice kind="warn">{error}</Notice>}
    </div>
    <input ref={input} type="file" hidden multiple accept=".vkbtest,.csv,.json" aria-label="Choose input recording"
      onChange={e => { read(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = ''; }}/>
    <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>{worker.current ? 'Reading…' : 'Open recording'}</button>
  </section>;
}

const seconds = (ms: number) => (ms / 1000).toFixed(3) + ' s';

export function Replay({ file, children }: { file: ReplayFile; children: (player: ReplayCursor, playing: boolean) => ReactNode }) {
  const [player] = useState(() => new ReplayCursor(file.capture));
  const [speed, setSpeed] = useState(1);
  const [playing, play] = useState(false);
  const [target, seek] = useState<number>();
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!playing && target === undefined) return;
    let frame = 0;
    const start = performance.now(), offset = player.time;
    let last = -Infinity, rendered = player.index;
    function update(now: number) {
      const to = target ?? player.position(offset + Math.max(0, now - start) * speed);
      const done = player.advance(to, 512);
      if (target !== undefined && done) { seek(undefined); return; }
      if (player.index >= player.last) { play(false); return; }
      if (player.index !== rendered && now - last >= 33) { last = now; rendered = player.index; redraw(n => n + 1); }
      frame = requestAnimationFrame(update);
    }
    const hide = () => { if (document.hidden) play(false); };
    document.addEventListener('visibilitychange', hide);
    frame = requestAnimationFrame(update);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', hide); };
  }, [player, playing, speed, target]);

  const move = (n: number) => {
    play(false);
    seek(n);
  };
  const at = target ?? player.index;
  const first = at === 0, end = at === player.last;
  return <div className="lab-run">
    <section className="panel">
      <div className="spread">
        <div className="row">
          <span className="pill">Offline replay</span>
          <b>{file.capture.source}</b>
          <small>Sample {at + 1} of {player.last + 1}</small>
        </div>
        <span className="replay-clock">{seconds(file.capture.frames[at].time)} / {seconds(player.duration)}</span>
      </div>
      <input type="range" className="replay-position" aria-label="Recording position" max={player.last} min="0"
        value={at} onChange={e => move(+e.target.value)} disabled={!player.last}/>
      <div className="spread">
        <div className="row">
          <button className="icon-btn" disabled={first} aria-label="First sample" onClick={() => move(0)}><ChevronsLeft/></button>
          <button className="icon-btn" disabled={first} aria-label="Previous sample" onClick={() => move(at - 1)}><StepBack/></button>
          <button className="btn primary" disabled={!player.last || target !== undefined} onClick={() => {
            if (end) player.advance(0);
            play(!playing);
          }}>{playing ? <><Pause/>Pause</> : <><Play/>{end ? 'Replay' : 'Play'}</>}</button>
          <button className="icon-btn" disabled={end} aria-label="Next sample" onClick={() => move(at + 1)}><StepForward/></button>
          <button className="icon-btn" disabled={end} aria-label="Last sample" onClick={() => move(player.last)}><ChevronsRight/></button>
        </div>
        <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(+e.target.value)}>
          {[0.1, 0.25, 0.5, 1, 2, 4, 10].map(n => <option key={n} value={n}>{n}× speed</option>)}
        </select>
      </div>
      <small>{target === undefined ? 'Playback uses recorded times. No input is sent to USB or games.' : 'Rebuilding input history…'}</small>
    </section>
    {file.capture.note && <Notice>{file.capture.note}</Notice>}
    {children(player, playing || target !== undefined)}
  </div>;
}
