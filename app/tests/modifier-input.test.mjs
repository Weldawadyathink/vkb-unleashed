import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { decoder, modifierInput, validPort } from '../electron/modifier-input.cjs';

const frame = (a = 0, b = 0) => Buffer.from([0xa5, 0x0d, 0, 3, a, b]);
const host = '127.0.0.1';

test('the local decoder accepts fragmented and coalesced messages, ignoring only the auxiliary byte', () => {
  const joined = Buffer.concat([frame(1, 32), frame(2, 64), frame(3, 127), frame()]);
  joined[2] = 250;
  for (let split = 0; split <= joined.length; split++) {
    const words = [], push = decoder(w => words.push(w));
    assert.equal(push(joined.subarray(0, split)), true);
    assert.equal(words.length, Math.floor(split / 6));
    assert.equal(push(joined.subarray(split)), true);
    assert.deepEqual(words, [0x2001, 0x4002, 0x7f03, 0]);
  }
});

test('invalid tags, operations, lengths, bits and excessive rates are refused', () => {
  for (const [i, bad] of [[0, 0], [1, 10], [3, 0], [3, 2], [3, 4], [3, 255], [4, 4], [5, 128]]) {
    const buf = frame();
    buf[i] = bad;
    assert.equal(decoder(assert.fail)(buf), false);
  }
  assert.equal(decoder(assert.fail)(Buffer.alloc(1201)), false);
  let clock = 0, count = 0;
  const push = decoder(() => count++, () => clock);
  for (let n = 0; n < 200; n++) assert.equal(push(frame(1, 1)), true);
  clock = 1000;
  for (let n = 0; n < 200; n++) assert.equal(push(frame(1, 1)), true);
  assert.equal(push(frame()), false);
  assert.equal(count, 400);
});

async function idlePort() {
  const probe = net.createServer().listen({ host, port: 0 });
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

async function connect(port) {
  const client = net.createConnection({ host, port });
  client.on('error', () => {});
  await once(client, 'connect');
  return client;
}

async function waitFor(condition) {
  for (let i = 0; i < 120 && !condition(); i++) await delay(10);
  assert.ok(condition());
}

test('local input accepts only unprivileged ports and cancels cleanly during startup', async () => {
  assert.ok(validPort(1024) && validPort(65535));
  for (const n of ['24242', 0, 80, 1023, 65536, NaN, 5200.4, [], null, {}]) {
    assert.ok(!validPort(n));
    await assert.rejects(modifierInput(assert.fail).start(n), /TCP port/);
  }
  const server = modifierInput(assert.fail);
  const port = await idlePort(), result = server.start(port);
  server.close(); server.close();
  await assert.rejects(result, /cancelled/);
  await assert.rejects(server.start(port), /cannot start/);
  await delay(20);
  await assert.rejects(connect(port));
});

test('one local client controls the word until loss, invalid input or stop', async t => {
  const events = [], port = await idlePort();
  const server = modifierInput(e => events.push(e));
  t.after(() => server.close());
  await server.start(port);
  assert.deepEqual(events, [{ state: 'waiting', word: 0 }]);
  await assert.rejects(modifierInput(assert.fail).start(port), /busy|open local/);
  const client = await connect(port);
  client.write(frame(3, 32).subarray(0, 4));
  client.write(Buffer.concat([frame(3, 32).subarray(4), frame(3, 32)]));
  await waitFor(() => events.at(-1)?.word === 0x2003);
  assert.equal(events.length, 3);
  const other = await connect(port).catch(() => undefined);
  if (other) {
    other.write(frame());
    await waitFor(() => other.destroyed);
    assert.equal(events.length, 3);
  }
  client.destroy();
  await waitFor(() => events.at(-1)?.state === 'waiting');
  assert.equal(events.at(-1).word, 0);
  const broken = await connect(port);
  broken.write(Buffer.concat([frame(1), Buffer.from([0xa5, 0x0a])]));
  await waitFor(() => events.at(-1)?.state === 'invalid');
  assert.equal(events.at(-1).word, 0);
  const last = await connect(port);
  last.write(frame(2, 1));
  await waitFor(() => events.at(-1)?.word === 0x102);
  server.close();
  const count = events.length;
  await waitFor(() => last.destroyed);
  assert.equal(events.length, count);
  await assert.rejects(connect(port));
});

test('an idle client loses held modifiers even if a partial frame is pending', async t => {
  const events = [], port = await idlePort();
  const server = modifierInput(e => events.push(e), 150);
  t.after(() => server.close());
  await server.start(port);
  const client = await connect(port);
  client.write(Buffer.concat([frame(3), frame().subarray(0, 4)]));
  await waitFor(() => events.at(-1)?.state === 'timeout');
  assert.ok(events.some(e => e.word === 3));
  assert.equal(events.at(-1).word, 0);
  await waitFor(() => client.destroyed);
});
