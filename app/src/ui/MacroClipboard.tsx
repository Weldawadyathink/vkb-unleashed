import { useCallback, useState } from 'react';
import { copyMacros, endOfChain, pasteMacros, type MacroCopy } from '../core/macroClipboard';
import { columns, MACRO_COUNT, macroOptions, sameBank, stepInfo, timing } from '../core/macros';
import { maxMacro } from '../core/outputs';
import { RangeClipboard, type ClipboardSlot } from './RangeClipboard';
import { Issues, Notice, Toggle } from './shared';
import type { MacroDraft } from './useMacroDraft';

const slot: ClipboardSlot<MacroCopy> = {};

export function MacroClipboard({ bank, profile, source, select }: {
  bank: MacroDraft; profile?: Uint8Array; source: string; select: (n: number) => void;
}) {
  const { block, row } = bank;
  const [keep, preserve] = useState(true);
  const total = profile ? maxMacro(profile) : MACRO_COUNT;
  const capture = useCallback((first: number, last: number) => {
    const data = copyMacros(block, first, last, bank.legacy);
    return { data, detail: data.rows.length + (first === last ? ' row' : ' rows') +
      ' · ' + data.sets.size + (data.sets.size === 1 ? ' timing set' : ' timing sets') };
  }, [block, bank.legacy]);
  const preview = useCallback((copy: MacroCopy, dest: number) => {
    const { next, occupied, lines, callers, outside, changed, relocated, truncated, issues } =
      pasteMacros(block, copy, dest, keep, profile, bank.legacy);
    if (sameBank(next, block)) throw new Error('The destination already matches the copy.');
    const warnings: string[] = [];
    if (occupied.length) warnings.push('Replaces existing macros ' + occupied.join(', ') + '.');
    if (lines.length) warnings.push('Assigned logical lines ' + lines.join(', ') + ' will use the pasted actions.');
    if (callers.length) warnings.push('Other macros calling these rows · ' + callers.join(', '));
    if (outside.length) warnings.push('Check calls to destination macros outside this range · ' + outside.join(', '));
    if (changed.length) warnings.push(changed.length === 1 ?
      'Timing set ' + (changed[0] + 1) + ' will use the copied durations. No other sequence uses this set.' :
      'Timing sets ' + changed.map(i => i + 1).join(', ') + ' will use the copied durations. No other sequence uses these sets.');
    if (truncated) warnings.push('The last copied row continues outside the selection. The pasted sequence will end here.');
    if (!keep) warnings.push('Actions use the existing destination timing sets. Durations may change.');
    return { next, details: <>
      <Notice>Review all actions before enabling this bank. {relocated > 0 && 'Calls within the copy follow the pasted rows.'}</Notice>
      <Issues list={[...warnings, ...issues.errors, ...issues.warnings]}/>
      <div className="table-scroll"><table className="lines">
        <thead><tr><th aria-label="Macro">#</th><th>New actions</th><th>Press / release</th></tr></thead>
        <tbody>{copy.rows.map((_, n) => {
          const i = dest + n, opts = macroOptions(next, i), times = timing(next, opts.set, bank.legacy);
          const steps = columns.map(col => stepInfo(next, i, col, bank.legacy)).filter(s => s.kind !== 'auto');
          return <tr key={i}><td>{i + 1}</td>
            <td>{steps.map(step => step.label).join(' → ') || 'Empty'}{opts.next && ' → Continue'}</td>
            <td>Set {opts.set + 1} · {times.press} / {times.release} ms</td></tr>;
        })}</tbody>
      </table></div>
    </> };
  }, [block, keep, profile, bank.legacy]);
  return <RangeClipboard slot={slot} label="Macro" entry="Macro" current={row} total={total} source={source}
    initial={[row, Math.min(total - 1, endOfChain(block, row))]} onOpen={() => preserve(true)} capture={capture} preview={preview}
    pasteOptions={<Toggle label="Keep copied press and release times" checked={keep} set={preserve}/>}
    apply={(next, dest) => bank.edit(b => b.set(next), 'static', undefined, () => select(dest))}/>;
}
