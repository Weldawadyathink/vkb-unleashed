import { useMemo } from 'react';
import { NG_RECORD } from '../core/block';
import { controllerMap, profileMap } from '../core/v20Map';
import { ngRestoreMask } from '../core/v20Areas';
import { ByteGrid, byteLayout } from './ByteGrid';
import { hexId } from './shared';

const controller = byteLayout(controllerMap);
const profile = byteLayout(profileMap);
const byte = (n: number) => '0x' + hexId(n, 2);

export default function V20ByteMap({ data, baseline, comparison, start, jump }: {
  data: Uint8Array; baseline: Uint8Array; comparison: boolean; start: number; jump?: number;
}) {
  const block = useMemo(() => data.subarray(start, start + NG_RECORD), [data, start]);
  const original = useMemo(() => baseline.subarray(start, start + NG_RECORD), [baseline, start]);
  const changes = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < NG_RECORD; i++) if (block[i] !== original[i]) indices.push(i);
    return indices;
  }, [original, block]);
  return <>
    <p className="dim">Addresses start at zero in each record. The raw offset counts from the start of the .bin pair.
      The restore mask marks bits that section restore can copy. Protected changes stay in your current draft.</p>
    <ByteGrid block={block} original={original} comparison={comparison} layout={start ? profile : controller}
      changes={changes} label={start ? 'V20 profile bytes' : 'V20 controller bytes'} initial={jump}
      detail={at => {
        const mask = ngRestoreMask(start + at);
        return <div>Raw 0x{hexId(start + at, 4)} · Restore mask {byte(mask)} · Protected changes {byte((block[at] ^ original[at]) & ~mask)}</div>;
      }}/>
    {!start && <p className="dim">Controller settings are shared across profiles. Offsets 0–3 hold the file checksum in .cfg files.</p>}
  </>;
}
