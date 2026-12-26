import { useState } from 'react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { ngContact } from '../core/v20';
import { ngFunction, ngLabel } from '../core/v20Buttons';
import { createEncoder, encoderPair, encoderRoute, encoderSettings, encoderWarnings, followNormal,
  restoreEncoderPair, splitEncoder } from '../core/v20Encoder';
import { Settings } from './Settings';
import { Issues, Modal, Notice } from './shared';

type Action = 'Use encoder pair' | 'Replace with two buttons' | 'Reset pair';
type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;

export function V20Encoder({ ed, line, open, output }: {
  ed: Editable; line: number; open: (n: number) => void; output: (n: number) => void;
}) {
  const [action, confirm] = useState<Action>();
  const b = ed.block, kind = ngFunction(b, 'contact', line);
  if (kind === 'continuation') return <>
    <Notice>This assignment uses more than one record. Change both contacts together.</Notice>
    <button className="link" onClick={() => open(line - 1)}>Edit encoder on contacts {line} and {line + 1}</button>
  </>;
  const status = encoderPair(b, line), initial = encoderPair(ed.original, line);
  if (status === 'blocked') return kind === 'encoder'
    ? <Notice kind="warn">This encoder starts on an even contact. The original data is preserved.</Notice> : null;
  const at = ngContact(line);
  const canReset = (status === 'encoder' || initial === 'encoder') && initial !== 'blocked' &&
    b.subarray(at, at + 6).some((v, i) => v !== ed.original[at + i]);
  const apply = (d: Uint8Array) => {
    if (action === 'Use encoder pair') createEncoder(d, line);
    if (action === 'Replace with two buttons') splitEncoder(d, line);
    if (action === 'Reset pair') restoreEncoderPair(d, line, ed.original);
  };
  const preview = action ? b.slice() : undefined;
  if (preview) apply(preview);
  const verb = status === 'encoder' ? 'Replace with two buttons' : 'Use encoder pair';
  return <>
    {status === 'encoder' && <div className="ng-encoder">
      <div className="spread"><h3>Encoder · {line + 1} + {line + 2}</h3><code>{hex(b.subarray(at, at + 6))}</code></div>
      <Settings ed={ed} fields={encoderSettings(b, line)}/>
      <Issues list={encoderWarnings(b, line)}/>
      {[0, 1, 2].map(slot => {
        const route = encoderRoute(b, line, slot);
        if (route.inactive) return null;
        return <div className="ng-route" key={slot}>
          <div className="spread"><h3>{route.name}</h3>
            {!!slot && (route.matches ? <small>Same as normal</small> :
              <button className="link" onClick={() => ed.edit(d => followNormal(d, line, slot))}>Copy normal output</button>)}
          </div>
          <Settings ed={ed} fields={route.fields}/>
          {!route.useTrim && (route.buttons < 1 || route.buttons > 126
            ? <Notice kind="warn">Choose a first button from 1 to 126.</Notice>
            : <div className="row"><small>Output pair</small>{[route.buttons, route.buttons + 1].map(n =>
              <button className="link" key={n} onClick={() => output(n - 1)}>Button {n}</button>)}</div>)}
        </div>;
      })}
    </div>}
    <div className="row">
      <button className="btn" onClick={() => confirm(verb)}>{verb}</button>
      {canReset && <button className="btn" onClick={() => confirm('Reset pair')}>Reset pair</button>}
    </div>
    {action && preview && <Modal title={action} onClose={() => confirm(undefined)}>
      <p>Review both physical contacts. Virtual and logical outputs will stay unchanged.</p>
      {[line, line + 1].map(i => <div className="ng-route" key={i}>
        <h3>Contact {i + 1}</h3>
        {[b, preview].map((d, j) => <div className="spread" key={j}>
          <span>{j ? 'After' : 'Before'} · {ngLabel(ngFunction(d, 'contact', i))}</span>
          <code>{hex(d.subarray(ngContact(i), ngContact(i) + 3))}</code>
        </div>)}
      </div>)}
      <div className="actions">
        <button className="btn" onClick={() => confirm(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { ed.edit(apply); confirm(undefined); }}>Apply to both contacts</button>
      </div>
    </Modal>}
  </>;
}
