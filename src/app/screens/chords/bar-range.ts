/** The two ends of a range of bars, moved one at a time. Pure: no React, no DOM. */
export interface BarSpan {
  from: number;
  to: number;
}

/** The bar in `bars` (ascending) nearest to `n`, or the first bar when there are none. */
export function nearestBar(bars: readonly number[], n: number): number {
  let best = bars[0] ?? n;
  for (const b of bars) if (Math.abs(b - n) < Math.abs(best - n)) best = b;
  return best;
}

/**
 * One end of the range moved to `bar` (a bar of the chart, or the nearest one). The other end gives way: it is pushed along
 * when the ends would cross, and drawn in when the range would be longer than `maxBars`, so a range is always at most
 * `maxBars` bars from first to last and never backwards.
 */
export function moveEnd(bars: readonly number[], span: BarSpan, end: 'from' | 'to', bar: number, maxBars?: number): BarSpan {
  if (bars.length === 0) return span;
  const b = nearestBar(bars, bar);
  let { from, to } = span;
  if (end === 'from') {
    from = b;
    if (to < from) to = from;
    if (maxBars !== undefined && to - from + 1 > maxBars) to = [...bars].reverse().find((x) => x <= from + maxBars - 1 && x >= from) ?? from;
  } else {
    to = b;
    if (from > to) from = to;
    if (maxBars !== undefined && to - from + 1 > maxBars) from = bars.find((x) => x >= to - maxBars + 1 && x <= to) ?? to;
  }
  return { from, to };
}
