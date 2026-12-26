import { useState } from 'react';
import { Download, Image } from 'lucide-react';
import { comparisonTrace, positionTrace, traceCsv } from '../core/comparison';
import type { Tester } from '../core/tester';
import { download } from '../session';
import { number } from './AxisMeters';
import { messageOf, Notice } from './shared';

type Trace = { channel: number; reader: Tester; axis: number; colour: string };
type Plane = { x: number; y: number; reader: Tester; reference?: number[] };
interface Plot {
  traces: Trace[];
  origin: number;
  now: number;
  seconds: number;
  plane?: Plane;
  replay?: boolean;
}

const ink = '#eff6fc', muted = '#afc2d3', accent = '#66e4cb', grid = '#34485b';
const point = (c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, hollow = false) => {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  if (hollow) { c.lineWidth = 3; c.strokeStyle = colour; c.stroke(); }
  else { c.fillStyle = colour; c.fill(); }
};

// Draw from the bounded plot buffers, never the screen or controller metadata.
// Finish sampling synchronously before yielding to the PNG encoder.
function draw({ traces, now, seconds, plane, replay }: Plot) {
  const canvas = document.createElement('canvas');
  const width = canvas.width = 1600, height = canvas.height = 734 + traces.length * 54;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('This browser cannot draw an image. Save traces CSV instead.');
  const label = (text: string, x: number, y: number, size = 22, tone = muted,
    align: CanvasTextAlign = 'left', weight = 500, maxWidth = width) => {
    c.font = weight + ' ' + size + 'px system-ui, sans-serif';
    c.fillStyle = tone;
    c.textAlign = align;
    c.fillText(text, x, y, maxWidth);
  };
  const rect = (x: number, y: number, w: number, h: number, colour: string) => {
    c.fillStyle = colour; c.fillRect(x, y, w, h);
  };
  rect(0, 0, width, height, '#0e1723');
  rect(0, 0, width, 6, accent);
  label('VKB UNLEASHED     /     CONTROLLER TESTER', 54, 57, 20, accent, 'left', 700);
  label(plane ? 'Axis motion' : 'Controller comparison', 52, 116, 44, ink, 'left', 650);
  label((replay ? 'Replay' : 'Test') + '   ·   ' + seconds + '-second window', width - 54, 108, 25, ink, 'right');
  const left = 128, top = 176, h = 312, w = plane ? 956 : 1410, ms = seconds * 1000;
  rect(left, top, w, h, '#142332');
  for (let i = 0; i <= 4; i++) {
    const y = top + i * h / 4;
    rect(left, y, w, i === 2 ? 2 : 1, grid);
    label(100 - 25 * i + '%', left - 14, y + 7, 20, muted, 'right');
  }
  for (let i = 0; i <= 5; i++) {
    const x = left + i * w / 5;
    rect(x, top, 1, h, grid);
    label(i === 5 ? '0 s' : '−' + ((5 - i) * seconds / 5) + ' s', x, top + h + 36, 20, muted, 'center');
  }
  c.lineJoin = c.lineCap = 'round';
  c.save(); c.translate(left, top); c.scale(w / 900, h / 260);
  for (const { reader, axis, colour } of traces) {
    c.lineWidth = 2.5;
    c.strokeStyle = colour;
    c.stroke(new Path2D(comparisonTrace(reader, axis, now, ms)));
  }
  c.restore();
  if (plane) {
    const { reader, x, y, reference } = plane;
    const ax = reader.axes[x], ay = reader.axes[y];
    const start = 1195;
    rect(start, top, h, h, '#142332');
    rect(start, top + h / 2, h, 1, grid);
    rect(start + h / 2, top, 1, h, grid);
    for (const size of [h / 4, h / 2]) point(c, start + h / 2, top + h / 2, size, grid, true);
    c.save(); c.translate(start, top); c.scale(h / 226, h / 226);
    c.strokeStyle = '#89bdff'; c.lineWidth = 1.8;
    c.stroke(new Path2D(positionTrace(reader, x, y, ms)));
    c.restore();
    if (reference && Number.isFinite(reference[x]) && Number.isFinite(reference[y]))
      point(c, start + h * ax.fraction(reference[x]), top + h * ay.fraction(reference[y]), 10, '#ffbc82', true);
    if (ax.count && ay.count) point(c, start + h * ax.fraction(), top + h * ay.fraction(), 7, accent);
    label('X · ' + (x + 1) + '     Y · ' + (y + 1) + '     +Y down', start + h / 2, top + h + 36, 20, muted, 'center');
  }
  const columns = [760, 946, 1132, 1320, 1540];
  label(plane ? 'Selected axes' : 'Channel and axis', 57, 591, 21);
  ['Current', 'Minimum', 'Maximum', 'Span', 'Std. dev.'].forEach((title, i) =>
    label(title, columns[i], 591, 21, muted, 'right'));
  rect(54, 609, 1492, 2, grid);
  traces.forEach(({ reader, channel, axis, colour }, index) => {
    const a = reader.axes[axis], y = 647 + index * 54, raw = reader.source === 'USB';
    const name = !a ? 'No axis' : raw ? (axis + 1) + ' · ' + a.name : a.name;
    point(c, 68, y - 8, 8, colour);
    label((plane ? '' : 'CH ' + channel + '    ') + reader.source + '    ' + name, 94, y, 23, ink, 'left', 600, 478);
    const values = a?.count ? [number(a.value, raw), number(a.min, raw), number(a.max, raw),
      ((a.fraction(a.max) - a.fraction(a.min)) * 100).toFixed(1) + '%',
      Math.sqrt(a.squared / a.count).toFixed(raw ? 2 : 5)] : Array<string>(5).fill('—');
    values.forEach((v, i) => label(v, columns[i], y, 23, ink, 'right', 500, 170));
    rect(54, y + 16, 1492, 1, grid);
  });
  label('Travel is normalized per axis. Statistics cover all readings since reset.', 54, height - 46, 22);
  if (plane?.reference && Number.isFinite(plane.reference[plane.x]) && Number.isFinite(plane.reference[plane.y])) {
    point(c, 1352, height - 53, 9, '#ffbc82', true);
    label('Reference', 1378, height - 46, 22);
  }
  return canvas;
}

export function TraceDownloads(plot: Plot) {
  const [busy, setBusy] = useState(false), [error, warn] = useState('');
  const { traces, origin, now, seconds } = plot;
  const disabled = !traces.some(t => t.reader.axes[t.axis]?.count && now - t.reader.last <= seconds * 1000);
  async function png() {
    setBusy(true); warn('');
    try {
      const canvas = draw(plot);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not encode the plot. Save traces CSV instead.');
      download(plot.plane ? 'controller-axes.png' : 'controller-comparison.png', new Uint8Array(await blob.arrayBuffer()), 'image/png');
    } catch (e) { warn(messageOf(e)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="row">
      <button className="btn compact" disabled={busy || disabled} onClick={png}><Image/>{busy ? 'Saving…' : 'Save plot PNG'}</button>
      <button className="btn compact" disabled={disabled} onClick={() => {
        const csv = traceCsv(traces, origin, now, seconds * 1000);
        download('controller-traces.csv', new TextEncoder().encode(csv), 'text/csv');
      }}><Download/>Save traces CSV</button>
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
  </>;
}
