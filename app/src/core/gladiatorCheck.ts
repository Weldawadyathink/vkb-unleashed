import { firmwareText, formatName } from './block';
import { gladiatorChart, lineOf } from './chart';
import { gripLabel, premium, type GladiatorParts } from './gladiator';
import { axisInfo, type AxisHistory, type LiveState } from './input';
import type { Control } from './wiring';

export const contactStates = ['No change', 'On only', 'Off only', 'Both ways'] as const;
export type TravelOutput = Pick<ReturnType<typeof axisInfo>, 'name' | 'max'> & { i: number };
export type TravelStatus = 'Waiting' | 'Low only' | 'High only' | 'Both ends' | 'Check range';

/** A guide to exercising the configured output. Thresholds use the original
 * integer readings, including excursions between screen refreshes. */
export function reach({ i, max }: TravelOutput, history: AxisHistory): TravelStatus {
  if (!history.count) return 'Waiting';
  if (history.max[i] > max) return 'Check range';
  const low = history.min[i] * 10 <= max, high = history.max[i] * 10 >= 9 * max;
  return low && high ? 'Both ends' : low ? 'Low only' : high ? 'High only' : 'Waiting';
}

export function travelReading(output: TravelOutput, history: AxisHistory) {
  const { i, max, name } = output;
  return {
    axis: i + 1, name, scale: max,
    low: history.min[i], high: history.max[i], latest: history.latest[i], status: reach(output, history),
  };
}

export function travelOutputs(block: Uint8Array) {
  return Array.from({ length: 8 }, (_, i) => ({ i, ...axisInfo(block, i) })).filter(a => a.enabled);
}

// Use only known labels from the built-in diagram. The saved check omits USB
// identifiers, free text, raw packets, keyboard mappings and profile data.
export function handReading(block: Uint8Array, parts: GladiatorParts | undefined,
  controls: Map<number, Control>, live: LiveState) {
  const { primary, contactEdges } = live.monitor;
  if (!primary.count || live.activeSlot) throw new Error('Wait for primary input from both sticks.');
  const { groups, second } = gladiatorChart(block, parts);
  const contacts = live.tail ? groups.flatMap(g => g.rows.flatMap(row => {
    const line = lineOf(controls, row.key);
    return line === null ? [] : [{ line, control: row.key, state: contactStates[contactEdges[line - 1]] }];
  })) : null;
  return {
    firmware: firmwareText(block), format: formatName(block.length),
    diagram: { base: second ? 'NXT' : 'NXT EVO', grip: gripLabel(parts ?? premium) },
    axes: travelOutputs(block).map(output => travelReading(output, primary)),
    contacts,
  };
}
export type HandReading = ReturnType<typeof handReading>;
