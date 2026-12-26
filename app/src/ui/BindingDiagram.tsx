import { memo, useMemo, type RefObject } from 'react';
import { layerAction, LAYERS, type BindingRow, type Sheet } from '../core/bindings';
import { gladiatorChart } from '../core/chart';
import type { Control } from '../core/wiring';
import { StickArt, type Hand, type Mount } from './StickArt';
import { COL, VIEW, edge, stickLayout, x0 } from './stickLayout';

// The stand-alone SVG carries its own print colours for the PNG export.
export const diagramColours = [
  '.binding-picture .stickart .body{fill:#f2f6f7}',
  '.binding-picture .stickart .scan{opacity:.04}',
  '.binding-picture .stickart .outline{fill:none;stroke:#274653;stroke-width:1.4;stroke-linejoin:round}',
  '.binding-picture .stickart .lines{fill:none;stroke:#516e7c;stroke-width:.85;stroke-linejoin:round;stroke-linecap:round}',
  '.binding-picture .stickart .red{fill:#ce4b39}',
  '.binding-picture .stickart *{vector-effect:non-scaling-stroke}',
  '.binding-picture text{font-family:Arial,sans-serif}',
  '.binding-picture .action:hover rect{fill:#ccefe8}',
  '.binding-picture .action{cursor:pointer}',
].join('\n');
const font = 'Arial, sans-serif';
let measure: CanvasRenderingContext2D | null;
export function short(value: string, width: number, px: number) {
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return value;
  measure.font = 'bold ' + px + 'px ' + font;
  if (measure.measureText(value).width <= width) return value;
  const chars = Array.from(value);
  let low = 0, high = chars.length;
  while (low + 1 < high) {
    const i = (low + high) >> 1;
    if (measure.measureText(chars.slice(0, i).join('') + '…').width <= width) low = i;
    else high = i;
  }
  return chars.slice(0, low).join('') + '…';
}

