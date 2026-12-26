import { CLASSIC_SIZE, firmwareWord, NG_PAIR } from './block';
import type { LiveState } from './input';
import { ledCount } from './lighting';
import { destination, hasPulse, LAYERS, LOGIC_COUNT, logicBase, logicExtension, logicOutputCount, logicSignals, logicType,
  modalNumber, OPERATIONS, pulseDuration, signalLimits, splitCounter, unavailableLogic, type LogicSignal } from './logic';
import { getBits, ledEvent } from './schema';
import { ngLight, ngLights } from './v20Lighting';

export type LogicNode = {
  index: number; op: number; inputs: LogicSignal[]; reads: number[]; consumers: number[]; lights: number[];
  issues: string[];
};

export function signalLabel(s: LogicSignal) {
  return (LAYERS[s.layer] ?? 'Cyclic switch') + ' ' + s.number + (s.width > 1 ? '–' + (s.number + s.width - 1) : '');
}

/** Undefined means the controller has not reported the relevant layer. */
export function signalLevel(s: LogicSignal, live?: LiveState | null) {
  if (!live || s.width !== 1 || s.number > signalLimits[s.layer]) return;
  switch (s.layer) {
    case 0: return live.tail ? live.lines.has(s.number) : undefined;
    case 1: return live.after?.has(s.number);
    case 2: return live.logical?.has(s.number);
    case 4: return live.tail ? s.number === 1 ? live.shift1 : live.shift2 : undefined;
    case 5: return live.tail ? live.subShifts.includes(s.number) : undefined;
    case 6: return live.booleans?.has(s.number);
  }
}

/** Maps only combinational functions. No state, clock edges, hub fan-out or timing. */
export function truthTable(b: Uint8Array, i: number) {
  const op = logicType(b, i);
  if (op < 1 || op > 7) return [];
  const signals = logicSignals(b, i), inverse = !!(b[logicBase(i, b) + 5] & 32);
  return Array.from({ length: 1 << signals.length }, (_, bits) => {
    const inputs = signals.map((_, j) => !!(bits & 1 << (signals.length - j - 1)));
    const active = inputs.map((v, j) => v !== signals[j].inverted);
    const value = op === 1 ? active[0] : op === 2 || op === 5 ? active.every(Boolean) :
      op === 3 || op === 6 ? active.some(Boolean) : active.filter(Boolean).length % 2 === 1;
    return { inputs, result: value !== inverse };
  });
}

function inspectNode(b: Uint8Array, node: LogicNode) {
  const { index, op, issues } = node, at = logicBase(index, b);
  const unsupported = unavailableLogic(b, op);
  if (unsupported) issues.push(unsupported);
  if (!OPERATIONS[op]) return;
  const target = destination(b, at);
  if (op !== 16 && target === 5) issues.push('Output target ' + b[at + 3] + ' is not recognized.');
  const count = logicOutputCount(b, index);
  if (target < 2 && count && b[at + 3] + count > 128) issues.push('Output range extends past line 128.');
  if (target >= 2 && target <= 3 && count > 1) issues.push('Choose a physical or virtual line for multiple outputs.');
  if (op === 13) {
    if (getBits(b, at + 6, 3, 4) > 14) issues.push('The counter modulus exceeds 16.');
    if (splitCounter(b) && (b[at + 7] & 0x38) === 0x28) issues.push('Auto reverse needs a single count input.');
  }
  if (op === 16) {
    if (modalNumber(b, index) > 4) issues.push('Use a modal switch number from 1 to 4.');
    if (b[at + 1] > 7) issues.push('Use at most eight positions per switch.');
    if ((b[at + 4] & 7) === 7 && b.length !== NG_PAIR && firmwareWord(b) >= 0x2170) issues.push('Cyclic switches were retired in firmware 2.17.');
  }
  if (op === 14 || op === 15 || op === 17) {
    if (b.length !== NG_PAIR && (b[at] & 31) >= 16) issues.push('The axis number exceeds 16.');
    if (op === 17) {
      if (b[at + 1] < 2 || b[at + 1] > 15) issues.push('Check the zone count. Use 2 to 15 for multiple zones.');
    } else {
      if (b[at + 1] > 100 || op === 15 && b[at + 2] > 100) issues.push('Each threshold must be at most 100%.');
      if (op === 15) {
        const virtual = !(b[at + 4] & 3);
        const lower = b[at + 1] * (virtual && b[at + 5] & 8 ? -1 : 1);
        const upper = b[at + 2] * (virtual && b[at + 5] & 16 ? -1 : 1);
        if (upper <= lower) issues.push('The second threshold should be above the first.');
      }
    }
  }
  if (op !== 16 && hasPulse(b) && b[logicExtension(index)] & 8 && !pulseDuration(b, index))
    issues.push('Timed output needs a nonzero duration.');
}

