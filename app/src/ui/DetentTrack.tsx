import { type DetentFormat, type readDetent, throttleTenths, typeLabels } from '../core/detents';
import { range } from './shared';

export function DetentTrack({ family, rows, index, select, raw }: {
  family: DetentFormat; rows: ReturnType<typeof readDetent>[]; index: number; select: (n: number) => void; raw?: number[];
}) {
  const labels = typeLabels(family);
  return <div className="detent-track" role="group" aria-label="Detent positions (%)">
    {range(11).map(i => <i key={i} style={{ left: i * 10 + '%' }}><small>{i * 10}</small></i>)}
    {rows.map((row, i) => {
      const left = Math.max(0, Math.min(100, row.position - row.width / 2));
      const right = Math.min(100, row.position + row.width / 2);
      return !!row.type && <button key={i} aria-pressed={index === i} aria-label={'Select detent ' + (i + 1)}
        className={index === i ? 'on' : ''} title={(labels[row.type] ?? 'Unknown') + ' · ' + row.position + '%'}
        style={{ left: (left + right) / 2 + '%', width: right - left + '%' }} onClick={() => select(i)}>
        <span>{i + 1}</span></button>;
    })}
    {raw?.map((v, i) => <b className={'lever-marker grip-' + i} key={i} style={{ left: throttleTenths(v) / 10 + '%' }}/>)}
  </div>;
}
