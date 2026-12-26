import type { RefObject } from 'react';
import { LAYERS, layerAction, type BindingRow, type Sheet } from '../core/bindings';
import type { HardwarePanel, PanelContact } from '../core/panels';
import { short } from './BindingDiagram';
import { PanelFace } from './PanelFace';

export function PanelSheet({ panel, drawing, rows, sheet, layer, choose }: {
  panel: HardwarePanel; drawing: RefObject<SVGSVGElement>; sheet: Sheet; rows: BindingRow[];
  layer: number; choose: (key: string) => void;
}) {
  const binding = (c: PanelContact) => rows.find(r => r.kind === c.kind && r.number === c.number)!;
  const select = (c: PanelContact) => {
    const row = binding(c);
    choose((row.routes[layer] ?? row.routes[0]).key);
  };
  const notes = sheet.notes.split('\n').filter(s => s.trim());
  const table = panel.contacts;
  const step = Math.min(36, Math.floor(666 / table.length));
  return <svg ref={drawing} xmlns="http://www.w3.org/2000/svg" role="group" aria-label={'Binding diagram for ' + panel.name}
    viewBox="0 0 1280 850" fontFamily="Arial,sans-serif">
    <style>{'.panel-action{cursor:pointer;outline:none}.panel-action:hover rect,.panel-action:focus rect{fill:#ccefe8;stroke:#168779}'}</style>
    <rect width="1280" height="850" fill="white"/>
    <text x="24" y="47" fontSize="29" fontWeight="700" fill="#163c49">{short(sheet.title || 'Binding sheet', 820, 29)}</text>
    <text x="1256" y="47" fontSize="20" textAnchor="end" fill="#224e5d">{panel.name} · {LAYERS[layer]}</text>
    <path d="M24 68H1256" stroke="#c1d9dd" strokeWidth="2"/>
    <text x="24" y="112" fontSize="19" fontWeight="700" fill="#163c49">{panel.type}   /   Control positions</text>
    <svg x="24" y="143" width="596" height="352"><PanelFace panel={panel} pick={select}/></svg>
    <g fill="#315267" fontSize="16">
      <text x="24" y="532">#  Physical line     ·     AX  Logical axis     ·     —  No unique mapping</text>
      <text x="24" y="558">Green text shows game actions. Check mappings marked with !</text>
    </g>
    <rect x="24" y="590" width="596" height="190" rx="9" fill="#f2f6f7"/>
    <text x="43" y="620" fontSize="16" fontWeight="700" fill="#315267">Notes</text>
    {notes.slice(0, 5).map((line, i) =>
      <text key={i} x="43" y={648 + i * 25} fontSize="16" fill="#315267">{short(line + (i === 4 && notes.length > 5 ? '…' : ''), 553, 16)}</text>)}
    <g transform="translate(648,90)">
      <rect width="608" height="34" fill="#163c49" rx="4"/>
      <g fontSize="16" fontWeight="700" fill="white">
        <text x="11" y="23">ID</text><text x="78" y="23">Control</text><text x="284" y="23">Action or controller output</text>
      </g>
      {table.map((c, i) => {
        const row = binding(c);
        const { action, review } = layerAction(sheet, row, layer);
        const route = row.routes[layer] ?? row.routes[0];
        const id = (c.kind === 'Axis' ? 'AX ' : '#') + c.number;
        const text = (review ? '! ' : '') + (action || route.output);
        const button = action && /^Button (\d+)$/.exec(route.output)?.[1];
        const y = Math.floor(step / 2) + 5;
        const title = id + ' · ' + c.name + ' · ' + text;
        return <g key={c.ref} className="panel-action" transform={`translate(0,${37 + step * i})`} role="button" tabIndex={0}
          aria-label={title} onClick={() => select(c)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c); } }}>
          <title>{title}{action && ' · ' + route.output}</title>
          <rect width="608" height={step - 1} fill={review ? '#fff0d9' : i % 2 ? '#f5f8f9' : '#eaf2f4'}/>
          <text x="11" y={y} fontSize="15" fill="#426171">{id}</text>
          <text x="78" y={y} fontSize="16" fill="#163c49">{short(c.name, 196, 16)}</text>
          <text x="284" y={y} fontSize="16" fontWeight={action ? '700' : '400'}
            fill={review ? '#9b4d00' : action ? '#007563' : '#4b6370'}>{short(text, button ? 250 : 310, 16)}</text>
          {button && <text x="596" y={y} fontSize="14" fill="#4b6370" textAnchor="end">B{button}</text>}
        </g>;
      })}
    </g>
    <text x="24" y="823" fontSize="15" fill="#436274">VKB Unleashed   /   Panel reference   ·   Check the table for additional axes, unmapped lines and complete notes.</text>
  </svg>;
}
