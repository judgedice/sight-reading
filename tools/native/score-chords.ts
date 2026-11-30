// Scores a saved Guitar chords chart (the document the page stores under `chords:<id>`) against the ground truth of a generated
// page (tools/native/make-chord-fixtures.ts), the way the reader's own accuracy test does: a truth symbol is "found" when a
// chart box sits on it, "exact" when that box holds the same chord (compared as parsed plain text, so "B♭Δ" and "Bbmaj7" agree).
// Used by the native end-to-end `chords` scenario (tools/native/e2e-linux.mjs).
//
//   pnpm exec tsx tools/native/score-chords.ts <chart.json> <truth.json>      prints one JSON line
import { readFileSync } from 'node:fs';
import { parseSymbol } from '../../src/app/screens/chords/model.ts';
import type { ChartChord, ChartDoc } from '../../src/store/charts.ts';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const [chartFile, truthFile] = process.argv.slice(2);
if (!chartFile || !truthFile) {
  console.error('usage: score-chords.ts <chart.json> <truth.json>');
  process.exit(2);
}
const doc = JSON.parse(readFileSync(chartFile, 'utf8')) as ChartDoc;
const { truth } = JSON.parse(readFileSync(truthFile, 'utf8')) as { truth: { systemIndex: number; text: string; box: Box }[] };
const centre = (b: Box): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const plain = (s: string): string => {
  const p = parseSymbol(s);
  return p.ok ? p.plain : s;
};
const used = new Set<ChartChord>();
let found = 0;
let exact = 0;
for (const t of truth) {
  const tc = centre(t.box);
  const hit = doc.chords
    .filter((c) => c.box && !used.has(c) && c.systemIndex === t.systemIndex && Math.abs(centre(c.box).x - tc.x) < Math.max(10, t.box.w * 0.5) && Math.abs(centre(c.box).y - tc.y) < Math.max(12, t.box.h))
    .sort((a, b) => Math.abs(centre(a.box!).x - tc.x) - Math.abs(centre(b.box!).x - tc.x))[0];
  if (!hit) continue;
  used.add(hit);
  found++;
  if (hit.symbol !== '' && plain(hit.symbol) === plain(t.text)) exact++;
}
process.stdout.write(`${JSON.stringify({ total: truth.length, found, exact, boxes: doc.chords.length, extra: doc.chords.length - used.size, reading: doc.reading, exactShare: truth.length ? exact / truth.length : 0 })}\n`);
