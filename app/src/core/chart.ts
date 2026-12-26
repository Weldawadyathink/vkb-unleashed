// The stick as a chart: which controls it has, how they group, and what each one sends.
// This is the model behind the picture; nothing here draws anything.
import { logicalEntry, logicalFunction, physicalEntry, physicalFunction, setLogical } from './schema';
import { premium, twoEncoders, type GladiatorParts } from './gladiator';
import type { Control } from './wiring';
import { encoderModifier, encoderRoute } from './encoder';
import { extensionEntry, physicalOwner, referencedLines, setPlainShift } from './physical';
import { outputName } from './outputs';
import { boundedIndex } from './settings';
import { isPovOnlyAvailable, miniSwitchLines, USTICK } from './miniSwitch';

/** `glyph` is one of the drawn marks (up, down, left, right, push, dot) or a short text such as "F1". */
export interface RowDef { key: string; glyph: string; label: string }
export interface GroupDef { id: string; title: string; rows: RowDef[] }

/** The mini-stick's click, the one push A1 has. */
export const MINI_CLICK = 'mini-stick.push';

const way = (id: string, push = `${id}.push`): RowDef[] => [
  { key: push, glyph: 'push', label: 'push' }, { key: `${id}.up`, glyph: 'up', label: 'up' }, { key: `${id}.down`, glyph: 'down', label: 'down' },
  { key: `${id}.left`, glyph: 'left', label: 'left' }, { key: `${id}.right`, glyph: 'right', label: 'right' },
];

/**
 * A Gladiator EVO with an SCG grip, in two columns. `inner` is the side the grip's hats face: the left column for a
 * left-hand stick, the right column for a right-hand one.
 *
 * A1 is the mini-stick, and its push is the mini-stick's own click (line 13). VKB's tables also give A1 a push on
 * line 34, for a plain four-way hat fitted in that spot; on a mini-stick grip nothing closes it (tried on a left-hand
 * stick, in every mini-stick mode), so it is not drawn.
 */
export const SCG_CHART: { inner: GroupDef[]; outer: GroupDef[] } = {
  inner: [
    { id: 'b1', title: 'B1 · side button', rows: [{ key: 'b1', glyph: 'dot', label: 'press' }] },
    { id: 'a4', title: 'A4 · top hat', rows: way('a4') },
    { id: 'a3', title: 'A3 · centre hat', rows: way('a3') },
    { id: 'a1', title: 'A1 · mini-stick', rows: way('a1', MINI_CLICK) },
    { id: 'f', title: 'Base buttons', rows: [{ key: 'f2', glyph: 'F2', label: 'F2' }, { key: 'f1', glyph: 'F1', label: 'F1' }, { key: 'f3', glyph: 'F3', label: 'F3' }] },
    { id: 'sw1', title: 'Sw1 · base switch', rows: [{ key: 'sw1.up', glyph: 'up', label: 'up' }, { key: 'sw1.down', glyph: 'down', label: 'down' }] },
  ],
  outer: [
    { id: 'a2', title: 'A2 · red button', rows: [{ key: 'a2', glyph: 'dot', label: 'press' }] },
    { id: 'rapid', title: 'Rapid-fire trigger', rows: [{ key: 'rapid.fire.up', glyph: 'up', label: 'up' }, { key: 'rapid.fire.down', glyph: 'down', label: 'down' }] },
    { id: 'trigger', title: 'Main trigger', rows: [{ key: 'trigger.1', glyph: '1', label: 'first stage' }, { key: 'trigger.2', glyph: '2', label: 'second stage' }] },
    { id: 'c1', title: 'C1 · thumb hat', rows: way('c1') },
    { id: 'd1', title: 'D1 · pinky button', rows: [{ key: 'd1', glyph: 'dot', label: 'press' }] },
    { id: 'en', title: 'Base dial', rows: [{ key: 'en.a', glyph: 'up', label: 'one way' }, { key: 'en.b', glyph: 'down', label: 'the other way' }] },
  ],
};

