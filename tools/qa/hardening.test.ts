// Hardening round, 2026-12-13: ledger rows that were weak or unprotected and need only the repository's own files to prove.
//   OR-028  baritone and mezzo-soprano are launch voices
//   OR-032  the size limits (5 MB total, 150 KB first load) are pinned here, so raising one is a visible change to a test
//   OR-047  no leftover calibration jargon in any copy string
//   OR-109 and OR-124  no sheet music file is tracked: no PDF, scan or notation file outside the screenshot, design and icon folders
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INITIAL_LIMIT, TOTAL_LIMIT } from '../size-check.ts';

const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('instruments: launch voices (OR-028)', () => {
  it('baritone and mezzo-soprano voices have the launch status', () => {
    const cfg = JSON.parse(read('config/instruments.json')) as { instruments: { id: string; status: string }[] };
    const status = (id: string): string | undefined => cfg.instruments.find((i) => i.id === id)?.status;
    expect(status('voice-baritone')).toBe('launch');
    expect(status('voice-mezzo')).toBe('launch');
  });
});

describe('size limits (OR-032)', () => {
  it('total size is 5 MB and the first load 150 KB', () => {
    expect(TOTAL_LIMIT).toBe(5_000_000);
    expect(INITIAL_LIMIT).toBe(150_000);
  });
});

describe('copy has no calibration jargon (OR-047)', () => {
  it('no string says "round trip" or "latency", and none names a screen "Timing check"', () => {
    const copy = { ...(JSON.parse(read('src/ui/copy/en.json')) as Record<string, string>), ...(JSON.parse(read('src/ui/copy/chords.json')) as Record<string, string>) };
    const hits = Object.entries(copy).filter(([, v]) => typeof v === 'string' && (/round[- ]trip|latency/i.test(v) || /\bTiming check\b/.test(v))).map(([k]) => k);
    expect(hits).toEqual([]);
  });
});

describe('no sheet music in the repository (OR-109, OR-124)', () => {
  // Only generated fixtures (tools/chordsheet/make-fixture.ts) are tracked. A scan or PDF of a real sheet would be one of these
  // file types, and none is allowed outside the screenshot, design, redesign and icon folders.
  const ALLOWED = /^(docs\/screenshots|docs\/redesign|design|public\/icons|src-tauri\/icons)\//;
  it('tracks no PDF, scan, or notation file outside the screenshot, design and icon folders', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: new URL('../../', import.meta.url).pathname, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
    const sheetLike = files.filter((f) => /\.(pdf|tiff?|jpe?g|bmp|heic|webp|gif|mxl|musicxml|mscz|mid|midi)$/i.test(f) && !ALLOWED.test(f));
    expect(sheetLike).toEqual([]);
    // PNG is allowed only where a drawing belongs.
    expect(files.filter((f) => /\.png$/i.test(f) && !ALLOWED.test(f) && !/^(src-tauri|public|fixtures)\//.test(f) && !/\/(icons?|assets|story)\//.test(f))).toEqual([]);
  });
});
