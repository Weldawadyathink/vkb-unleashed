import { BLOCK_SIZE } from './block';

// VKBDevCfg-C 0.94.52 DevListBoxClick selects Get_DetentXT (8-byte
// records) for 013D..013F. 013D also passes the earlier STECS test.
// 0.93.89 uses 6-byte records and a different extended pool. The PID and
// size alone don't distinguish these layouts. Never reinterpret a live table.
export const ambiguousDetents = (pid?: number) => pid === 0x13d || pid === 0x13e || pid === 0x13f;

export function detentWriteRefusal(pid: number | undefined, current: Uint8Array, wanted: Uint8Array) {
  if (current.length !== BLOCK_SIZE || !ambiguousDetents(pid)) return null;
  // Five 16-byte set names precede the axis extension. Compare the whole
  // union of both record layouts, including their header and legacy pool.
  if (current.subarray(0x740, 0x790).some((v, i) => v !== wanted[0x740 + i]) ||
      current.subarray(0xb00, 0xdb2).some((v, i) => v !== wanted[0xb00 + i]))
    return 'Unconfirmed detent format. Keep the original detents and set names for this controller.';
  return null;
}
