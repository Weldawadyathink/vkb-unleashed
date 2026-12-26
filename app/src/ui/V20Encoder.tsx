import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { ngContact } from '../core/v20';
import { ngFunction } from '../core/v20Buttons';
import { createEncoder, encoderPair, encoderRoute, encoderSettings, encoderWarnings, followNormal,
  restoreEncoderPair, splitEncoder } from '../core/v20Encoder';
import { Settings } from './Settings';
import { V20Records } from './V20Records';
import { Issues, Notice } from './shared';

type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;

export function V20Encoder({ ed, line, open, output }: {
  ed: Editable; line: number; open: (n: number) => void; output: (n: number) => void;
}) {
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
    <V20Records ed={ed} records={[['contact', line], ['contact', line + 1]]}
      caption="Review both physical contacts. Virtual and logical outputs will stay unchanged."
      primary={status === 'encoder'
        ? { name: 'Replace with two buttons', apply: d => splitEncoder(d, line) }
        : { name: 'Use encoder pair', apply: d => createEncoder(d, line) }}
      reset={canReset ? { name: 'Reset pair', apply: d => restoreEncoderPair(d, line, ed.original) } : undefined}
      confirm="Apply to both contacts"/>
  </>;
}
