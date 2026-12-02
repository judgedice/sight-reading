import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { trimChordVideos } from './trim-chord-videos.ts';

const file = readFileSync(new URL('../config/chord-videos.json', import.meta.url), 'utf8');

describe('trimChordVideos', () => {
  const full = JSON.parse(file) as { patterns: { patternId: string; videos: Record<string, unknown>[] }[] };
  const trimmed = JSON.parse(trimChordVideos(file)) as { patterns: { patternId: string; quality: string; relativeFrets: unknown[]; videos: Record<string, unknown>[] }[] };

  it('keeps every shape and every clip with what the screen reads', () => {
    expect(trimmed.patterns.map((p) => p.patternId)).toEqual(full.patterns.map((p) => p.patternId));
    expect(trimmed.patterns.map((p) => p.videos.map((v) => v['videoId']))).toEqual(full.patterns.map((p) => p.videos.map((v) => v['videoId'])));
    for (const p of trimmed.patterns) {
      expect(Object.keys(p).sort()).toEqual(['patternId', 'quality', 'relativeFrets', 'videos']);
      for (const v of p.videos) expect(Object.keys(v).sort()).toEqual(['channel', 'embeddable', 'endSec', 'grade', 'shownAs', 'site', 'startSec', 'title', 'videoId']);
    }
  });

  it('leaves the evidence, the sources and the notes out of the bundle', () => {
    const out = trimChordVideos(file);
    expect(out).not.toMatch(/"evidence"|"source"|"notes"|"appliesTo"|"secondPassNote"|"url"/);
    expect(out.length).toBeLessThan(file.length / 2);
  });

  it('refuses a file that is not a list of shapes', () => {
    expect(() => trimChordVideos('{"patterns": 3}')).toThrow();
  });
});
