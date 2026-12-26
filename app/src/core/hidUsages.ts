const generic: Record<number, string> = {
  1: 'Pointer', 2: 'Mouse', 4: 'Joystick', 5: 'Gamepad', 6: 'Keyboard', 7: 'Keypad', 8: 'Multi-axis controller',
  0x30: 'X', 0x31: 'Y', 0x32: 'Z', 0x33: 'Rx', 0x34: 'Ry', 0x35: 'Rz',
  0x36: 'Slider', 0x37: 'Dial', 0x38: 'Wheel', 0x39: 'Hat',
};
const simulation: Record<number, string> = {
  1: 'Flight simulation', 0x20: 'Flight control stick', 0x21: 'Flight stick', 0x22: 'Cyclic control',
  0xb0: 'Aileron', 0xb1: 'Aileron trim', 0xb2: 'Anti-torque', 0xb3: 'Autopilot', 0xb4: 'Chaff',
  0xb5: 'Collective', 0xb6: 'Dive brake', 0xb7: 'Countermeasures', 0xb8: 'Elevator',
  0xb9: 'Elevator trim', 0xba: 'Rudder', 0xbb: 'Throttle', 0xbc: 'Flight communications',
  0xbd: 'Flare', 0xbe: 'Landing gear', 0xbf: 'Toe brake', 0xc0: 'Trigger', 0xc1: 'Weapons arm',
  0xc2: 'Weapons select', 0xc3: 'Wing flaps', 0xc4: 'Accelerator', 0xc5: 'Brake', 0xc6: 'Clutch',
  0xc7: 'Shifter', 0xc8: 'Steering', 0xc9: 'Turret direction', 0xca: 'Barrel elevation', 0xcb: 'Dive plane',
  0xcc: 'Ballast', 0xcd: 'Bicycle crank', 0xce: 'Handle bars', 0xcf: 'Front brake', 0xd0: 'Rear brake',
};
export const isAxisUsage = (page: number, code: number) =>
  page === 1 && code >= 0x30 && code <= 0x38 || page === 2 && !!simulation[code];

export function hidUsage(page: number, usage: number) {
  const known = page === 1 ? generic[usage] : page === 2 ? simulation[usage] : undefined;
  return known ?? (page === 9 ? 'Button ' + usage :
    (page >= 0xff00 ? 'Vendor ' : 'Usage ') + page.toString(16).toUpperCase() + '/' + usage.toString(16).toUpperCase());
}
