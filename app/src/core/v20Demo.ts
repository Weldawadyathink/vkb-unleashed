import { NG_PAIR } from './block';
import { setLogicType, logicFields } from './logic';
import { setRgb } from './lighting';
import type { Setting } from './settings';
import { checkPair, ngAdvanced, ngAxis, ngCurve, ngOutput, ngVirtual, type NgPair } from './v20';
import { ngButtonFields, setNgFunction } from './v20Buttons';
import { createEncoder } from './v20Encoder';
import { createNgLight, ngLightAt, ngLightSettings } from './v20Lighting';
import { routingFields } from './v20Routing';
import { ngUnitFields } from './v20Units';

/** An intentionally synthetic two-record example. No device, calibration data,
 * local unit match or USB write capability accompanies this draft. */
export function ngDemo(): NgPair {
  const b = new Uint8Array(NG_PAIR);
  const set = (fields: Setting[], label: string, value: number) => {
    const field = fields.find(f => f.label === label);
    if (!field) throw new Error('Missing example setting · ' + label);
    field.write(b, value);
  };
  b.set([0x0c, 0x22, 0x11, 0xa0], 6);
  b[0x1d] = 32;
  b.fill(0x3f, 0x3e, 0x46);
  ngAdvanced.write(b, 1);
  for (let i = 0; i < 32; i++) {
    b.set([i | (i < 4 ? 32 : 0), (i < 2 ? 1 : 0) | ((i & 7) << 1), 12, 0], ngAxis(i));
    if (i < 2) b.set([0, 8, 0, 5], ngVirtual(i));
  }
  b.fill(128, ngCurve(0), ngCurve(7) + 10);
  b.set([80, 86, 94, 101, 108, 114, 119, 123, 126, 128], ngCurve(0));
  b.fill(255, ngOutput(0), ngOutput(127) + 2);
  for (let i = 0; i < 128; i++) {
    setNgFunction(b, 'contact', i, 'button');
    setNgFunction(b, 'layer', i, 'button');
  }
  setNgFunction(b, 'contact', 2, 'shift');
  const fourth = () => ngButtonFields(b, 'contact', 3);
  set(fourth(), 'Use Shift 1', 1);
  set(fourth(), 'Shift 1 destination', 26);
  createEncoder(b, 4);
  const unit = ngUnitFields(0);
  unit.type.write(b, 1); unit.axes.write(b, 4); unit.buttons.write(b, 6); unit.encoders.write(b, 1);
  const zones = () => routingFields(b, 'Zones', 0);
  set(zones(), 'Conversion', 3);
  set(zones(), 'Input axis', 3);
  set(zones(), 'Zones', 4);
  set(zones(), 'First virtual button', 29);
  setLogicType(b, 0, 2);
  set(logicFields(b, 0).output, 'Output layer', 1);
  set(logicFields(b, 0).output, 'Output number', 25);
  createNgLight(b, 'controller', 0);
  setRgb(b, ngLightAt(b, 'controller', 0), 0, [0, 4, 6]);
  createNgLight(b, 'profile', 0);
  const rule = () => ngLightSettings(b, 'profile', 0);
  set(rule().source, 'Trigger', 20);
  set(rule().source, 'Boolean record', 1);
  set(rule().effect, 'LED number', 9);
  setRgb(b, ngLightAt(b, 'profile', 0), 0, [7, 3, 0]);
  return { name: 'V20 demo · Button chord', data: checkPair(b), demo: true };
}
