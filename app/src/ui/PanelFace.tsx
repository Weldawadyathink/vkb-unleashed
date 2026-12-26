import { memo, useId, type ReactNode } from 'react';
import { insertContact, inserts } from '../core/stecs';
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
  // Positions in this helper are ordered like the physical switch, even when
  // its actual line numbers are reversed or separated in the profile.
  function hat(x: number, y: number, name: string, [push, up, down, left, right]: number[]) {
    return <g transform={`translate(${x},${y})`}>
      {mark(0, -81, name)}
      <ellipse rx="99" ry="75" fill="#131c25" stroke="#647683" strokeWidth="2"/>
      {pad(up, 'UP', 0, -53, 66, 43)}{pad(down, 'DN', 0, 53, 66, 43)}
      {pad(left, 'L', -69, 0, 57, 48)}{pad(right, 'R', 69, 0, 57, 48)}
      {pad(push, 'PUSH', 0, 0, 64, 48, 'push')}
    </g>;
  }
  function throttleBase() {
    return <>
      <path d="M45 321H715" stroke="#83919a" strokeWidth="2"/>
      {pad(1, 'SYS', 91, 381, 74, 74, 'round')}
      {mark(376, 345, 'SELECTOR', 14)}
      {series(5, i => pad(i + 3, String(i + 1), 198 + i * 89, 384, 74, 54, 'light'))}
      {pad(2, 'START', 659, 381, 101, 69, 'red')}
    </>;
  }
  function contents() {
    switch (panel.type) {
      case 'MCG':
      case 'MCG Ultimate': return <>
        {hat(146, 126, 'RESET', [21, 18, 17, 19, 20])}
        {hat(380, 126, 'MANVR', [5, 1, 2, 3, 4])}
        {hat(614, 126, 'DC', [13, 11, 12, 9, 10])}
        <path d="M47 230H713" stroke="#7c8d98" strokeWidth="2"/>
        {mark(183, 270, 'MAIN TRIGGER')}
        {series(2, i => pad(i + 6, panel.type === 'MCG' ? 'STAGE ' + (i + 1) : 'TRG ' + (i + 1), 183, 310 + 68 * i, 218, 57, 'red'))}
        {pad(15, 'AP OFF', 404, 299, 99, 74, 'red')}{pad(14, 'LVLNG', 618, 299, 99, 74, 'light')}
        {pad(8, 'RING', 404, 384, 97, 58)}{pad(16, 'GUN', 618, 384, 97, 58, 'light')}
      </>;
      case 'MCG levers':
      case 'MCG Ultimate levers': return <>
        {panel.type === 'MCG levers' ? <>
          {mark(231, 83, 'GATE CONT')}{mark(529, 83, 'MASTER MODE')}
          {series(2, i => <g transform={`translate(${231 + 298 * i},152)`}>
            <circle r="60" fill="#121921" stroke="#748492" strokeWidth="3"/>
            {pad(22 + i, 'PUSH', 0, 0, 92, 92, 'push')}
          </g>)}
        </> : <>
          {hat(141, 125, 'GATE CONT', [23, 27, 25, 26, 28])}
          {hat(381, 125, 'MASTER MODE', [22, 31, 29, 30, 32])}
          {mark(609, 47, 'MINI-STICKS')}
          {pad(33, 'PUSH', 611, 98, 133, 60, 'push')}
          {pad(34, 'PUSH', 611, 177, 133, 60, 'push')}
        </>}
        <path d="M45 230H715M452 249V413" stroke="#758593" strokeWidth="2"/>
        {mark(243, 270, 'FOLDING TRIGGER')}
        {series(4, i => pad(101 + i, ['SAFE', 'FIRE 1', 'FIRE 2', 'ARMED'][i], 149 + i % 2 * 188, 312 + 69 * Math.floor(i / 2),
          156, 56, i === 1 || i === 2 ? 'red' : 'key'))}
        {mark(591, 270, 'BRAKE LEVER')}
        {pad(111, 'BRAKE', 591, 312, 202, 56, 'light')}
        {pad(112, 'LOW', 536, 381, 92, 56)}{pad(113, 'HIGH', 646, 381, 92, 56)}
      </>;
      case 'F14': return <>
        {hat(162, 143, 'HAT', [8, 12, 9, 10, 11])}
        {mark(388, 60, 'WEAPON SELECT')}
        {series(4, i => pad(i + 13, String(i + 1), 342 + (i % 2) * 93, 119 + Math.floor(i / 2) * 81, 79, 64, 'light'))}
        {pad(4, 'PUSH', 388, 278, 170, 64, 'push')}
        {mark(614, 60, 'TRIGGER')}
        {series(3, i => pad([2, 1, 6][i], ['STAGE 1', 'STAGE 2', 'LOWER'][i], 614, 119 + 79 * i, 149, 63, i === 2 ? 'key' : 'red'))}
        {pad(3, 'BUTTON', 108, 347, 95, 95, 'round')}{pad(5, 'BUTTON', 226, 347, 95, 95, 'round')}
        {pad(7, 'PINKY', 614, 363, 149, 58)}
      </>;
      case 'KG12': return <>
        {mark(201, 68, 'HAT')}
        <circle cx="201" cy="229" r="111" stroke="#63717e" strokeWidth="3" fill="#171e25"/>
        {pad(4, 'UP', 201, 140, 106, 65)}{pad(1, 'DN', 201, 318, 106, 65)}
        {pad(2, 'L', 104, 229, 87, 65)}{pad(3, 'R', 298, 229, 87, 65)}
        {mark(550, 68, 'GRIP')}
        {pad(5, 'BUTTON', 469, 145, 110, 110, 'round')}{pad(8, 'BUTTON', 631, 145, 110, 110, 'round')}
        {pad(6, 'TRIGGER', 550, 270, 223, 68, 'red')}{pad(7, 'LOWER', 550, 362, 223, 68)}
      </>;
      case 'SCG-M R':
      case 'SCG-M L': {
        const x = (n: number) => panel.type === 'SCG-M R' ? n : 760 - n;
        return <>
          {hat(x(143), 124, 'A1', [byRef.has(5) ? 5 : 26, 10, 9, 11, 12])}
          {hat(380, 124, 'A3', [6, 14, 13, 15, 16])}
          {hat(x(617), 124, 'A4', [7, 18, 17, 19, 20])}
          {hat(x(143), 334, 'C1', [25, 22, 21, 23, 24])}
          {series(3, i => pad([4, 8, 3][i], ['A2', 'B1', 'D1'][i], x(330 + 76 * i), 264, 64, 64, 'round'))}
          {mark(x(410), 323, 'RAPID FIRE')}
          {pad(27, 'UP', x(356), 367, 91, 55)}{pad(28, 'DN', x(464), 367, 91, 55)}
          {mark(x(629), 253, 'TRIGGER')}
          {pad(2, 'STAGE 1', x(629), 295, 132, 56, 'red')}
          {pad(1, 'STAGE 2', x(629), 367, 132, 56, 'red')}
        </>;
      }
      case 'THQ WWII': return <>
        {mark(380, 69, 'QUADRANT GRIP')}
        {series(6, i => pad([12, 14, 13, 11, 10, 9][i], ['1', '2', 'CONTACT 13', '4', '5', '6'][i],
          173 + (i % 3) * 207, 160 + 148 * Math.floor(i / 3), 155, 104))}
      </>;
      case 'STECS throttle': return <>
        {series(2, i => <g transform={`translate(${i ? 644 : 116},0)`}>
          {mark(0, 50, i ? 'RIGHT GRIP' : 'LEFT GRIP')}
          <rect x="-81" y="67" width="162" height="167" rx="27" fill="#171e25" stroke="#798b96" strokeWidth="2"/>
          {pad(i ? 17 : 9, 'TRIGGER', 0, 111, 136, 60)}
          {pad(i ? 18 : 10, 'TRG', 0, 188, 136, 60)}
        </g>)}
        {series(2, i => <g transform={`translate(${i ? 464 : 296},130)`}>
          {mark(0, -80, 'ENCODER ' + (i + 1))}
          <rect x="-64" y="-63" width="128" height="144" rx="20" fill="#141e25" stroke="#7c8a93" strokeWidth="2"/>
          {series(15, n => <path d={`M-56 ${n * 9 - 54} h112`} stroke="#5c6d78" strokeWidth="4"/>)}
          {pad(13 + i * 2, 'A', 0, -26, 83, 53)}
          {pad(14 + i * 2, 'B', 0, 41, 83, 53)}
        </g>)}
        {pad(12, 'RST', 242, 270, 96, 58)}
        {pad(11, 'WEAPON', 380, 270, 106, 58, 'red')}
        {pad(19, 'ENT', 518, 270, 96, 58)}
        {throttleBase()}
      </>;
      case 'STECS inserts': return <>
        {series(6, i => hat(144 + 236 * (i % 3), 122 + 211 * Math.floor(i / 3), inserts[i].name,
          Array.from({ length: 5 }, (_, j) => insertContact(i, j))))}
      </>;
      case 'STECS Space': {
        const h3 = byRef.has(31) || byRef.has(32) || byRef.has(33);
        return <>
          {hat(139, 128, 'POINTER', [15, 17, 18, 19, 20])}
          {hat(366, 128, 'HAT 1', [16, 24, 23, 21, 22])}
          {mark(541, 46, 'SPEED LIM')}{mark(669, 46, h3 ? 'H3' : 'H1')}
          {series(3, i => pad([13, 12, 14][i], ['A', 'PUSH', 'B'][i], 541, 84 + i * 58, 93, 48))}
          {series(3, i => pad([26, 27, 25][i] + (h3 ? 6 : 0), ['UP', 'PUSH', 'DN'][i], 669, 84 + i * 58, 93, 48))}
          {mark(139, 237, 'H2')}
          {series(3, i => pad([28, 30, 29][i], ['L', 'PUSH', 'R'][i], 70 + 69 * i, 275, 60, 48))}
          {pad(9, 'B1', 316, 268, 69, 69, 'round')}{pad(11, 'B2', 415, 268, 69, 69, 'round')}
          {pad(10, 'TRIGGER', 605, 270, 218, 60, 'red')}
          {throttleBase()}
        </>;
      }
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
