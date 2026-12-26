import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { version } from '../../package.json';
import { activeRestriction } from '../core/activeSlot';
import { centreDuration, centreOptions, defaultCentres, measureRest, type PairedRest, type RestReading } from '../core/centreCheck';
import { download } from '../session';
import { Modal, Notice, Toggle } from './shared';
import type { OpenWorkspace } from './WorkspaceList';
import './gladiator-centre.css';

function signed(v: number) {
  const rounded = Math.round(v * 10) / 10;
  return (rounded > 0 ? '+' : '') + rounded;
}

function OutputChoices({ label, original, mask, set }: {
  label: string; original: Uint8Array; mask: number; set: (n: number) => void;
}) {
  const outputs = centreOptions(original);
  return <fieldset className="centre-options">
    <legend>{label} outputs</legend>
    {!outputs.length && <small>No enabled outputs with a centre.</small>}
    {outputs.map(({ i, sensor, name }) => <Toggle key={i} checked={!!(mask & 1 << i)}
      label={(i + 1) + ' · ' + name + ' · Sensor ' + (sensor + 1)}
      set={on => set(on ? mask | 1 << i : mask & ~(1 << i))}/>)}
  </fieldset>;
}

function Results({ label, before, after }: { label: string; before: RestReading; after?: RestReading }) {
  const stats = (r: RestReading) => r.reports + ' reports over ' + r.spanMs + ' ms';
  return <section className="centre-side" aria-label={label + ' centre readings'}>
    <h3>{label}</h3>
    <p className="dim">First · {stats(before)}{after && <><br/>Return · {stats(after)}</>}</p>
    {(before.spanMs < centreDuration / 2 || after && after.spanMs < centreDuration / 2) &&
      <p className="dim">Reports covered less than half a sample. Check the input stream before interpreting this result.</p>}
    <div className="centre-rows">
      {before.axes.map((a, i) => {
        const b = after?.axes[i];
        return <div key={a.axis}>
          <b>{a.axis} · {a.name}</b><small>0–{a.scale}</small>
          <span>First offset</span><b>{signed(a.offset)}</b>
          {b && <><span>Return offset</span><b>{signed(b.offset)}</b>
            <span>Mean change</span><b>{signed(b.mean - a.mean)}</b></>}
          <span>Spread</span><b>{a.span}{b && ' → ' + b.span}</b>
        </div>;
      })}
    </div>
  </section>;
}

