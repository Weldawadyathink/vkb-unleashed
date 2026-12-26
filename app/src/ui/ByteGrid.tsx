import { memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Region } from '../core/schema';

const hex = (n: number, width = 3) => n.toString(16).padStart(width, '0');
const bits = (n: number) => n.toString(2).padStart(8, '0');
const bytes = Array.from({ length: 256 }, (_, n) => hex(n, 2));

// Reserve room for every distinct caption width. A wrapped caption that
// moves the grid under a stationary pointer can alternate two cells forever.
// Monospaced digits have equal width across all rows in a numbered table.
export function byteLayout(ranges: readonly Region[]) {
  const names = new Set(ranges.map(r => r.name.replace(/\d/g, '0')));
  const labelSizes = [...names].map(name =>
    <span key={name} aria-hidden="true" data-size={'0x000 · ' + name + ' (0x000–0x000)'}/>);
  const regions = ranges.flatMap(r => Array<Region>(r.end - r.start + 1).fill(r));
  return { ranges, regions, labelSizes };
}

type RowProps = {
  block: Uint8Array; original: Uint8Array; regions: Region[];
  at: number; columns: number; prefix: string; selected?: number; highlight?: Region;
};

// Keep the cells mounted during pointer movement. Even crossing into a new
// region only refreshes the rows affected by the highlight.
const HexRow = memo(function HexRow({ at, block, original, columns, prefix, selected, highlight, regions }: RowProps) {
  const cells = [];
  for (let i = at; i < at + columns; i++) {
    const r = regions[i];
    cells.push(<span role="gridcell" key={i} id={prefix + i} data-offset={i} aria-selected={selected === i}
      className={'byte g-' + r.group + (block[i] !== original[i] ? ' chg' : '') + (highlight === r ? ' hl' : '')}
    >{bytes[block[i]]}</span>);
  }
  return <div role="row" className="hexrow"><span aria-hidden="true" className="off">{hex(at)}</span>{cells}</div>;
});

const HexRows = memo(function HexRows({ block, original, columns, prefix, selected, highlight, regions }: Omit<RowProps, 'at'>) {
  const rows = [];
  for (let at = 0; at < block.length; at += columns) {
    rows.push(<HexRow key={at} {...{ block, original, columns, prefix, at, regions }}
      selected={selected !== undefined && selected >= at && selected < at + columns ? selected : undefined}
      highlight={highlight && highlight.start < at + columns && highlight.end >= at ? highlight : undefined}/>);
  }
  return rows;
});

function offset(target: EventTarget) {
  if (target instanceof HTMLElement && target.dataset.offset !== undefined) return Number(target.dataset.offset);
}

