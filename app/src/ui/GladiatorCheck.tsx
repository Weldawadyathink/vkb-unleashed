import { useState } from 'react';
import { version } from '../../package.json';
import { Download } from 'lucide-react';
import { reach, travelReading, type HandReading, type TravelOutput } from '../core/gladiatorCheck';
import type { AxisHistory } from '../core/input';
import { download } from '../session';
import { Modal } from './shared';

export function TravelCheck({ outputs, history, mini }: {
  outputs: TravelOutput[]; history: AxisHistory; mini: boolean;
}) {
  const [open, expand] = useState(false);
  let both = 0, outside = 0;
  for (const output of outputs) {
    const status = reach(output, history);
    if (status === 'Both ends') both++;
    if (status === 'Check range') outside++;
  }
  if (!outputs.length) return null;
  return <details className="travel-check" onToggle={e => expand(e.currentTarget.open)}>
    <summary>Travel check · {both} of {outputs.length} reached both ends{outside > 0 && ' · Check range'}</summary>
    {open && <>
      <p className="dim">Move the stick left and right, then forward and back. Twist if unlocked and move the small base wheel.
        {mini && ' Switch the mini-stick to axes and move it in both directions.'} Release spring-loaded controls and check where they settle.</p>
      <div className="travel-grid">
        {outputs.map(output => {
          const { axis, name, status, low, high, scale, latest } = travelReading(output, history);
          const percent = (n: number) => (100 * n / scale).toFixed(1) + '%';
          return <div key={axis} className={status === 'Both ends' ? 'complete' : status === 'Check range' ? 'outside' : ''}>
            <span>{axis} · {name}</span><b>{status}</b>
            {status === 'Check range' ? <small>{low}–{high} · expected 0–{scale}</small> :
              <small>{percent(low)} – {percent(high)} · Now {percent(latest)}</small>}
          </div>;
        })}
      </div>
      <p className="dim">Both ends means 10% or less and 90% or more on the same output. The list covers enabled outputs 1–8 in the original profile. Modes, limits and custom assignments can restrict travel. This check does not calibrate the stick.</p>
    </>}
  </details>;
}

export type PairReading = { source: 'demo' | 'device'; left: HandReading; right: HandReading };

export function CheckReport({ report, close }: { report: PairReading; close: () => void }) {
  const text = JSON.stringify({ schema: 'vkb-unleashed.gladiator-check.v1', version, ...report }, null, 2) + '\n';
  return <Modal title="Both input checks" onClose={close}>
    <p>{report.source === 'demo' ? 'Simulated input.' : 'USB input.'} This snapshot stays fixed while new reports arrive. Close and reopen it to update the results.</p>
    {(['left', 'right'] as const).map(hand => {
      const { axes, contacts, diagram } = report[hand];
      return <section className="pair-inventory" key={hand}>
        <b>{hand === 'left' ? 'Left' : 'Right'} · {diagram.base} · {diagram.grip}</b>
        <div className="spread">
          <span>{axes.filter(a => a.status === 'Both ends').length} of {axes.length} outputs reached both ends</span>
          <span>{contacts ? contacts.filter(c => c.state === 'Both ways').length + ' of ' + contacts.length + ' contacts changed both ways' : 'No physical contact data'}</span>
        </div>
        {axes.some(a => a.status === 'Check range') && <p>Check the output range in the original profile.</p>}
      </section>;
    })}
    <p className="dim">Review before sharing. Includes app version, firmware, diagram choices, axis values and contact activity. Omits device IDs, custom labels, button assignments and raw reports.</p>
    <details><summary>Preview JSON</summary><pre className="pair-check-json">{text}</pre></details>
    <div className="actions"><button className="btn" onClick={close}>Close</button>
      <button className="btn primary" onClick={() => download((report.source === 'demo' ? 'demo-' : '') +
        'gladiator-input-check.json', new TextEncoder().encode(text), 'application/json')}><Download/>Save check JSON</button></div>
  </Modal>;
}