function Countdown() {
  const [remaining, show] = useState(centreDuration / 1000);
  useEffect(() => {
    const timer = setInterval(() => show(n => Math.max(n - 1, 0)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span role="status">Measuring both sticks · {remaining} s</span>;
}

export default function GladiatorCentre({ left, right, close }: { left: OpenWorkspace; right: OpenWorkspace; close: () => void }) {
  const [before, first] = useState<PairedRest>();
  const [after, second] = useState<PairedRest>();
  const [running, run] = useState(false);
  const [error, warn] = useState('');
  const [originals] = useState(() => [left.session.original, right.session.original]);
  const [lm, selectLeft] = useState(() => defaultCentres(originals[0], left.session.layout?.gladiator?.mini));
  const [rm, selectRight] = useState(() => defaultCentres(originals[1], right.session.layout?.gladiator?.mini));
  const [sources] = useState(() => [left.session.transport, right.session.transport]);
  const [l, r] = sources;
  const demo = left.session.source === 'demo';
  const blocked = left.gone || right.gone ? 'A stick disconnected. Reconnect both sticks and start a new check.' :
    left.busy || right.busy ? 'A controller is busy. Finish the current operation and start again.' :
    l !== left.session.transport || r !== right.session.transport ? 'A stick reconnected. Reopen this check.' :
    activeRestriction(l) || activeRestriction(r) ||
    (originals[0] !== left.session.original || originals[1] !== right.session.original ? 'A profile changed. Reopen this check.' : '');
  useEffect(() => {
    if (blocked) {
      run(false);
      first(undefined);
      second(undefined);
      return;
    }
    if (!running) return;
    const failure = (message: string) => { warn(message); run(false); };
    const cancel = measureRest({ original: originals[0], mask: lm, transport: l }, { original: originals[1], mask: rm, transport: r }, result => {
      const issue = activeRestriction(l) || activeRestriction(r);
      if (issue) { failure(issue); return; }
      if (before) second(result);
      else first(result);
      run(false);
    }, failure);
    const visibility = () => {
      if (document.hidden) { cancel(); failure('Keep this window visible during measurement. Try again.'); }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { cancel(); document.removeEventListener('visibilitychange', visibility); };
  }, [blocked, running, l, r, originals, before, lm, rm]);
  const text = before && JSON.stringify({ schema: 'vkb-unleashed.gladiator-centre.v1', version, source: left.session.source,
    durationMs: centreDuration, first: before, returned: after }, null, 2) + '\n';
  return <Modal title="Return to centre" onClose={close} wide>
    <p>{demo && <b>Simulated input. </b>}Only enabled primary outputs configured with a centre in the stored profiles are included.
      Switch both mini-sticks to axes to include their movement. This measures output after curves, trim and deadzones.
      It does not change calibration.</p>
    {blocked ? <Notice kind="warn">{blocked}</Notice> : <>
      {!before && !running && <details>
        <summary>Choose axes · {centreOptions(originals[0]).filter(a => lm & 1 << a.i).length} left · {centreOptions(originals[1]).filter(a => rm & 1 << a.i).length} right</summary>
        <p className="dim">Sensor 4 normally drives the base wheel and starts unchecked. Adjust for custom routing or a locked twist.</p>
        <div className="centre-results">
          <OutputChoices label="Left" original={originals[0]} mask={lm} set={selectLeft}/>
          <OutputChoices label="Right" original={originals[1]} mask={rm} set={selectRight}/>
        </div>
      </details>}
      {(!lm || !rm) && <Notice kind="warn">Choose at least one centred output on each stick.</Notice>}
      <p>{running ? 'Keep both sticks still until the reading finishes.' : !before ?
        'Let go of both sticks. Measure three seconds at rest.' :
        'Move both sticks through their travel. Release them, let them settle, then measure the return for three seconds.'}</p>
      {error && <Notice kind="warn">{error}</Notice>}
      <div className="row">
        {running ? <><Countdown/><button className="btn" onClick={() => run(false)}>Stop measurement</button></> :
          <button className="btn primary" disabled={!lm || !rm} onClick={() => { warn(''); second(undefined); run(true); }}>
            {!before ? 'Measure at rest' : after ? 'Repeat return' : 'Measure return'}
          </button>}
        {before && !running && <button className="btn" onClick={() => { first(undefined); second(undefined); warn(''); }}>Start over</button>}
      </div>
      {before && <>
        <p className="dim">All values are axis counts. Offset shows how far the average is above (+) or below (−) the two middle counts.
          Spread is the highest reading minus the lowest. Mean change compares the two averages.
          Different output ranges can give different counts for the same movement.</p>
        <div className="centre-results">
          <Results label="Left" before={before.left} after={after?.left}/>
          <Results label="Right" before={before.right} after={after?.right}/>
        </div>
        {!running && <details><summary>Preview centre JSON</summary>
          <p className="dim">Includes the app version, source, axis numbers, names, sensor routes, counts and statistics.
            No USB identifiers or raw reports are included.</p><pre className="pair-check-json">{text}</pre></details>}
      </>}
    </>}
    <div className="actions"><button className="btn" onClick={close}>Close</button>
      {!blocked && !running && text && <button className="btn" onClick={() => download((demo ? 'demo-' : '') +
        'gladiator-centre.json', new TextEncoder().encode(text), 'application/json')}><Download/>Save centre JSON</button>}</div>
  </Modal>;
}
