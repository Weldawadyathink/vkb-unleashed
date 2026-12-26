import { CLASSIC_SIZE, NG_PAIR } from './block';
import { ledCount } from './lighting';
import { copyLogicExtension, LOGIC_COUNT, logicBase, logicSignals, logicType, OPERATIONS } from './logic';
import { ledEvent } from './schema';
import { boundedIndex } from './settings';

export type LogicAction = 'copy' | 'move' | 'swap';

/** Build the complete draft before committing anything. A range-based modal
 * switch can only be linked if every position remains in the original order. */
export function planLogicEdit(b: Uint8Array, from: number, to: number, action: LogicAction) {
  if (b.length === CLASSIC_SIZE) throw new Error('Classic profiles do not contain a Boolean table.');
  if (b.length === NG_PAIR) throw new Error('Moving a V20 record can break shared lighting references.');
  boundedIndex(from, LOGIC_COUNT); boundedIndex(to, LOGIC_COUNT);
  if (from === to) throw new Error('Choose a different destination.');
  if (!logicType(b, from)) throw new Error('Choose an active source record.');
  if (!OPERATIONS[logicType(b, from)]) throw new Error('The source function is not recognized.');
  const next = b.slice();
  const write = (i: number, target: number) => {
    const at = logicBase(i);
    next.set(b.subarray(at, at + 8), logicBase(target));
    copyLogicExtension(next, target, b, i);
  };
  if (action === 'copy') {
    if (logicType(b, to)) throw new Error('Copy needs an inactive destination. Swap to keep both records.');
    write(from, to);
    return { next, records: 1, inputs: 0, events: 0 };
  }
  const order = Array.from({ length: LOGIC_COUNT }, (_, n) => n);
  if (action === 'move') order.splice(to, 0, ...order.splice(from, 1));
  else if (action === 'swap') [order[from], order[to]] = [to, from];
  else throw new Error('Unknown Boolean action.');
  const mapping = new Uint8Array(LOGIC_COUNT);
  let inputs = 0, events = 0, records = 0;
  order.forEach((i, target) => {
    mapping[i] = target;
    if (target !== i) {
      if (!OPERATIONS[logicType(b, i)]) throw new Error('Record ' + (i + 1) + ' has an unknown function. Keep its position.');
      write(i, target); records++;
    }
  });
  for (let i = 0; i < LOGIC_COUNT; i++) for (const signal of logicSignals(b, i)) {
    if (signal.layer !== 6) continue;
    const old = signal.number - 1;
    if (old + signal.width > LOGIC_COUNT) throw new Error('Check the Boolean input range of record ' + (i + 1) + ' first.');
    const start = mapping[old];
    for (let k = 1; k < signal.width; k++) if (mapping[old + k] !== start + k)
      throw new Error('This would separate the consecutive positions used by modal switch record ' + (i + 1) + '.');
    if (start !== old) {
      next[logicBase(mapping[i]) + signal.slot] = start;
      inputs++;
    }
  }
  for (let i = 0; i < ledCount(b); i++) {
    const event = ledEvent(b, i);
    // Lighting uses one-based record IDs, unlike a Boolean source.
    if (event.type === 20 && event.param > 0 && event.param <= LOGIC_COUNT && mapping[event.param - 1] !== event.param - 1) {
      next[event.at + 4] = mapping[event.param - 1] + 1;
      events++;
    }
  }
  return { next, records, inputs, events };
}
