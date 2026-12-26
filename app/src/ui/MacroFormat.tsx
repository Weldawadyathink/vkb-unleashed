import { useState } from 'react';
import { planConversion } from '../core/macroFormat';
import { enabled, hasLegacyMarker, validMarker } from '../core/macros';
import { Modal, Notice, Toggle } from './shared';
import type { MacroDraft } from './useMacroDraft';

export function MacroFormat({ bank, done }: { bank: MacroDraft; done: () => void }) {
  const [reviewed, accept] = useState(false);
  const { block, legacy } = bank;
  const { next, sets, changes, invalid } = planConversion(block, legacy);
  const current = legacy ? 'Legacy' : 'Current', target = legacy ? 'Current' : 'Legacy';
  const apply = (data: Uint8Array) => { bank.replace(data, !legacy); done(); };
  return <Modal title="Macro timing format" onClose={() => bank.show(undefined)} wide>
    <p>Reading as <b>{current}</b> · Macros {enabled(block, legacy) ? 'enabled' : 'disabled'}. Raw .mcr files have no explicit version.</p>
    {!legacy && hasLegacyMarker(block) && <Notice kind="warn">The first press (370 ms) could also be an older bank’s enable marker. If this came from older firmware, read it as legacy first.</Notice>}
    {validMarker(block, !legacy) && <div className="row">
      <button className="btn" onClick={() => apply(block)}>Read as {target.toLowerCase()}</button>
      <small>Keep every byte. This changes how the editor reads the timing sets and enable switch.</small>
    </div>}
    <h3>Convert to {target.toLowerCase()} timing</h3>
    <p>Keep actions and row options. The converted draft starts disabled. {legacy ?
      'VKBDevCfg rounds down to 10 ms ticks and changes a 10 / 10 result to 100 / 100.' :
      'Each set uses the closest of 32 legacy combinations by press and release duration.'}</p>
    <div className="table-scroll"><table className="lines macro-convert" aria-label="Timing conversion preview">
      <caption>Press / release in milliseconds</caption>
      <thead><tr><th>Set</th><th>{current}</th><th>{target}</th><th>Result</th></tr></thead>
      <tbody>{sets.map(({ from, to, changed, valid }, i) => <tr key={i} className={changed ? 'changed' : undefined}>
        <td>{i + 1}</td><td>{from.press} / {from.release} ms</td><td>{to.press} / {to.release} ms</td>
        <td>{valid ? changed ? <b>Changed</b> : 'Exact' : <b>Zero press</b>}</td>
      </tr>)}</tbody>
    </table></div>
    {!!invalid && <Notice kind="warn">Set a positive press time before using a set with a zero-length press.</Notice>}
    {!!changes && <Toggle checked={reviewed} set={accept} label={'I reviewed the changes to ' + changes + (changes === 1 ? ' timing set.' : ' timing sets.')}/>}
    <div className="actions">
      <button className="btn" onClick={() => bank.show(undefined)}>Cancel</button>
      <button className="btn primary" disabled={!!changes && !reviewed} onClick={() => apply(next)}>Convert to {target.toLowerCase()} timing</button>
    </div>
  </Modal>;
}
