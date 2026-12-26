import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { ngContact, ngLayer } from '../core/v20';
import { createGenerator, generatorFields, generatorStatus, removeGenerator, restoreGenerator } from '../core/v20Generator';
import { Settings } from './Settings';
import { V20Records } from './V20Records';

export function V20Generator({ ed, line }: { ed: Pick<Editor, 'block' | 'original' | 'edit'>; line: number }) {
  const b = ed.block, status = generatorStatus(b, line);
  if (status === 'blocked') return null;
  const initial = generatorStatus(ed.original, line);
  const at = ngLayer(line);
  const canReset = (status === 'generator' || initial === 'generator') && initial !== 'blocked' &&
    [ngContact(line), at].some(i => b.subarray(i, i + 3).some((v, k) => v !== ed.original[i + k]));
  return <>
    {status === 'generator' && <>
      <div className="spread"><h3>Virtual data · {line + 1}</h3><code>{hex(b.subarray(at, at + 3))}</code></div>
      <p className="dim">Bias, phase and period occupy the matching virtual line. This line cannot control a separate button.</p>
      <Settings ed={ed} fields={generatorFields(b, line)}/>
    </>}
    <V20Records ed={ed} records={[['contact', line], ['layer', line]]}
      caption="This operation replaces the physical contact and its virtual line. The logical output will stay unchanged."
      primary={status === 'generator'
        ? { name: 'Replace generator with buttons', apply: d => removeGenerator(d, line) }
        : { name: 'Use axis generator', apply: d => createGenerator(d, line) }}
      reset={canReset ? { name: 'Reset generator records', apply: d => restoreGenerator(d, line, ed.original) } : undefined}
      confirm="Apply to both layers"/>
  </>;
}
