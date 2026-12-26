'use strict';

const net = require('node:net');
const LOOPBACK = '127.0.0.1';
const IDLE_MS = 15000;
const MAX_FRAMES = 200;

/** VKB-Link 0.8.2 TCP input. Accept only the short 0D modifier form.
 * A partial frame never changes the last valid state or extends its lifetime. */
function decoder(accept, clock = () => performance.now()) {
  const data = Buffer.alloc(6);
  let position = 0, start = clock(), count = 0;
  return chunk => {
    const now = clock();
    if (now - start >= 1000) { count = 0; start = now; }
    if (chunk.length > MAX_FRAMES * 6) return false;
    for (const byte of chunk) {
      if ((position === 0 && byte !== 0xa5) || (position === 1 && byte !== 0x0d) ||
          (position === 3 && byte !== 3) || (position === 4 && byte > 3) ||
          (position === 5 && byte > 127)) return false;
      data[position++] = byte;
      if (position === 6) {
        if (++count > MAX_FRAMES) return false;
        accept(data[4] | data[5] << 8);
        position = 0;
      }
    }
    return true;
  };
}

function validPort(port) { return Number.isInteger(port) && port >= 1024 && port <= 65535; }

function modifierInput(emit, idle = IDLE_MS) {
  let closed = false, peer, deadline, lastState, lastWord, cancelStart;
  const report = (state, word = 0) => {
    if (closed || (state === lastState && word === lastWord)) return;
    lastState = state;
    lastWord = word;
    emit({ state, word });
  };
  const drop = (socket, state) => {
    if (socket !== peer) return;
    clearTimeout(deadline);
    peer = undefined;
    socket.destroy();
    report(state);
  };
  const server = net.createServer(socket => {
    if (closed || peer || socket.remoteAddress !== LOOPBACK) { socket.destroy(); return; }
    peer = socket;
    deadline = setTimeout(() => drop(socket, 'timeout'), idle);
    const consume = decoder(word => { deadline.refresh(); report('connected', word); });
    socket.on('data', chunk => { if (peer === socket && !consume(chunk)) drop(socket, 'invalid'); });
    socket.on('error', () => drop(socket, 'waiting'));
    socket.on('close', () => drop(socket, 'waiting'));
    report('connected');
  });
  server.maxConnections = 1;

  function close() {
    if (closed) return;
    closed = true;
    cancelStart?.();
    clearTimeout(deadline);
    peer?.destroy();
    peer = undefined;
    server.close();
  }

  async function start(port) {
    if (!validPort(port)) throw new Error('Choose a TCP port from 1024 to 65535.');
    if (closed || cancelStart || server.listening) throw new Error('This modifier input cannot start.');
    await new Promise((resolve, reject) => {
      let started = false;
      cancelStart = () => reject(new Error('Local modifier input was cancelled.'));
      server.on('error', e => {
        if (!started) reject(new Error(e.code === 'EADDRINUSE' ?
          'That local TCP port is busy. Choose another port.' : 'Could not open local modifier input.'));
        else report('error');
        close();
      });
      server.listen({ host: LOOPBACK, port, exclusive: true, backlog: 1 }, () => {
        if (closed) {
          server.close();
          return;
        }
        started = true;
        cancelStart = undefined;
        report('waiting');
        resolve();
      });
    });
  }
  return { start, close };
}

module.exports = { decoder, validPort, modifierInput };