/** Inspect the draft, without providing a way to overwrite an arbitrary byte. */
export function ByteGrid({ block, original, layout, changes, label, comparison = false, initial, detail }: {
  block: Uint8Array; original: Uint8Array; layout: ReturnType<typeof byteLayout>;
  changes: readonly number[]; label: string; comparison?: boolean; initial?: number;
  detail?: (at: number) => ReactNode;
}) {
  const { regions, ranges, labelSizes } = layout;
  const id = useId();
  const grid = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(32);
  const [selected, select] = useState(initial ?? 0);
  const [hover, preview] = useState<number>();
  const [address, enter] = useState('');
  const [invalid, reject] = useState(false);
  const last = block.length - 1;
  const current = Math.min(selected, last);
  const at = Math.min(hover ?? current, last);
  const region = regions[at];
  const index = changes.indexOf(current);
  const previous = changes.findIndex(i => i >= current);
  const previousOffset = changes[previous <= 0 ? changes.length - 1 : previous - 1];
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setColumns(width >= 680 ? 32 : width >= 360 ? 16 : 8);
    });
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (initial === undefined) return;
    grid.current?.focus({ preventScroll: true });
  }, [initial]);
  // A narrow container can change the column count after a deep jump.
  // Keep the active cell in view without stealing focus from the controls.
  useLayoutEffect(() => {
    if (grid.current === document.activeElement)
      document.getElementById(id + current)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [columns, current, id]);
  function go(next: number) {
    preview(undefined);
    select(next);
    reject(false);
    enter('');
    grid.current?.focus({ preventScroll: true });
    if (next === current) document.getElementById(id + next)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function navigate(e: KeyboardEvent) {
    if (e.altKey || e.metaKey || e.shiftKey) return;
    const row = current - current % columns;
    const moves: Record<string, number> = {
      ArrowLeft: current - 1, ArrowRight: current + 1, ArrowUp: current - columns, ArrowDown: current + columns,
      Home: e.ctrlKey ? 0 : row, End: e.ctrlKey ? last : row + columns - 1,
    };
    if (!Object.hasOwn(moves, e.key)) return;
    e.preventDefault();
    go(Math.min(last, Math.max(0, moves[e.key])));
  }
  return <>
    <p className="intro">Inspect the {block.length.toLocaleString()} bytes in your draft. Select a byte or move with the arrow keys. White outlines mark differences from the {comparison ? 'comparison file' : 'original'}.</p>
    <div className="row byte-actions">
      <form className="row" onSubmit={e => {
        e.preventDefault();
        const value = address.trim();
        const next = Number.parseInt(value, 16);
        if (!/^(?:0x)?[a-f0-9]{1,3}$/i.test(value) || next > last) reject(true);
        else go(next);
      }}>
        <label className="ifield">Hex address <input value={address} placeholder={'0x' + hex(current)}
          spellCheck={false} aria-invalid={invalid} onChange={e => { enter(e.target.value); reject(false); }}/></label>
        <button className="btn">Go</button>
      </form>
      <div className="row">
        <button className="btn" disabled={!changes.length} onClick={() => go(previousOffset)}>Previous change</button>
        <button className="btn" disabled={!changes.length} onClick={() => go(changes.find(i => i > current) ?? changes[0])}>Next change</button>
        <span className="dim">{index < 0 ? '' : (index + 1) + ' of '}{changes.length} changed {changes.length === 1 ? 'byte' : 'bytes'}</span>
      </div>
    </div>
    {invalid && <p role="alert" className="bad">Enter a hexadecimal address from 0x000 to 0x{hex(last)}.</p>}
    <div className="legend">
      {['header', 'options', 'axes', 'buttons', 'ext', 'leds', 'detents', 'unknown', 'unused'].filter(g =>
        ranges.some(r => r.group === g && r.start <= last)).map(g =>
        <span key={g} className={'g-' + g}>{{ ext: 'grips and modules', unknown: 'not decoded' }[g] ?? g}</span>)}
    </div>
    <div className="where" id={id + 'info'}>
      <div className="byte-location">
        {labelSizes}
        <span><b>0x{hex(at)}</b> · {region.name} <span className="dim">(0x{hex(region.start)}–0x{hex(Math.min(last, region.end))})</span></span>
      </div>
      <div>{comparison ? 'Compared' : 'Original'} 0x{bytes[original[at]]} ({bits(original[at])}) · Draft 0x{bytes[block[at]]} ({bits(block[at])})</div>
      {detail?.(at)}
    </div>
    {/* Scrolling after a jump can send pointerover to a cell under a
        stationary pointer. Only actual movement should preview a new byte. */}
    <div className="hexdump" role="grid" tabIndex={0} ref={grid} aria-label={label} aria-readonly="true"
      aria-describedby={id + 'info'} aria-activedescendant={id + current} onKeyDown={navigate}
      onPointerMove={e => { if (e.pointerType !== 'touch') preview(offset(e.target)); }}
      onPointerLeave={() => preview(undefined)} onScroll={() => preview(undefined)}
      onClick={e => { const next = offset(e.target); if (next !== undefined) go(next); }}>
      <HexRows regions={regions} block={block} original={original} columns={columns} prefix={id} selected={current} highlight={region}/>
    </div>
  </>;
}