export const BindingDiagram = memo(function BindingDiagram({ hand, mount, block, parts, sheet, rows, controls, layer, choose, drawing }: {
  block: Uint8Array; parts?: import('../core/gladiator').GladiatorParts;
  hand: Hand; mount: Mount; sheet: Sheet; rows: BindingRow[]; controls: Map<number, Control>; layer: number;
  choose: (key: string) => void; drawing: RefObject<SVGSVGElement>;
}) {
  const { groups, axes: labels } = useMemo(() => gladiatorChart(block, parts), [block, parts]);
  const { placed, origin, scale } = useMemo(() => stickLayout(hand, mount, groups), [hand, mount, groups]);
  const byKey = new Map([...controls].map(([n, c]) => [c.key, n]));
  const axes = rows.filter(r => r.kind === 'Axis');
  const lines = rows.filter(r => r.kind === 'Line');
  const title = (name: string, x: number, y: number) => <g>
    <rect x={x} y={y} width={COL.w} height={COL.title} fill="#163c49" rx="3"/>
    <text x={x + 9} y={y + 17} fill="white" fontWeight="700" fontSize="15">{name}</text>
  </g>;
  function draw(row: BindingRow, x: number, y: number, label: string) {
    const route = row.routes[layer] ?? row.routes[0];
    const { action, review } = layerAction(sheet, row, layer);
    const id = action && /^Button (\d+)$/.exec(route.output)?.[1];
    const value = review ? '! ' + action : action || route.output;
    return <g key={route.key} className="action" onClick={() => choose(route.key)}>
      <title>{row.control} · {route.output}{action && ' · ' + action}{review && ' · Check this mapping'}</title>
      <rect x={x} y={y} width={COL.w} height={COL.row - 1} fill={review ? '#fff0d9' : '#eef3f5'}/>
      <text x={x + 8} y={y + 15} fontSize="13" fill="#49606d">{row.kind === 'Axis' ? 'A' : ''}{row.number}</text>
      <text x={x + 43} y={y + 15} fontSize="14" fill="#294957">{short(label.replace('first stage', 'Stage 1').replace('second stage', 'Stage 2').replace('the other way', 'other way'), 83, 14)}</text>
      <text x={x + 130} y={y + 15} fontSize="15" fontWeight={action ? 'bold' : 'normal'}
        fill={review ? '#994105' : action ? '#005849' : '#56707c'}>{short(value, COL.w - (id ? 190 : 142), 15)}</text>
      {id && <text x={x + COL.w - 10} y={y + 15} fill="#49606d" fontSize="13" textAnchor="end">B{id}</text>}
    </g>;
  }
  const noteLines = sheet.notes.split('\n').filter(v => v.trim());
  const h = Math.max(VIEW.h, placed.axesY + COL.title + labels.length * COL.row + 6);
  return <svg className="binding-picture" ref={drawing} viewBox={'0 0 ' + VIEW.w + ' ' + (h + 92)}
    role="img" aria-label="Game actions on the stick" xmlns="http://www.w3.org/2000/svg">
    <style>{diagramColours}</style>
    <rect width={VIEW.w} height={h + 92} fill="white"/>
    <text x="16" y="37" fontSize="25" fontWeight="bold" fill="#172e3b">{short(sheet.title || 'Binding sheet', 875, 25)}</text>
    <text x={VIEW.w - 16} y="36" textAnchor="end" fontSize="17" fill="#234d5f">
      {hand === 'left' ? 'Left' : 'Right'} SCG{mount === 'omni' && ' · Omni Throttle'} · {LAYERS[layer]}</text>
    <g transform="translate(0 52)">
      <g transform={'translate(' + origin[0] + ' ' + origin[1] + ') scale(' + scale + ')'}>
        <StickArt hand={hand} mount={mount}/>
      </g>
      {placed.groups.map(({ group, side, y, hot }) => <g key={group.id}>
        <path d={'M' + edge(side) + ',' + (y + COL.title / 2) + ' L' + hot[0] + ',' + hot[1]} stroke="white" strokeWidth="4"/>
        <path d={'M' + edge(side) + ',' + (y + COL.title / 2) + ' L' + hot[0] + ',' + hot[1]} stroke="#406881" strokeWidth="1.4"/>
        <circle cx={hot[0]} cy={hot[1]} r="5" fill="#007764" stroke="white" strokeWidth="2"/>
        {title(group.title, x0(side), y)}
        {group.rows.map((r, i) => draw(lines[byKey.get(r.key)! - 1], x0(side), y + COL.title + i * COL.row, r.label))}
      </g>)}
      {!!noteLines.length && <g transform="translate(398 676)">
        <text y="0" fill="#005849" fontSize="14" fontWeight="bold">NOTES</text>
        {noteLines.slice(0, 4).map((line, i) => <text key={i} y={23 + 20 * i} fill="#294957" fontSize="15">
          {short(line + (i === 3 && noteLines.length > 4 ? '…' : ''), 480, 15)}</text>)}
      </g>}
      {title('Axes', x0(placed.axesSide), placed.axesY)}
      {labels.map((a, i) => draw(axes[a.slot], x0(placed.axesSide), placed.axesY + COL.title + i * COL.row, a.label))}
    </g>
    <text x="16" y={h + 76} fill="#415c6b" fontSize="15">VKB Unleashed   ·   SCG reference   /   Line number   ·   A = axis   ·   B = button   ·   Green = game action   ·   Grey = controller output   ·   ! = check mapping</text>
  </svg>;
});

export async function diagramPng(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const size = svg.viewBox.baseVal;
  const canvas = document.createElement('canvas');
  canvas.width = size.width * 2;
  canvas.height = size.height * 2;
  copy.setAttribute('width', String(canvas.width)); copy.setAttribute('height', String(canvas.height));
  const xml = new XMLSerializer().serializeToString(copy);
  const src = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The image could not be created.');
    context.drawImage(image, 0, 0);
    const data = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!data) throw new Error('The image could not be exported.');
    return new Uint8Array(await data.arrayBuffer());
  } finally { URL.revokeObjectURL(src); }
}
