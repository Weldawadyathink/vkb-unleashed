/** Observed time between deliveries of one source. A long interval by itself
 * cannot establish a dropped USB packet, especially on change-only interfaces. */
export const TIMING_WINDOW = 2048;
export const INTERVAL_BOUNDS = [0.5, 1.5, 3, 6, 12, 25, 50, 100] as const;

export class InputTiming {
  private previous?: number;
  private intervals = new Float64Array(TIMING_WINDOW);
  private squared = 0;
  private mean = 0;
  private min = Infinity;
  private max = 0;
  private long = 0;
  count = 0;

  interrupt() { this.previous = undefined; }

  push(time: number) {
    const previous = this.previous;
    if (!Number.isFinite(time)) { this.interrupt(); return; }
    this.previous = time;
    if (previous === undefined || time < previous) return;
    const ms = time - previous;
    this.intervals[this.count % TIMING_WINDOW] = ms;
    this.min = Math.min(ms, this.min);
    this.max = Math.max(ms, this.max);
    if (ms >= 50) this.long++;
    const delta = ms - this.mean;
    this.mean += delta / ++this.count;
    this.squared += delta * (ms - this.mean);
  }

  /** Summary and sorting only run when the timing panel is visible. */
  summary() {
    if (!this.count) return;
    const sorted = this.intervals.slice(0, Math.min(this.count, TIMING_WINDOW)).sort();
    const percentile = (n: number) => sorted[Math.ceil(sorted.length * n / 100) - 1];
    const middle = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    const bands = new Array<number>(INTERVAL_BOUNDS.length + 1).fill(0);
    let band = 0;
    for (const ms of sorted) {
      while (band < INTERVAL_BOUNDS.length && ms >= INTERVAL_BOUNDS[band]) band++;
      bands[band]++;
    }
    return { count: this.count, mean: this.mean, deviation: Math.sqrt(Math.max(0, this.squared / this.count)),
      min: this.min, max: this.max, long: this.long, recent: sorted.length, median, p95: percentile(95), p99: percentile(99), bands };
  }

  /** No device ID, button presses, axis readings or absolute timestamps. */
  csv(id: number) {
    const rows = ['interval,report_id,duration_ms'];
    for (let i = Math.max(0, this.count - TIMING_WINDOW); i < this.count; i++)
      rows.push([i + 1, id < 0 ? 'Gamepad' : id, this.intervals[i % TIMING_WINDOW].toFixed(3)].join(','));
    return rows.join('\r\n');
  }
}