/**
 * The EVO's axes, by logical slot, in the order the factory configuration uses. `note` is for the two whose numbers run
 * the opposite way to what a person expects.
 */
export const SCG_AXES: { slot: number; label: string; note?: string }[] = [
  { slot: 0, label: 'Stick X' },
  { slot: 1, label: 'Stick Y', note: 'This one runs backwards from what you might expect: the value goes down as the stick goes forward.' },
  { slot: 2, label: 'Twist' },
  { slot: 3, label: 'Base wheel', note: 'The small analogue wheel on the base is often mapped to throttle. The rotary encoder sends button presses.' },
  { slot: 4, label: 'Mini-stick X' }, { slot: 5, label: 'Mini-stick Y' },
];

const premiumGroups = [...SCG_CHART.inner, ...SCG_CHART.outer];

/** Keep spare lines reserved in the editor even when the installed part
 * has fewer controls. A1's discrete push and analogue click are separate. */
export function gladiatorChart(block: Uint8Array, parts: GladiatorParts = premium) {
  const second = twoEncoders(block, parts);
  const groups = premiumGroups.filter(g => parts.rapid || g.id !== 'rapid').map(g => {
    if (g.id === 'a1' && !parts.mini) return { ...g, title: 'A1 · four-way hat', rows: way('a1') };
    if (g.id === 'c1' && !parts.thumbHat)
      return { ...g, title: 'C1 · thumb button', rows: [{ key: 'c1.push', glyph: 'dot', label: 'press' }] };
    if (g.id === 'sw1' && second) return { ...g, title: 'Base encoder · 3–4',
      rows: [{ key: 'sw1.up', glyph: 'A', label: 'contact A' }, { key: 'sw1.down', glyph: 'B', label: 'contact B' }] };
    if (g.id === 'en' && second) return { ...g, title: 'Base encoder · 1–2' };
    return g;
  });
  return { groups, axes: parts.mini ? SCG_AXES : SCG_AXES.slice(0, 4), second, mini: parts.mini };
}

/** True when this configuration is one the chart can draw: every control it names is wired somewhere. */
export function chartFits(controls: ReadonlyMap<number, Control>): boolean {
  const keys = new Set([...controls.values()].map((c) => c.key));
  return keys.has('a1.push') && premiumGroups.every((g) => g.rows.every((r) => keys.has(r.key)));
}

export const lineOf = (controls: Map<number, Control>, key: string): number | null => {
  for (const [line, c] of controls) if (c.key === key) return line;
  return null;
};

// ---------------------------------------------------------------- what a control sends ---

/** 0 = nothing held, 1 = SHIFT1 held, 2 = SHIFT2 held. */
export type Layer = 0 | 1 | 2;

export interface Sends {
  text: string;
  /** One-based joystick usages. A logical line can send a pair in one report. */
  buttons?: number[];
  /** The line whose output entry decides what is sent (1-based): the control's own, or the one a shift moves it to. */
  via: number;
  /** A plain button, auto-numbered button or nothing: what the chart can edit directly. */
  simple: boolean;
  /** Set when what is sent is a direction of a hat (1-based hat number). */
  hat?: { n: number; dir: string };
  /** Encoder actions that change a trimmer do not pulse a virtual line. */
  trimAxis?: number;
  scroll?: boolean;
}

/**
 * Whether a hat's reported value (0 = up, clockwise in eighths, 8 = centred) includes a direction. A diagonal counts
 * for both of its neighbours.
 */
export function hatIncludes(value: number, dir: string): boolean {
  const at = ['up', 'right', 'down', 'left'].indexOf(dir) * 2;
  return value < 8 && at >= 0 && [(at + 7) % 8, at, (at + 1) % 8].includes(value);
}

const title = (s: string) => s[0].toUpperCase() + s.slice(1);

