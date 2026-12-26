import { NG_RECORD } from './block';
import type { Region } from './schema';

// Keep offsets local to a single record, as in the change list. A table's
// name describes its location. Only the restore mask identifies editable bits.
function record(build: (add: (start: number, width: number, group: Region['group'], name: string, count?: number) => void) => void) {
  const ranges: Region[] = [];
  let next = 0;
  function gap(end: number) {
    if (next < end) ranges.push({ start: next, end: end - 1, name: 'Not decoded', group: 'unknown' });
  }
  build((start, width, group, name, count = 1) => {
    if (start < next || start + count * width > NG_RECORD) throw new Error('Invalid V20 table range.');
    gap(start);
    for (let i = 0; i < count; i++) {
      const at = start + i * width;
      ranges.push({ start: at, end: at + width - 1, group, name: count === 1 ? name : name + ' ' + (i + 1) });
    }
    next = start + width * count;
  });
  gap(NG_RECORD);
  return ranges;
}

export const controllerMap = record(add => {
  add(0x000, 4, 'header', 'Raw prefix or .cfg checksum');
  add(0x006, 2, 'header', 'Firmware version');
  add(0x008, 1, 'header', 'Controller type');
  add(0x00b, 21, 'options', 'Controller settings');
  add(0x020, 2, 'options', 'System address');
  add(0x024, 1, 'options', 'Modifier delay and encoder reports');
  add(0x025, 1, 'options', 'Trim time');
  add(0x026, 2, 'ext', 'Register mask');
  add(0x034, 9, 'options', 'Mouse settings');
  add(0x03e, 1, 'leds', 'Lighting channel mask', 8);
  add(0x046, 1, 'ext', 'Serial port', 3);
  add(0x04e, 24, 'ext', 'External module', 8);
  add(0x10e, 6, 'leds', 'Shared lighting rule', 32);
  add(0x800, 8, 'ext', 'Unit binding', 24);
});

export const profileMap = record(add => {
  add(0x00c, 1, 'buttons', 'Advanced mapping');
  add(0x020, 12, 'axes', 'Virtual input', 32);
  add(0x1a0, 4, 'axes', 'Logical axis', 32);
  add(0x220, 10, 'axes', 'Response curve', 8);
  add(0x270, 6, 'buttons', 'POV hat', 4);
  add(0x288, 6, 'axes', 'Combine rule', 8);
  add(0x2b8, 4, 'ext', 'Folding trigger');
  add(0x2bd, 3, 'ext', 'Brake lever');
  add(0x2c0, 4, 'axes', 'Axis zones', 8);
  add(0x2e0, 6, 'axes', 'Axis thresholds', 8);
  add(0x3f8, 6, 'leds', 'Profile lighting rule', 20);
  add(0x470, 8, 'buttons', 'Boolean rule', 30);
  add(0x6c0, 2, 'buttons', 'Logical output', 128);
  add(0x800, 3, 'buttons', 'Physical contact', 128);
  add(0x9e0, 3, 'buttons', 'Virtual button', 128);
});
