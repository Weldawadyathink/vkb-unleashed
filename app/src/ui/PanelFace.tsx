import { memo, useId, type ReactNode } from 'react';
import type { HardwarePanel, PanelContact } from '../core/panels';

export const panelWidth = 760;
export const panelHeight = 448;

type Tone = 'key' | 'red' | 'light' | 'blue' | 'round' | 'push';
type Props = {
  panel: HardwarePanel; pick: (contact: PanelContact) => void;
  focus?: (k: number) => void; active?: number; held?: string;
};

// Shared geometry for the editable map and the self-contained printable SVG.
// Coordinates refer to the contact's place on this module, never a USB button.
export const PanelFace = memo(function PanelFace({ panel, pick, focus, active, held = '' }: Props) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const paint = (name: string) => 'url(#' + id + name + ')';
  const down = new Set(held.split(',').map(Number));
  const byRef = new Map(panel.contacts.map(c => [c.ref, c]));
  const series = (n: number, fn: (index: number) => ReactNode) =>
    Array.from({ length: n }, (_, i) => <g key={i}>{fn(i)}</g>);

  function mark(x: number, y: number, label: string, size = 15) {
    return <text x={x} y={y} fontSize={size} fontWeight="600" fill="#aebfc9" letterSpacing="1">{label}</text>;
  }
  function pad(ref: number, label: string, x: number, y: number, w = 92, h = 61, tone: Tone = 'key') {
    const c = byRef.get(ref);
    const pressed = c?.kind === 'Line' && down.has(c.number);
    const selected = !!c && active === ref;
    const circle = tone === 'round' || tone === 'push';
    const light = tone === 'light' || pressed;
    const fill = pressed ? '#56e6ce' : paint(tone === 'round' ? 'key' : tone);
    const text = light ? '#08272f' : '#f2f7ff';
    const edge = pressed ? '#a6fff1' : selected ? '#64e1ff' : '#0e141b';
    const code = c && (c.kind === 'Axis' ? 'AX ' : '#') + c.number;
    const description = c && c.name + ' · ' + c.kind + ' ' + c.number;
    const props = c ? {
      role: 'button', tabIndex: 0, 'aria-label': description,
      onClick: () => pick(c), onPointerEnter: () => focus?.(ref), onFocus: () => focus?.(ref),
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(c); }
      },
    } : {};
    return <g transform={`translate(${x},${y})`} className={c ? 'hit' : ''} {...props}>
      <title>{description ?? label + ' · No unique mapping'}</title>
      <rect x={-w / 2 - 3} y={-h / 2 - 1} width={w + 6} height={h + 7} rx={circle ? w : 9} fill="#090e14"/>
      <rect className="cap" x={-w / 2} y={-h / 2} width={w} height={h} rx={circle ? w : 7}
        fill={fill} opacity={c ? 1 : 0.44} stroke={edge} strokeWidth={pressed || selected ? 4 : 2}/>
      <rect x={-w / 2 + 4} y={-h / 2 + 4} width={w - 8} height={h - 8} rx={circle ? w : 4}
        fill="none" stroke={light ? '#26343e' : '#ffffff'} strokeOpacity=".16"/>
      <text y={h < 48 ? -1 : -3} fill={text} fontSize={label.length > 6 || w < 64 ? 14 : 17} fontWeight="700">{label}</text>
      <text y={h < 48 ? 14 : 18} fill={light ? '#0f4851' : tone === 'red' ? '#ffe6dc' : '#beedff'} fontSize={h < 48 ? 13 : 15}
        fontWeight="600">{code ?? '—'}</text>
    </g>;
  }
  function dial(x: number, y: number, a: number, b: number, push: number, name: string) {
    return <g transform={`translate(${x},${y})`}>
      {mark(0, -64, name)}
      <circle r="58" fill="#131a22" stroke="#53606a" strokeWidth="2"/>
      {series(24, n => <path transform={`rotate(${n * 15})`} d="M0 -55v8" stroke="#82939e" strokeWidth="4"/>)}
      {pad(push, 'PUSH', 0, 0, 84, 84, 'push')}
      {pad(a, 'A', -40, 90, 68, 46)}{pad(b, 'B', 40, 90, 68, 46)}
    </g>;
  }
  function rocker(x: number, first: number, name: string) {
    return <g transform={`translate(${x},0)`}>
      {mark(0, 41, name)}
      <rect x="-60" y="52" width="120" height="182" rx="13" fill="#121a22" stroke="#657481"/>
      {series(3, n => pad(first + n, ['+', '0', '−'][n], 0, 85 + 57 * n, 97, 49, 'light'))}
    </g>;
  }
  function contents() {
    switch (panel.type) {
      case 'THQ': return <>
        {series(3, i => <g transform={`translate(${155 + i * 225},0)`}>
          <rect x="-20" y="40" width="40" height="180" rx="19" fill="#10171e" stroke="#5b6974" strokeWidth="2"/>
          {series(11, n => <path d={`M-29 ${50 + n * 16} h${n % 5 ? -9 : -22} M29 ${50 + n * 16} h${n % 5 ? 9 : 22}`}
            stroke="#a7bac6" strokeWidth={n % 5 ? 1.7 : 3}/>)}
          <rect x="-7" y="61" width="14" height="90" rx="6" fill="#626e78"/>
          {pad(-i - 1, ['LEFT', 'CENTRE', 'RIGHT'][i], 0, 94 + 26 * i, 141, 77, (['light', 'blue', 'red'] as const)[i])}
        </g>)}
        <path d="M50 244H710" stroke="#64727c" strokeWidth="2"/>
        {series(4, i => pad(1 + i, 'A' + (1 + i), 122 + 172 * i, 297, 72, 72, 'round'))}
        {series(4, i => pad(5 + i, ['B1', 'C1', 'C2', 'B2'][i], 122 + 172 * i, 382, 107, 58))}
      </>;
      case 'SEM': return <>
        {pad(1, 'A1', 85, 91)}{pad(2, 'A2', 85, 179)}
        {rocker(235, 6, 'SW 1')}{rocker(392, 9, 'SW 2')}
        {mark(598, 41, 'FLAPS')}
        {series(4, i => pad(18 + i, String(i + 1), 597, 80 + 54 * i, 79, 46))}
        {pad(-1, 'FLAPS', 691, 160, 78, 123, 'light')}
        {pad(12, 'START', 85, 282, 82, 82, 'red')}
        {series(3, i => pad(3 + i, 'B' + (i + 1), 208 + i * 121, 281))}
        {mark(198, 343, 'MODE')}{series(4, i => pad(13 + i, String(i + 1), 78 + i * 80, 385, 68, 55, 'light'))}
        {pad(17, 'C1', 437, 385, 88, 55)}
        {pad(-2, 'GEAR', 633, 309, 108, 45, 'light')}
        {series(3, i => pad(panel.vertical ? 22 + i : 24 - i, ['UP', '0', 'DN'][i], 551 + i * 72, 385, 61, 55))}
      </>;
      case 'FSM-GA': return <>
        {series(4, i => pad(i + 1, ['HDG', 'TRK', 'NAV', 'APR'][i], 75, 81 + 76 * i, 87))}
        {series(4, i => pad(i + 5, ['ALT', 'LVL', 'VNAV', 'IAS'][i], 685, 81 + 76 * i, 87))}
        {dial(217, 140, 17, 18, 23, 'HDG / TRK')}{dial(543, 140, 19, 20, 24, 'ALT SEL')}
        {pad(9, 'AP', 327, 75, 86, 56)}{pad(10, 'FD', 433, 75, 86, 56)}
        {pad(11, 'YD', 380, 152, 86, 56)}{pad(12, 'VS', 380, 228, 86, 56)}
        {pad(21, 'VS A', 337, 299, 72, 51)}{pad(22, 'VS B', 423, 299, 72, 51)}
        <path d="M130 340H630" stroke="#81909b" strokeWidth="1.5"/>
        {series(4, i => pad(i + 13, ['AVIONICS', 'LANDING', 'STROBE', 'NAV LT'][i], 147 + i * 155, 387, 136, 55))}
      </>;
      case 'STEM': return <>
        {mark(87, 47, 'TOGGLE')}{pad(15, 'UP', 86, 92)}{pad(16, 'DN', 86, 171)}
        {pad(-1, 'LEVER', 86, 256, 92, 54, 'light')}{pad(23, 'UP', 86, 325, 92, 48)}{pad(24, 'DN', 86, 386, 92, 48)}
        {dial(244, 100, 17, 18, 21, 'EN 1')}{dial(244, 300, 19, 20, 22, 'EN 2')}
        {rocker(413, 9, 'SW 1')}{rocker(552, 12, 'SW 2')}
        {pad(1, 'A1', 413, 289)}{pad(2, 'A2', 552, 289)}{pad(3, 'C1', 482, 378, 94, 69, 'red')}
        {series(5, i => pad(4 + i, 'B' + (i + 1), 681, 70 + i * 77, 82))}
      </>;
      case 'ATEM': return <>
        {series(2, i => <g transform={`translate(${i ? 684 : 80},224)`}>
          <rect x="-58" y="-93" width="116" height="186" rx="15" fill="#141a21" stroke="#85919a"/>
          {series(4, n => <path d={`M${n * 24 - 48} -66 l15 -19 M${n * 24 - 48} 85 l15 -19`} stroke="#f4e9c4" strokeWidth="12"/>)}
          {pad(i ? 3 : 8, i ? 'SAFE' : 'ARMED', 0, 0, 94, 100, i ? 'key' : 'red')}
        </g>)}
        {mark(261, 114, 'POSITIONS')}
        {series(4, i => pad(4 + i, String(i + 1), 213 + i % 2 * 95, 180 + Math.floor(i / 2) * 89, 81, 74))}
        {mark(491, 55, 'HAT / ENCODER')}
        <circle cx="491" cy="210" r="128" fill="#19212a" stroke="#8394a1" strokeWidth="3"/>
        {pad(9, 'UP', 491, 120, 80, 54)}{pad(10, 'DN', 491, 300, 80, 54)}
        {pad(12, 'L', 403, 210, 62, 60)}{pad(11, 'R', 579, 210, 62, 60)}
        {pad(13, 'PUSH', 491, 210, 86, 86, 'push')}
        {pad(1, 'A', 442, 385, 78, 53)}{pad(2, 'B', 540, 385, 78, 53)}
      </>;
    }
  }
  return <svg width="100%" height="100%" viewBox={`0 0 ${panelWidth} ${panelHeight}`} role="group" aria-label={panel.name + ' panel'}
    fontFamily="Arial,sans-serif" textAnchor="middle" className="panel-face">
    <defs>
      {Object.entries({
        plate: ['#35424d', '#1c252e'], key: ['#52616d', '#29343e'], light: ['#f9fafb', '#adbfca'],
        red: ['#db5743', '#95362d'], blue: ['#3586cc', '#22547e'], push: ['#778c98', '#334452'],
      }).map(([name, [top, bottom]]) => <linearGradient key={name} id={id + name} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor={top}/><stop offset="1" stopColor={bottom}/>
      </linearGradient>)}
    </defs>
    <style>{'.panel-face .hit{cursor:pointer;outline:none}.panel-face .hit:hover .cap,.panel-face .hit:focus .cap{stroke:#63e8ff;stroke-width:4}'}</style>
    <rect width="760" height="448" rx="30" fill="#111a23"/>
    <rect x="6" y="6" width="748" height="434" rx="25" stroke="#637481" strokeWidth="2" fill={paint('plate')}/>
    {series(4, n => <g transform={`translate(${n % 2 ? 734 : 26},${n < 2 ? 26 : 420})`}>
      <circle r="9" fill="#131a21" stroke="#677682" strokeWidth="2"/>
      <path d="M-4 -4L4 4" stroke="#6f7c83" strokeWidth="2.5"/>
    </g>)}
    {contents()}
  </svg>;
});
