// config/chord-videos.json (PLAN R87): the researcher's candidate clips by movable shape. Beyond the schema (checked in
// configs.test.ts): every shape is a real six-string shape, every id is a video id the site could have issued, the
// moments make sense, every chord a shape is listed under really has that shape, and no clip claims more than it can.
import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ChordVideosConfig } from '../src/core/types.ts';
import { parseFretText, relativeFretKey, shapePatternKey } from '../src/guitar/index.ts';
import { VIDEO_ID_PATTERN } from '../src/store/chord-videos.ts';

const read = (rel: string): string => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const config = JSON.parse(read('config/chord-videos.json')) as ChordVideosConfig;

/** Problems with a candidate file beyond its schema; empty when it can be used as it is. */
export function chordVideoProblems(c: ChordVideosConfig): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const p of c.patterns) {
    const where = `pattern ${p.patternId}`;
    if (ids.has(p.patternId)) out.push(`${where}: listed twice`);
    ids.add(p.patternId);
    if (p.relativeFrets.length !== 6) out.push(`${where}: relativeFrets must have six entries`);
    const played = p.relativeFrets.flatMap((f, i) => (f === null ? [] : [{ f, string: 6 - i }]));
    if (played.length < 3) out.push(`${where}: a shape has at least three strings`);
    if (played.length > 0 && Math.min(...played.map((x) => x.f)) !== 0) out.push(`${where}: relative frets start at 0`);
    if (played.some((x) => !Number.isInteger(x.f) || x.f < 0 || x.f > 5)) out.push(`${where}: relative frets are whole numbers from 0 to 5`);
    if (JSON.stringify(played.map((x) => x.string)) !== JSON.stringify(p.strings)) out.push(`${where}: strings ${JSON.stringify(p.strings)} do not match the played strings ${JSON.stringify(played.map((x) => x.string))}`);
    if (p.degrees.length !== played.length) out.push(`${where}: one degree per played string`);
    const videoIds = new Set<string>();
    for (const v of p.videos) {
      const at = `${where} video ${v.videoId}`;
      if (!VIDEO_ID_PATTERN.test(v.videoId)) out.push(`${at}: not a video id`);
      if (videoIds.has(v.videoId)) out.push(`${at}: listed twice`);
      videoIds.add(v.videoId);
      const url = new URL(v.url);
      if (url.protocol !== 'https:' || url.hostname !== 'www.youtube.com' || url.searchParams.get('v') !== v.videoId) out.push(`${at}: url must be the watch page of this id`);
      if (v.startSec !== null && (!Number.isInteger(v.startSec) || v.startSec < 0)) out.push(`${at}: startSec must be a whole number of seconds`);
      if (v.endSec !== null && (!Number.isInteger(v.endSec) || v.startSec === null || v.endSec <= v.startSec)) out.push(`${at}: endSec needs a startSec and must be after it`);
      if (v.title.trim() === '') out.push(`${at}: needs a title`);
      // A grade of A or B says the moment was found: it needs a start.
      if ((v.grade === 'A' || v.grade === 'B') && v.startSec === null) out.push(`${at}: grade ${v.grade} needs a startSec`);
      if (v.grade === 'A' && v.evidence.trim() === '') out.push(`${at}: grade A needs its evidence`);
    }
    for (const a of p.appliesTo) {
      const frets = parseFretText(a.frets);
      if (!frets) out.push(`${where}: ${a.chord} has frets "${a.frets}" that are not six frets`);
      else if (shapePatternKey({ frets }) !== relativeFretKey(p.relativeFrets)) out.push(`${where}: ${a.chord} at "${a.frets}" is not this shape`);
    }
  }
  const keys = new Map<string, string[]>();
  for (const p of c.patterns) keys.set(relativeFretKey(p.relativeFrets), [...(keys.get(relativeFretKey(p.relativeFrets)) ?? []), p.quality]);
  for (const [k, q] of keys) if (new Set(q).size !== q.length) out.push(`shape ${k}: two patterns with the same shape and the same quality`);
  return out;
}

describe('config/chord-videos.json', () => {
  it('validates against its schema', () => {
    const ajv = new Ajv({ strict: true, allowUnionTypes: true, allErrors: true });
    const validate = ajv.compile(JSON.parse(read('schemas/chord-videos.schema.json')) as object);
    expect(validate(config), JSON.stringify(validate.errors)).toBe(true);
  });

  it('has shapes that make sense and clips that claim no more than they know', () => {
    expect(chordVideoProblems(config)).toEqual([]);
  });

  it('lists the 29 shapes the owner\'s progressions use', () => {
    expect(config.patterns.flatMap((p) => p.appliesTo)).toHaveLength(29);
  });
});

describe('chordVideoProblems', () => {
  const base = (): ChordVideosConfig => JSON.parse(JSON.stringify(config)) as ChordVideosConfig;
  const first = (c: ChordVideosConfig) => c.patterns.find((p) => p.videos.length > 0)!;

  it('finds a bad id, a start after the end, an A with no start, and a chord that is not the shape', () => {
    const c = base();
    const p = first(c);
    p.videos[0]!.videoId = 'bad id';
    expect(chordVideoProblems(c).join('\n')).toMatch(/not a video id/);

    const d = base();
    const v = first(d).videos[0]!;
    v.startSec = 50;
    v.endSec = 40;
    expect(chordVideoProblems(d).join('\n')).toMatch(/endSec needs a startSec and must be after it/);

    const e = base();
    const w = first(e).videos[0]!;
    w.grade = 'A';
    w.startSec = null;
    expect(chordVideoProblems(e).join('\n')).toMatch(/grade A needs a startSec/);

    const f = base();
    f.patterns[0]!.appliesTo[0]!.frets = 'x 7 8 7 9 x';
    expect(chordVideoProblems(f).join('\n')).toMatch(/is not this shape/);
  });

  it('finds a shape listed twice and strings that disagree with the frets', () => {
    const c = base();
    c.patterns.push(JSON.parse(JSON.stringify(c.patterns[0])) as ChordVideosConfig['patterns'][number]);
    expect(chordVideoProblems(c).join('\n')).toMatch(/listed twice/);
    const d = base();
    d.patterns[0]!.strings = [6, 5, 4, 3];
    expect(chordVideoProblems(d).join('\n')).toMatch(/do not match the played strings/);
  });
});
