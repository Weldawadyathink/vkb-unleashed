import { ledCss } from '../core/schema';
import { maskColor, type RGB } from '../core/lighting';

const presets: [string, RGB][] = [
  ['Off', [0, 0, 0]], ['White', [7, 7, 7]], ['Red', [7, 0, 0]], ['Amber', [7, 3, 0]],
  ['Green', [0, 7, 0]], ['Teal', [0, 6, 5]], ['Blue', [0, 0, 7]], ['Violet', [4, 0, 7]],
];

export function Color({ name, value, set, mask = 7 }: { name: string; value: RGB; set: (value: RGB) => void; mask?: number }) {
  return <div className="color-editor">
    <div className="spread">
      <b>{name}</b>
      <span className="led-chip" style={{ backgroundColor: ledCss(maskColor(value, mask)) }}/>
      <code>{value.join(' · ')}</code>
    </div>
    {['Red', 'Green', 'Blue'].map((ch, i) => <label key={ch} className={'channel channel-' + i}>
      <span>{ch}</span>
      <input type="range" aria-label={name + ' ' + ch} value={value[i]} min={0} max={7} step={1}
        onChange={e => { const rgb: RGB = [...value]; rgb[i] = +e.target.value; set(rgb); }}/>
      <code>{value[i]}</code>
    </label>)}
    <div className="palettes">
      {presets.map(([label, rgb]) => <button key={label} aria-label={name + ' preset ' + label} title={label}
        style={{ backgroundColor: ledCss(rgb) }} onClick={() => set(maskColor(rgb, mask))}/>)}
    </div>
    {mask !== 7 && <small>{mask ? 'Available channels · ' + ['R', 'G', 'B'].filter((_, i) => mask & 1 << i).join(' ') :
      'No channels assigned in Hardware'}</small>}
  </div>;
}