function output(block: Uint8Array, line: number): Omit<Sends, 'via'> {
  const l = logicalFunction(block, line - 1);
  if (l.button !== null) {
    const second = block[logicalEntry(line - 1) + 1] + 1;
    const buttons = second <= 127 && second !== l.button ? [l.button, second] : [l.button];
    return { text: `Button ${l.button}${l.detail ? ' ' + l.detail : ''}`, simple: true, buttons };
  }
  if (l.kind === 'No function') return { text: 'nothing', simple: true };
  if (l.kind === 'Hat') { const [hat, dir] = l.detail.split(', '); return { text: `${title(hat)} ${dir}`, simple: false, hat: { n: +hat.slice(4), dir } }; }
  return { text: outputName(block, line - 1), simple: false };
}

function encoderOutput(b: Uint8Array, line: number, layer: Layer, second: boolean): Sends {
  const owner = line - (second ? 2 : 1);
  if (owner >= 127) return { via: line, simple: false, text: 'Incomplete encoder' };
  const index = layer && encoderModifier(b, owner, layer) === 1 ? layer : 0;
  const { value, axis, slot, factor, action } = encoderRoute(b, owner, index);
  if (action) {
    const multiplier = slot === undefined ? '×' + factor : 'slot ' + (slot + 1) + (factor ? ' · ×' + factor : ' · unset');
    const name = axis ? 'Trim axis ' + axis : 'Scroll ' + (value & 1 ? '−' : '+');
    return { via: line, simple: false, trimAxis: axis, scroll: !axis, text: name + ' · ' + multiplier };
  }
  if (!value) return { via: line, simple: false, text: 'nothing' };
  const via = value + (second ? 1 : 0);
  return { ...output(b, via), via, simple: false };
}

/** What the control on `line` (1-based) sends to the PC with the given shift held. */
export function rowSends(block: Uint8Array, line: number, layer: Layer = 0): Sends {
  const owner = physicalOwner(block, line - 1);
  if (owner !== line - 1)
    return block[physicalEntry(owner)] >> 3 === 12 ? encoderOutput(block, line, layer, true)
      : { via: line, simple: false, text: 'Boolean · pair ' + (owner + 1) };
  const p = physicalFunction(block, line - 1);
  const b0 = block[physicalEntry(line - 1)], b1 = block[physicalEntry(line - 1) + 1];
  if (p.plain) {
    const moved = layer === 1 ? b0 & 0x7f : layer === 2 ? b1 & 0x7f : 0x7f;
    const via = layer && moved !== 0x7f ? moved + 1 : line;
    return { ...output(block, via), via };
  }
  if (p.kind === 'Encoder') return encoderOutput(block, line, layer, false);
  if (p.kind === 'POV switch') { const [hat, dir] = p.detail.split(', '); return { text: `${title(hat)} ${dir}`, via: line, simple: false, hat: { n: +hat.slice(4), dir } }; }
  if (p.kind === 'uStick switch') {
    const pov = isPovOnlyAvailable(block) && (block[extensionEntry(line - 1)] & 1);
    return { text: pov ? 'Switches POV ' + ((b1 & 3) + 1) : 'Switches hat / axes', via: line, simple: false };
  }
  if (p.kind === 'No function') return { text: 'nothing', via: line, simple: false };
  if (p.kind === 'SHIFT') { const [which, ...how] = p.detail.split(' + '); return { text: `${which} key${how.length ? ` (${how.join(', ')})` : ''}`, via: line, simple: false }; }
  return { text: p.detail ? `${p.kind}: ${p.detail}` : p.kind, via: line, simple: false };
}

/** Whether any control is set up as SHIFT1 or SHIFT2, i.e. whether there is more than one layer to show. */
export function shiftsInUse(block: Uint8Array): { shift1: boolean; shift2: boolean } {
  let shift1 = false, shift2 = false;
  for (let line = 0; line < 128; line++) {
    const b0 = block[physicalEntry(line)];
    if (b0 >> 3 === 9) { shift1 ||= !!(b0 & 1); shift2 ||= !!(b0 & 2); }
    else if (b0 >> 3 === 12 || b0 >> 3 === 4) line++;
  }
  return { shift1, shift2 };
}

