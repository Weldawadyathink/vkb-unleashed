// VKB-Link 0.8.2, HidCtlDeviceData, SendData2Target and SendData2Source.
// All lengths and offsets below exclude the HID report ID.
export const BUS_INPUT = 0x0b;
// This distinct source branch appears in 0.8.2 at 0x00408D56.
export const JOYSTICK_BUS_PID = 0x5922;
export const busInputId = (pid: number) => pid === JOYSTICK_BUS_PID ? 1 : BUS_INPUT;
export const BUS_DATA = 0x0a;
export const BUS_SHIFTS = 0x0d;
export const BUS_REPORT_BYTES = 63;
export const SHIFT_MASK = 0x7f03;

export function checkAddress(pid: number) {
  if (!Number.isInteger(pid) || pid < 1 || pid > 0xffff)
    throw new Error('Enter the four-digit USB product ID of the source.');
  return pid;
}

export function busFrame(pid: number, data: Uint8Array) {
  checkAddress(pid);
  if (pid === JOYSTICK_BUS_PID ? data.length < 24 || data.length > BUS_REPORT_BYTES : data.length !== BUS_REPORT_BYTES)
    throw new Error('Unexpected virtual bus report size.');
  const frame = new Uint8Array(BUS_REPORT_BYTES);
  frame.set([0xa5, BUS_DATA, pid & 255, pid >> 8]);
  // The utility submits 64 bytes including the ID and 4-byte envelope.
  if (pid === JOYSTICK_BUS_PID) frame.set(data.subarray(8, 24), 4);
  else frame.set(data.subarray(0, BUS_REPORT_BYTES - 4), 4);
  return frame;
}

export function shiftWord(data: Uint8Array) {
  if (data.length !== BUS_REPORT_BYTES || data[46] !== 0xa5) return;
  return (data[44] & 3) | ((data[44] & 252) << 6) | ((data[45] & 128) << 7);
}

export function shiftFrame(word: number) {
  if (!Number.isInteger(word) || word < 0 || word > SHIFT_MASK || (word & ~SHIFT_MASK))
    throw new Error('Invalid global shift state.');
  const frame = new Uint8Array(BUS_REPORT_BYTES);
  frame.set([0xa5, BUS_SHIFTS, word & 255, word >> 8]);
  return frame;
}

export function checkBusFrame(frame: Uint8Array) {
  if (frame.length === BUS_REPORT_BYTES && frame[0] === 0xa5) {
    const word = frame[2] | frame[3] << 8;
    if (frame[1] === BUS_DATA && (word !== JOYSTICK_BUS_PID || !frame.subarray(20).some(Boolean))) {
      checkAddress(word); return;
    }
    if (frame[1] === BUS_SHIFTS && !(word & ~SHIFT_MASK) && !frame.subarray(4).some(Boolean)) return;
  }
  throw new Error('Invalid controller link report.');
}
