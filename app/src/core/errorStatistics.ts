import { serviceReport } from './input';

export type Level = number | null;

export function sensorBand(n: Level) {
  return n === null ? '' : n < 9 ? 'ok' : n < 50 ? 'warn' : 'high';
}

class Counters {
  private peak: Level[] = Array(8).fill(null);
  private readonly sum = new Float64Array(8);
  private readonly count = new Float64Array(8);
  private latest: Level[] = [];

  sample(values: Level[]) {
    this.latest = values;
    for (let i = 0; i < 8; i++) {
      const n = values[i];
      if (n === null) continue;
      this.sum[i] += n;
      this.count[i]++;
      this.peak[i] = Math.max(n, this.peak[i] ?? 0);
    }
  }

  snapshot() {
    return this.latest.map((value, i) => ({
      value, peak: this.peak[i], count: this.count[i],
      mean: this.count[i] ? this.sum[i] / this.count[i] : null,
    }));
  }
}

/** Collect only service reports. Keep eight channel summaries, never a growing list of packets. */
export class ErrorStatistics {
  private readonly sensors = new Counters();
  private readonly modules = new Counters();
  private encoders?: number[];
  private positions?: number[];
  private lastTime = 0;
  private count = 0;

  accept(id: number, bytes: Uint8Array, now: number) {
    if (id !== 8) return false;
    const service = serviceReport(bytes);
    if (!service) return false;
    if (service.type === 'sensors') {
      this.positions = service.values;
      return this.count > 0;
    }
    if (service.type === 'encoders') {
      this.encoders = service.values;
      return true;
    }
    this.count++;
    this.lastTime = now;
    this.sensors.sample(service.sensors);
    this.modules.sample(service.modules);
    return true;
  }

  snapshot(now: number) {
    return { count: this.count, stale: this.count > 0 && now - this.lastTime >= 2500,
      sensors: this.sensors.snapshot(), modules: this.modules.snapshot(),
      positions: this.positions, encoders: this.encoders };
  }
}