// ---------------------------------------------------------------- editing through the chart ---

const PLAIN = [0xff, 0x7f];                       // a button with no shift lines, as the factory writes it

/** What a control is, as far as the chart lets you choose: an ordinary button, or one of the two shift keys. */
export type Role = 'button' | 'shift1' | 'shift2' | 'other';

export function roleOf(block: Uint8Array, line: number): Role {
  if (physicalOwner(block, line - 1) !== line - 1) return 'other';
  const b0 = block[physicalEntry(line - 1)];
  if (b0 & 0x80) return 'button';
  if (b0 >> 3 === 9 && (b0 & 3) === 1) return 'shift1';
  if (b0 >> 3 === 9 && (b0 & 3) === 2) return 'shift2';
  return 'other';
}

/** Make the control a button again (as it was, if it was one) or a momentary SHIFT1 / SHIFT2 key. */
export function setRole(block: Uint8Array, original: Uint8Array, line: number, role: 'button' | 'shift1' | 'shift2'): void {
  if (roleOf(block, line) === 'other') throw new Error('Edit this physical function in Buttons.');
  const at = physicalEntry(line - 1);
  if (role === 'button') block.set(original[at] & 0x80 ? original.subarray(at, at + 2) : PLAIN, at);
  else block.set([role === 'shift1' ? 0x49 : 0x4a, 0xff], at);
}

// ---------------------------------------------------------------- one control, one choice ---

/** What a control should be, as the chart offers it. `same` is for a shift layer: send what it sends normally. */
export type Choice = 'button' | 'shift1' | 'shift2' | 'none' | 'same';

const sendsButton = (block: Uint8Array, line: number) => { const k = logicalFunction(block, line - 1).kind; return k === 'Button' || k === 'Auto'; };

/** Null when the control does something the chart cannot set (a hat direction, a dial, a keyboard key). */
export function choiceOf(block: Uint8Array, line: number, layer: Layer): Choice | null {
  const role = roleOf(block, line);
  if (role === 'shift1' || role === 'shift2') return layer === 0 ? role : null;
  if (role !== 'button') return null;
  const sends = rowSends(block, line, layer);
  if (layer !== 0 && sends.via === line) return 'same';
  if (!sends.simple) return null;
  return sendsButton(block, sends.via) ? 'button' : 'none';
}

/**
 * Make the control a button, a shift key or nothing; on a shift layer, give it its own output on a spare line (or take
 * that away with `same`). A control that becomes a button again gets back the number it had, or the lowest free one.
 */
export function setChoice(block: Uint8Array, original: Uint8Array, line: number, layer: Layer, choice: Choice, wired: (line: number) => boolean): void {
  if (layer === 0) {
    if (choice === 'shift1' || choice === 'shift2') { setRole(block, original, line, choice); return; }
    if (choice === 'same') return;
    if (roleOf(block, line) !== 'button') setRole(block, original, line, 'button');
    if (choice === 'none') setLogical(block, line - 1, 'none');
    else if (!sendsButton(block, line)) {
      const at = logicalEntry(line - 1);
      if (sendsButton(original, line)) block.set(original.subarray(at, at + 2), at);
      else setLogical(block, line - 1, 'button', freeButton(block, line, wired));
    }
    return;
  }
  if (choice === 'same') { setLayered(block, line, layer, null, wired, original); return; }
  if (choice !== 'button' && choice !== 'none') return;
  let via = rowSends(block, line, layer).via, fresh = false;
  if (via === line) {
    const spare = freeLine(block, wired);
    if (!spare) throw new Error('No free shift line. Pick a target explicitly in Buttons.');
    setLayered(block, line, layer, spare); via = spare; fresh = true;
  }
  if (choice === 'none') setLogical(block, via - 1, 'none');
  else if (fresh || !sendsButton(block, via)) setLogical(block, via - 1, 'button', freeButton(block, via, wired));
}