/** One graph per draft. Track direct Boolean and LED links, including links to
 * empty records. A feedback path is a review hint, never a reason to rewrite it. */
export function logicGraph(b: Uint8Array) {
  if (b.length === CLASSIC_SIZE) return [];
  const nodes = Array.from({ length: LOGIC_COUNT }, (_, index): LogicNode => ({
    index, op: logicType(b, index), inputs: logicSignals(b, index), reads: [], consumers: [], lights: [], issues: [],
  }));
  const ng = b.length === NG_PAIR;
  // For UI navigation only, assign the two NG lighting lists consecutive keys.
  // A stored layer-7 input has no confirmed table selection on this generation.
  const lights = ng ? (['controller', 'profile'] as const).flatMap(table =>
    Array.from({ length: ngLights[table].count }, (_, i) => ngLight(b, table, i))) :
    Array.from({ length: ledCount(b) }, (_, i) => ledEvent(b, i));
  const outputs = new Map<number, LogicNode[]>();
  for (const [id, led] of lights.entries()) if (led.type === 20) nodes[led.param - 1]?.lights.push(id);
  for (const node of nodes) {
    const { index, op, issues } = node;
    if (!op || !OPERATIONS[op]) continue;
    inspectNode(b, node);
    for (const s of node.inputs) {
      if (ng && s.layer === 7) {
        issues.push('LED event ' + s.number + ' uses an unverified V20 table number. Check the input on the controller.');
        continue;
      }
      const last = s.number + s.width - 1;
      const limit = s.layer === 7 ? lights.length : signalLimits[s.layer];
      if (last > limit) {
        issues.push(signalLabel(s) + ' exceeds the limit of ' + limit + '.');
        continue;
      }
      if (s.layer === 7 && lights[s.number - 1].empty) issues.push('LED event ' + s.number + ' is empty.');
      if (s.layer !== 6) continue;
      for (let id = s.number - 1; id < last; id++) if (!node.reads.includes(id)) {
        node.reads.push(id);
        nodes[id].consumers.push(index);
        if (!nodes[id].op) issues.push('Record ' + (id + 1) + ' is off.');
      }
    }
    const at = logicBase(index, b), target = destination(b, at);
    const count = op === 16 ? 1 : target < 4 ? logicOutputCount(b, index) : 0;
    const key = op === 16 ? 2048 + modalNumber(b, index) : target * 256 + b[at + 3];
    for (let k = 0; k < count; k++) {
      const current = outputs.get(key + k);
      if (current) current.push(node); else outputs.set(key + k, [node]);
    }
  }
  for (const list of outputs.values()) if (list.length > 1) for (const node of list) {
    const others = list.filter(n => n !== node).map(n => n.index + 1);
    const message = (node.op === 16 ? 'Modal switch number also assigned to ' : 'Output overlaps ') +
      'record' + (others.length === 1 ? ' ' : 's ') + others.join(', ') + '.';
    if (!node.issues.includes(message)) node.issues.push(message);
  }
  const depends = nodes.map(n => [...n.reads]);
  for (const node of nodes) for (const s of node.inputs) if (!ng && s.layer === 7) {
    const event = lights[s.number - 1];
    if (event?.type === 20 && nodes[event.param - 1]) depends[node.index].push(event.param - 1);
  }
  for (const node of nodes) {
    if (!node.op && node.lights.length) node.issues.push('An LED event uses this inactive record.');
    if (!depends[node.index].length) continue;
    const seen = new Set<number>();
    const reaches = (id: number): boolean => {
      if (id === node.index) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return depends[id].some(reaches);
    };
    if (depends[node.index].some(reaches)) node.issues.push('Feedback loop. Check that this rule should depend on its own result.');
  }
  return nodes;
}

export function logicWarnings(b: Uint8Array) {
  return logicGraph(b).flatMap(node => node.issues.map(s => 'Boolean ' + (node.index + 1) + ' · ' + s));
}
