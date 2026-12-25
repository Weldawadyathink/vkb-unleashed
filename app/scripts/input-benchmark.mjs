// Local throughput check for the tester hot path. Run in the same environment
// before and after a change. Synthetic packets never touch an attached device.
import { build } from 'vite';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const built = await build({ configFile: false, logLevel: 'error', build: {
  write: false, lib: { entry: 'src/core/tester.ts', formats: ['es'] },
} });
const chunk = (Array.isArray(built) ? built[0] : built).output.find(o => o.type === 'chunk');
const { Tester, reportFormats } = await import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
const formats = reportFormats([{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
  { reportSize: 16, reportCount: 8, usages: Array.from({ length: 8 }, (_, i) => 0x10030 + i), logicalMinimum: 0, logicalMaximum: 4095 },
  { reportSize: 1, reportCount: 128, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90080 },
  { reportSize: 16, reportCount: 4, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7, hasNull: true },
  { reportSize: 8, reportCount: 23, isConstant: true },
] }] }]);
const bytes = new Uint8Array(63);
function exercise(count, capturing) {
  const t = new Tester('USB', formats);
  assert.equal(t.axes.length, 8);
  assert.equal(t.buttons.length, 128);
  assert.equal(t.hats.length, 4);
  t.capturing = capturing;
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    bytes[0] = i; bytes[1] = (i >> 8) & 15; bytes[16] = i % 100 < 50 ? 1 : 0;
    t.usb(1, bytes, i);
  }
  const elapsed = performance.now() - start;
  assert.equal(t.frames, count);
  assert.equal(t.buttons[0].hits, count / 100);
  assert.equal(t.recording.length, capturing ? count : 0);
  assert.equal(t.timing.get(1).summary().mean, 1);
  return elapsed * 1000 / count;
}

for (const capturing of [false, true]) {
  exercise(5000, capturing);
  const results = Array.from({ length: 7 }, () => exercise(capturing ? 10000 : 50000, capturing)).sort((a, b) => a - b);
  console.log(capturing ? 'CSV capture' : 'Monitoring', results[3].toFixed(2), 'µs per report · median of 7 runs');
}