/** Set the joystick button a control sends with the given shift held. */
export function setButton(block: Uint8Array, original: Uint8Array, line: number, layer: Layer, button: number): void {
  const via = rowSends(block, line, layer).via, at = logicalEntry(via - 1);
  const secondary = logicalFunction(block, via - 1).kind === 'Button' ? block[at + 1] : 255;
  // the factory says "its own number" as FF FF: typing that number back restores those bytes, not an equivalent pair
  if (button === via && secondary === 255 && logicalFunction(original, via - 1).auto) block.set(original.subarray(at, at + 2), at);
  else { setLogical(block, via - 1, 'button', button); block[at + 1] = secondary; }
}

/** Lines something can make active: the wired ones, and the spare lines buttons act as while a shift is held. */
function reachable(block: Uint8Array, wired: (line: number) => boolean): Set<number> {
  const out = referencedLines(block);
  for (let l = 1; l <= 128; l++) {
    if (!wired(l)) continue;
    out.add(l);
    const at = physicalEntry(l - 1);
    if (block[at] & 0x80) for (const s of [block[at] & 0x7f, block[at + 1] & 0x7f]) if (s !== 0x7f) out.add(s + 1);
  }
  return out;
}

/** The lowest joystick button no other line sends. A line left on "its own number" counts only if it can be pressed. */
export function freeButton(block: Uint8Array, except: number, wired: (line: number) => boolean): number {
  const reach = reachable(block, wired), used = new Set<number>();
  for (let l = 1; l <= 128; l++) {
    const f = logicalFunction(block, l - 1);
    if (l !== except && f.button !== null && (!f.auto || reach.has(l))) used.add(f.button);
    if (f.kind === 'Button' && block[logicalEntry(l - 1) + 1] !== 255) used.add(block[logicalEntry(l - 1) + 1] + 1);
  }
  let n = 1; while (used.has(n) && n < 128) n++;
  if (n > 127) throw new Error('There are no unused joystick buttons. Choose an output explicitly.');
  return n;
}

/** A line nothing uses: not wired, no job, no output, and not a shift target of any button. Null if there is none. */
export function freeLine(block: Uint8Array, wired: (line: number) => boolean): number | null {
  if (block[0x0e] & 0xc0) return null;
  const taken = referencedLines(block);
  for (let l = 127; l > 40; l--) {
    const at = physicalEntry(l - 1), lg = 0x20c + 2 * (l - 1);
    const idle = block[at] === 0xff && (block[at + 1] | 0x80) === 0xff && block[lg] === 0xff && block[lg + 1] === 0xff;
    if (idle && !taken.has(l) && !wired(l)) return l;
  }
  return null;
}

/**
 * Give a button its own output while a shift is held, on a spare line (returned), or take that away again.
 * A button stores, for each shift, the line it should act as; the spare line's output entry then says what is sent.
 */
export function setLayered(block: Uint8Array, line: number, layer: 1 | 2, spare: number | null,
  wired?: (line: number) => boolean, original?: Uint8Array): void {
  if (roleOf(block, line) !== 'button') throw new Error('Only plain buttons have shift targets.');
  if (spare !== null) boundedIndex(spare - 1, 127);
  const at = physicalEntry(line - 1) + (layer === 1 ? 0 : 1);
  const was = block[at] & 0x7f;
  setPlainShift(block, line - 1, layer - 1, spare ?? 0, original);
  if (spare === null) {
    const lg = logicalEntry(was);
    if (was >= 40 && was !== 0x7f && was + 1 !== line && !wired?.(was + 1) &&
      (!original || original[lg] === 255 && original[lg + 1] === 255) && !referencedLines(block).has(was + 1))
      block.set([0xff, 0xff], lg);
  }
}

// ---------------------------------------------------------------- the mini-stick: hat, axes, and its click ---


