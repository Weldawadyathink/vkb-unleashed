'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const indices = new Set([7, 8, 10, 12, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26, 27]);

function helperArguments(product, mode, granted) {
  if (!Number.isInteger(product) || product < 0x100 || product > 0x41ff ||
      (product >= 0x911 && product <= 0x916) || !granted.has(product) ||
      (mode !== 'info' && mode !== 'labels')) return;
  return [product.toString(16).padStart(4, '0'), mode];
}

// Labels are untrusted USB data. Require complete records and strip direction controls
// that could visually change the meaning of adjacent line numbers.
function strings(output, mode) {
  const [header, ...lines] = output.trim().split(/\r?\n/);
  if (!/^version [a-f0-9]{4}$/.test(header)) throw new Error('Invalid USB descriptor response.');
  const values = {};
  for (const line of lines) {
    const match = /^(\d{1,3}) ((?:[a-f0-9]{4}){1,127})$/.exec(line);
    if (!match) throw new Error('Invalid USB string record.');
    const index = Number(match[1]);
    if (Object.hasOwn(values, index) || !(mode === 'labels' ? index >= 100 && index < 200 : indices.has(index)))
      throw new Error('Unexpected USB string index.');
    values[index] = Buffer.from(match[2], 'hex').toString('utf16le')
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  }
  return { version: parseInt(header.slice(8), 16), values };
}

function readStrings(directory, granted, trusted) {
  let busy = false;
  return async (event, product, mode) => {
    const args = helperArguments(product, mode, granted);
    if (!trusted(event.senderFrame) || !args) throw new Error('Select this VKB product in the USB picker first.');
    if (busy) throw new Error('A controller information request is already running.');
    busy = true;
    try {
      const helper = path.join(directory, process.platform === 'win32' ? 'usb-info.exe' : 'usb-info');
      const { stdout } = await run(helper, args, { timeout: mode === 'labels' ? 12000 : 5500,
        killSignal: 'SIGKILL', windowsHide: true, encoding: 'ascii', maxBuffer: 65536 });
      if (trusted(event.senderFrame) && granted.has(product)) return strings(stdout, mode);
      throw new Error('Controller permission was revoked.');
    } catch (error) {
      if (error.code === 3) throw new Error('The selected controller is no longer available.');
      if (error.code === 4) throw new Error('Multiple matching interfaces. Connect only one controller of this model.');
      if (error.code === 5 && process.platform === 'linux')
        throw new Error('USB descriptor access is unavailable. Check the usb_device permission in Help.');
      if (error.code === 6) throw new Error('The controller did not provide these strings.');
      throw new Error('Unable to read USB strings from this controller.');
    } finally { busy = false; }
  };
}

module.exports = { helperArguments, strings, readStrings };
