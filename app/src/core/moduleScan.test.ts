import { expect, it } from 'vitest';
import { maintenance } from '../maintenance';
import { connectDemo } from '../session';
import { withFixedCrc } from './block';
import { shortFrame } from './commands';
import { demoBlock, MockStick } from './mock';
import { nxtModuleScan, parseModuleScan, storedMatches } from './moduleScan';

it('reads the first three bytes of each scan entry including the partial eighth record', () => {
  const frame = new Uint8Array(128);
  frame.set([0x5a, 0x19, 0xab, 0xcd]);
  frame.set([0x0b, 17, 0x48], 4);
  frame.set([0x15, 17, 0x4e], 36);
  frame.set([0x20, 0x91, 2], 68);
  frame.set([0x17, 17, 0x50], 116);
  const found = parseModuleScan(frame);
  expect(found).toMatchObject([
    { slot: 1, name: 'SCG', address: '17.11' },
    { slot: 3, name: 'THQ', address: '17.20', sub: 2 },
    { slot: 5, name: 'Type 34', address: '17.32' },
    { slot: 8, name: 'FSM.GA', address: '17.20', sub: 4 },
  ]);
  const block = demoBlock();
  block.set([0x0b, 17, 0x68], 0x330 + 16 * 6);
  block.set([0x14, 17, 14], 0x330 + 16 * 4);
  expect(storedMatches(block, found[0])).toEqual([1, 7]);
  expect(storedMatches(block, found[1])).toEqual([]);
  expect(() => parseModuleScan(frame.slice(1))).toThrow();
  frame[1] = 0xa5;
  expect(() => parseModuleScan(frame)).toThrow();
});

it('scans the NXT platform with the fifth reply, restarts once and compares the profile', async () => {
  const s = await connectDemo(false, undefined, 'gnx'), t = s.transport as MockStick;
  const receive = t.receive.bind(t);
  let count = 0;
  t.receive = async () => {
    if (t.commands.at(-1)?.arg === 0x30 && ++count < 5) return new Uint8Array(128);
    return receive();
  };
  const { found, stored } = await maintenance(s, 'scan', () => {});
  expect(found?.map(m => m.name)).toEqual(['THQ', 'SEM', 'FSM.GA']);
  expect(count).toBe(5);
  expect(stored).toEqual(s.original);
  expect(t.commands).toEqual([{ name: 'profile', arg: 0 }, { name: 'units', arg: 48 }, { name: 'restart', arg: 0 }]);
  expect(t.writes).toBe(0);
  expect(s.checked?.ok).toBe(true);
});

it('rejects an unmatched reply without restarting, and refuses unsupported controllers up front', async () => {
  const s = await connectDemo(), t = s.transport as MockStick;
  const receive = t.receive.bind(t);
  t.receive = async () => t.commands.at(-1)?.name === 'units' ? new Uint8Array(128) : receive();
  await expect(maintenance(s, 'scan', () => {})).rejects.toThrow(/acknowledgement/);
  expect(t.commands).toEqual([{ name: 'profile', arg: 0 }, { name: 'units', arg: 48 }]);
  expect(s.checked?.ok).toBe(false);
  expect(() => shortFrame(t.token, 'units', 0x31)).toThrow();
  expect(nxtModuleScan('unknown', 'NJoy32 platform NXT')).toBe(true);
  s.name = 'Gunfighter';
  await expect(maintenance(s, 'scan', () => {})).rejects.toThrow(/NXT/);
  expect(t.commands).toHaveLength(2);
});

it('refuses a scan that changes the stored profile', async () => {
  const s = await connectDemo(), t = s.transport as MockStick;
  const send = t.send.bind(t);
  t.send = async data => {
    await send(data);
    if (data[1] === 0x5a && data[2] === 0x19 && data[3] === 0x30) {
      t.flash[0x330] ^= 1;
      t.flash = withFixedCrc(t.flash);
    }
  };
  await expect(maintenance(s, 'scan', () => {})).rejects.toThrow(/changed/);
  expect(s.checked?.ok).toBe(false);
});