/**
 * What the mini-stick is, and what its click does. From the factory the click switches it between a hat and two axes.
 * All four of these were tried on a stick:
 * - with the click an ordinary button and no switching record anywhere, the mini-stick is two axes, permanently;
 * - with a switching record parked on a line nothing is wired to, the mini-stick starts the way that record says
 *   (bit 7: as a hat) and stays that way, since nothing can press it.
 */
export type MiniStick = 'toggle-hat' | 'toggle-axes' | 'hat' | 'axes';

export const MINI_STICK: Record<MiniStick, string> = {
  'toggle-hat': 'switchable, starts as a hat',
  'toggle-axes': 'switchable, starts as axes',
  hat: 'always a hat',
  axes: 'always two axes',
};

const parked = (block: Uint8Array, wired: (line: number) => boolean) =>
  miniSwitchLines(block).filter(l => !wired(l));

/** Null when the configuration is none of the four (a switching record on some other control, say). */
export function miniStick(block: Uint8Array, click: number, wired: (line: number) => boolean): MiniStick | null {
  const lines = miniSwitchLines(block);
  if (lines.length > 1 || physicalOwner(block, click - 1) !== click - 1) return null;
  const source = lines[0];
  if (source !== click && (roleOf(block, click) === 'other' || choiceOf(block, click, 0) === null)) return null;
  if (!source) return 'axes';
  const param = block[physicalEntry(source - 1) + 1];
  // The shortcut only models the single-position cyclic assignment for hat 1.
  // A parked assignment may be an intentional listener for another stick.
  if ((param & 0x7f) !== 0x64 || (isPovOnlyAvailable(block) && block[extensionEntry(source - 1)] & 1)) return null;
  if (source === click) return param & 0x80 ? 'toggle-hat' : 'toggle-axes';
  return !wired(source) && !referencedLines(block).has(source) && param & 0x80 ? 'hat' : null;
}

export function setMiniStick(block: Uint8Array, _original: Uint8Array, click: number, mode: MiniStick, wired: (line: number) => boolean): void {
  const at = physicalEntry(click - 1);
  if (miniStick(block, click, wired) === null) throw new Error('Use Buttons to edit the custom mini-stick assignments.');
  const record = 0x64;
  const install = (line: number, hat: boolean) => {
    block.set([USTICK, record | (hat ? 0x80 : 0)], physicalEntry(line - 1));
    if (isPovOnlyAvailable(block)) block[extensionEntry(line - 1)] &= 0xfe;
  };
  for (const l of parked(block, wired)) block.set([0xff, 0xff], physicalEntry(l - 1));
  const switching = block[at] === USTICK;
  if (mode === 'toggle-hat' || mode === 'toggle-axes') {
    // coming back from being a button (or a shift key): drop the output it was given, as a switching press sends
    // nothing. Not "what it was before": after a write, before is the button.
    if (!switching) block.set([0xff, 0xff], logicalEntry(click - 1));
    install(click, mode === 'toggle-hat');
    return;
  }
  if (switching) {
    // newly a button: left on "its own number" it would send button 13, which the factory layout already uses
    block.set(PLAIN, at);
    setLogical(block, click - 1, 'button', freeButton(block, click, wired));
  }
  if (mode === 'hat') {
    const spare = freeLine(block, wired);
    if (!spare) throw new Error('No free line for the mini-stick switch.');
    install(spare, true);
  }
}

/**
 * What one direction of the mini-stick gives, by mode. It closes no switch: the stick makes a hat direction, or an
 * axis value, out of the mini-stick's position. `hat` is the hat direction the chart would otherwise show.
 */
export function miniStickWay(dir: string, mode: MiniStick | null, hat: string): string {
  const axis = dir === 'up' || dir === 'down' ? 'Y axis' : 'X axis';
  return mode === 'axes' ? axis : mode === 'hat' ? hat : `${hat}, or ${axis}`;
}
