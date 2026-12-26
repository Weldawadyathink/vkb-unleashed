import { useMemo } from 'react';
import type { GroupDef } from '../core/chart';
import { artSize, spot, StickArt, type Hand, type Mount } from './StickArt';

const labels: Record<string, string> = { trigger: 'TRG', rapid: 'RAP', f: 'F1–3', en: 'DIAL' };
const width = 400, height = 368;

export function compactLayout(hand: Hand, mount: Mount, groups: GroupDef[]) {
  const size = artSize(hand, mount);
  const scale = Math.min(258 / size.w, 336 / size.h);
  const x = (width - size.w * scale) / 2;
  const y = (height - size.h * scale) / 2;
  // Six separate touch targets on each side keep the two triggers and
  // closely spaced hat switches reachable even on small phone screens.
  const outside = ['a1', 'a2', 'rapid', 'trigger', 'c1', 'd1'];
  const items = groups.map(group => {
    const [sx, sy] = spot(group.id, hand, mount);
    return { group, x: x + sx * scale, y: y + sy * scale,
      left: outside.includes(group.id) === (hand === 'right') };
  });
  const markers = [true, false].flatMap(left =>
    items.filter(item => item.left === left).sort((a, b) => a.y - b.y).map((item, i, side) => ({
      ...item, at: height * (i + 0.5) / side.length,
    })));
  return { markers, x, y, scale };
}

export const markerName = (id: string, second: boolean) =>
  second && id === 'sw1' ? '3–4' : second && id === 'en' ? '1–2' : labels[id] ?? id.toUpperCase();

export function CompactStick({ hand, mount, active, select, lit, groups, second }: {
  groups: GroupDef[]; second: boolean;
  hand: Hand; mount: Mount; active: string; select: (id: string) => void; lit: (key: string) => boolean;
}) {
  const { markers, x, y, scale } = useMemo(() => compactLayout(hand, mount, groups), [hand, mount, groups]);
  const state = markers.map(item => ({ ...item, pressed: item.group.rows.some(row => lit(row.key)) }));
  return <div className="compact-stick" role="group" aria-label="Stick diagram">
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <g transform={`translate(${x} ${y}) scale(${scale})`}><StickArt hand={hand} mount={mount}/></g>
      {state.map(m => <g key={m.group.id} className={m.pressed ? 'lit' : active === m.group.id ? 'chosen' : ''}>
        <line x1={m.left ? 40 : width - 40} y1={m.at} x2={m.x} y2={m.y}/>
        <circle cx={m.x} cy={m.y} r={4.5}/>
      </g>)}
    </svg>
    {state.map(({ group, left, at, pressed }) => <button key={group.id} className={pressed ? 'lit' : ''}
      aria-label={group.title} title={group.title} aria-pressed={active === group.id}
      style={{ [left ? 'left' : 'right']: 0, top: 100 * at / height + '%' }} onClick={() => select(group.id)}>
      {markerName(group.id, second)}
    </button>)}
  </div>;
}
