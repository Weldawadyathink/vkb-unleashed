import { SCG_CHART, type GroupDef } from '../core/chart';
import { type Hand, type Mount, artSize, spot } from './StickArt';

// Everything is laid out in one coordinate system so the picture, the boxes and the lines between them scale together.
export const VIEW = { w: 1280, h: 792 };
/** The box the drawing is fitted into. */
const DRAW = { x: 384, y: 6, w: 512, h: 650 };
export const COL = { left: 16, right: 912, w: 352, title: 24, row: 22, gap: 8, top: 6 };

interface Placed { group: GroupDef; side: 'left' | 'right'; y: number; hot: [number, number] }

export const x0 = (side: 'left' | 'right') => (side === 'left' ? COL.left : COL.right);
export const edge = (side: 'left' | 'right') => (side === 'left' ? COL.left + COL.w : COL.right);

export function stickLayout(hand: Hand, mount: Mount) {
  const art = artSize(hand, mount), scale = Math.min(DRAW.w / art.w, DRAW.h / art.h);
  const origin = [DRAW.x + (DRAW.w - art.w * scale) / 2, DRAW.y + (DRAW.h - art.h * scale) / 2];
  const at = (id: string): [number, number] => { const [x, y] = spot(id, hand, mount); return [origin[0] + scale * x, origin[1] + scale * y]; };
  const placed = (() => {
    // Each box goes on the side of the picture its control is on, and boxes run top to bottom in the order their
    // controls do, so the lines between them cross as little as possible.
    const height = (rows: number) => COL.title + rows * COL.row + COL.gap;
    const middle = origin[0] + (art.w * scale) / 2, room = VIEW.h - COL.top;
    const all = [...SCG_CHART.inner, ...SCG_CHART.outer].map((group) => ({ group, hot: at(group.id), h: height(group.rows.length) }));
    const cols = { left: all.filter((g) => g.hot[0] < middle), right: all.filter((g) => g.hot[0] >= middle) };
    const tall = (side: 'left' | 'right') => cols[side].reduce((n, g) => n + g.h, 0);
    for (const [from, to] of [['left', 'right'], ['right', 'left']] as const)
      while (tall(from) > room && cols[from].length > 1) {                    // too many on one side: hand over the most central
        const g = cols[from].reduce((a, b) => (Math.abs(a.hot[0] - middle) < Math.abs(b.hot[0] - middle) ? a : b));
        cols[from] = cols[from].filter((x) => x !== g); cols[to].push(g);
      }
    const out: Placed[] = [];
    const ends = { left: COL.top, right: COL.top };
    for (const side of ['left', 'right'] as const)
      for (const g of cols[side].sort((a, b) => a.hot[1] - b.hot[1])) { out.push({ group: g.group, side, y: ends[side], hot: g.hot }); ends[side] += g.h; }
    const axesSide: 'left' | 'right' = ends.left <= ends.right ? 'left' : 'right';
    return { groups: out, axesY: ends[axesSide], axesSide };
  })();
  return { placed, origin, scale };
}
