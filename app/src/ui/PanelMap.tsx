import { memo, useCallback, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Editor } from '../App';
import { axisInfo } from '../core/input';
import type { HardwarePanel, PanelContact } from '../core/panels';
import type { MapGroup } from '../core/controlMap';
import { PanelFace } from './PanelFace';

export const PanelMap = memo(function PanelMap({ panels, groups, ed, held }: {
  panels: HardwarePanel[]; groups: MapGroup[]; ed: Editor; held: string;
}) {
  const [fit, resize] = useState(false);
  const [id, select] = useState('');
  const [ref, focus] = useState<number>();
  const selected = panels.find(p => p.id === id) ?? panels[0];
  const down = new Set(held.split(',').map(Number));
  const current = selected.contacts.find(c => c.kind === 'Line' && down.has(c.number)) ??
    selected.contacts.find(c => c.ref === ref) ?? selected.contacts[0];
  const line = current.kind === 'Line' ? groups.find(g => g.lines.some(l => l.line === current.number))?.lines
    .find(l => l.line === current.number) : undefined;
  const jump = useCallback((contact: PanelContact) => {
    ed.go(contact.kind === 'Line' ? 'buttons' : 'axes', contact.number - 1);
  }, [ed]);
  return <section className="panel module-diagram" aria-label="Panel diagram">
    <div className="row panel-chooser">{panels.map(p => <button key={p.id}
      aria-pressed={p.id === selected.id} onClick={() => { select(p.id); focus(undefined); }}>
      {p.name}
      {p.contacts.some(c => c.kind === 'Line' && down.has(c.number)) && <i aria-label="Contact active"/>}
    </button>)}</div>
    <div className="module-picture">
      <div className={'module-scroll' + (fit ? ' fit' : '')}><PanelFace panel={selected} active={current.ref} held={held} focus={focus} pick={jump}/></div>
      <div className="module-readout">
        <button className="link fit-panel" aria-pressed={fit} onClick={() => resize(!fit)}>{fit ? 'Enlarge panel' : 'Fit full panel'}</button>
        <small>{selected.name} · {current.kind} {current.number}</small>
        <h3>{current.name}</h3>
        <p>{current.kind === 'Line' ? line?.output : axisInfo(ed.block, current.number - 1).name}</p>
        <button className="btn" onClick={() => jump(current)}>Edit {current.kind.toLowerCase()} {current.number}<ArrowRight/></button>
        <p className="dim small">Select a control to edit it. # marks a physical line and AX marks an axis. A dash means the profile has no unique mapping here.</p>
      </div>
    </div>
  </section>;
});
