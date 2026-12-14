/** Minimal RED metrics registry rendered in the Prometheus text format. */
const BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

interface Counter {
  name: string;
  labels: string;
  value: number;
}
interface Histogram {
  name: string;
  labels: string;
  buckets: number[];
  sum: number;
  count: number;
}
interface Gauge {
  name: string;
  labels: string;
  value: number;
}

const counters = new Map<string, Counter>();
const histograms = new Map<string, Histogram>();
const gauges = new Map<string, Gauge>();

const escapeLabel = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** Collapses opaque identifiers so metric labels stay bounded. */
export function routeLabel(path: string): string {
  return path
    .replace(
      /\/(?:usr|enr|evd|asm|crt|coh|crs|cv|req|idem|evt)_[0-9A-Za-z]+/g,
      '/:id',
    )
    .replace(/\/p[0-9]{2}_[0-9]+/g, '/:mission');
}
const labelsOf = (labels: Record<string, string>) =>
  Object.keys(labels)
    .sort()
    .map((key) => `${key}="${escapeLabel(labels[key] ?? '')}"`)
    .join(',');
const keyOf = (name: string, labels: string) => `${name}|${labels}`;
const series = (labels: string) => (labels ? `{${labels}}` : '');

/** Hard cap: client-influenced labels cannot grow the registry without bound. */
export const MAX_SERIES = 1000;
const OVERFLOW = 'overflow="true"';
function bounded(
  name: string,
  labels: Record<string, string>,
  exists: boolean,
  size: number,
): { labels: string; key: string } {
  const rendered = labelsOf(labels);
  const key = keyOf(name, rendered);
  if (exists || size < MAX_SERIES) return { labels: rendered, key };
  return { labels: OVERFLOW, key: keyOf(name, OVERFLOW) };
}

export const metrics = {
  inc(name: string, labels: Record<string, string> = {}, delta = 1) {
    const raw = keyOf(name, labelsOf(labels));
    const { labels: rendered, key } = bounded(
      name,
      labels,
      counters.has(raw),
      counters.size,
    );
    const counter = counters.get(key) ?? { name, labels: rendered, value: 0 };
    counter.value += delta;
    counters.set(key, counter);
  },

  set(name: string, value: number, labels: Record<string, string> = {}) {
    const raw = keyOf(name, labelsOf(labels));
    const { labels: rendered, key } = bounded(
      name,
      labels,
      gauges.has(raw),
      gauges.size,
    );
    gauges.set(key, { name, labels: rendered, value });
  },

  observe(name: string, value: number, labels: Record<string, string> = {}) {
    const raw = keyOf(name, labelsOf(labels));
    const { labels: rendered, key } = bounded(
      name,
      labels,
      histograms.has(raw),
      histograms.size,
    );
    const histogram = histograms.get(key) ?? {
      name,
      labels: rendered,
      buckets: BUCKETS.map(() => 0),
      sum: 0,
      count: 0,
    };
    const index = BUCKETS.findIndex((bucket) => value <= bucket);
    if (index >= 0)
      histogram.buckets[index] = (histogram.buckets[index] ?? 0) + 1;
    histogram.sum += value;
    histogram.count += 1;
    histograms.set(key, histogram);
  },

  render(): string {
    const lines: string[] = [];
    const type = (name: string, kind: string) =>
      lines.push(`# TYPE ${name} ${kind}`);
    for (const kind of [counters, gauges]) {
      const names = [
        ...new Set([...kind.values()].map((entry) => entry.name)),
      ].sort();
      for (const name of names) {
        type(name, kind === counters ? 'counter' : 'gauge');
        for (const entry of [...kind.values()]
          .filter((item) => item.name === name)
          .sort((a, b) => a.labels.localeCompare(b.labels))) {
          lines.push(`${name}${series(entry.labels)} ${entry.value}`);
        }
      }
    }
    const histogramNames = [
      ...new Set([...histograms.values()].map((entry) => entry.name)),
    ].sort();
    for (const name of histogramNames) {
      type(name, 'histogram');
      for (const entry of [...histograms.values()]
        .filter((item) => item.name === name)
        .sort((a, b) => a.labels.localeCompare(b.labels))) {
        let cumulative = 0;
        BUCKETS.forEach((bucket, index) => {
          cumulative += entry.buckets[index] ?? 0;
          const labels = entry.labels
            ? `le="${bucket}",${entry.labels}`
            : `le="${bucket}"`;
          lines.push(`${name}_bucket${series(labels)} ${cumulative}`);
        });
        const inf = entry.labels ? `le="+Inf",${entry.labels}` : 'le="+Inf"';
        lines.push(`${name}_bucket${series(inf)} ${entry.count}`);
        lines.push(`${name}_sum${series(entry.labels)} ${entry.sum}`);
        lines.push(`${name}_count${series(entry.labels)} ${entry.count}`);
      }
    }
    return `${lines.join('\n')}\n`;
  },

  reset() {
    counters.clear();
    histograms.clear();
    gauges.clear();
  },
};
