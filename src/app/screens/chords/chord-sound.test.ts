// The sound path of two shapes of one chord (an owner report: "two different F7 chords totally sound different").
// Each shape goes through the strum the Play button uses and then through the sampler's own pick and rate with the
// shipped guitar manifest: every string must sound its fretted pitch, from a sample at most three semitones away.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateVoicings, outerNotes, parseChordSymbol, STANDARD_TUNING, type Voicing } from '../../../guitar/index.ts';
import { parseSoundManifest } from '../../../platform/shared/audio/sample-manifest.ts';
import { midiOfHz, pickSample, playbackRateFor } from '../../../platform/shared/audio/sampler.ts';
import { chordStrum } from './chord-player.ts';

const guitar = parseSoundManifest(JSON.parse(readFileSync('public/sounds/index.json', 'utf8'))).sets['guitar']!;

function f7(id: string): Voicing {
  const chord = parseChordSymbol('F7');
  if (chord.kind !== 'chord') throw new Error('F7');
  const v = generateVoicings(chord).find((x) => x.id === id);
  if (!v) throw new Error(id);
  return v;
}

/** Per string, low to high: the MIDI note heard, the sample file, and the shift from that sample in semitones. */
function sounded(v: Voicing): { midi: number; file: string; shift: number }[] {
  return chordStrum(v).map((n) => {
    const target = midiOfHz(n.hz);
    const sample = pickSample(guitar.samples, Math.round(target));
    const rate = playbackRateFor(target, sample);
    // What the listener hears: the sample's real pitch (its note plus its measured tuning offset) moved by the rate.
    const heard = sample.midi + sample.tune / 100 + 12 * Math.log2(rate);
    expect(heard).toBeCloseTo(STANDARD_TUNING[n.string]! + v.frets[n.string]!, 6);
    return { midi: Math.round(heard), file: sample.file, shift: Math.round(12 * Math.log2(rate) * 100) / 100 };
  });
}

describe('two shapes of F7 through the guitar samples', () => {
  const low = f7('x-6-7-5-6-x');
  const high = f7('x-8-10-8-10-x');

  it('both are F7: the same four notes in a different order and register', () => {
    // E♭3 A3 C4 F4 (7th on the bottom, root on top) and F3 C4 E♭4 A4 (root on the bottom, 3rd on top).
    expect(sounded(low).map((n) => n.midi)).toEqual([51, 57, 60, 65]);
    expect(sounded(high).map((n) => n.midi)).toEqual([53, 60, 63, 69]);
    expect(low.notes.map((n) => n.degree)).toEqual(['b7', '3', '5', 'R']);
    expect(high.notes.map((n) => n.degree)).toEqual(['R', '5', 'b7', '3']);
    expect(outerNotes(low)).toEqual({ low: 'E♭', high: 'F' });
    expect(outerNotes(high)).toEqual({ low: 'F', high: 'A' });
    const pcs = (v: Voicing): number[] => [...new Set(v.notes.map((n) => n.pc))].sort((a, b) => a - b);
    expect(pcs(low)).toEqual([0, 3, 5, 9]);
    expect(pcs(high)).toEqual(pcs(low));
  });

  it('every string plays from a sample within three semitones, with the manifest tuning taken out', () => {
    expect(sounded(low).map((n) => [n.file, n.shift])).toEqual([['Fs3.mp3', -2.99], ['Fs3.mp3', 3.01], ['Cs4.mp3', -1.01], ['Gs4.mp3', -2.99]]);
    expect(sounded(high).map((n) => [n.file, n.shift])).toEqual([['Fs3.mp3', -0.99], ['Cs4.mp3', -1.01], ['Cs4.mp3', 1.99], ['Gs4.mp3', 1.01]]);
  });

  it('the guitar samples are a fifth apart and tuned within three cents, so no note up to the 14th fret shifts further', () => {
    const midis = guitar.samples.map((s) => s.midi);
    expect(midis).toEqual([40, 47, 54, 61, 68, 75]);
    for (const s of guitar.samples) expect(Math.abs(s.tune)).toBeLessThanOrEqual(3);
    expect(guitar.kind).toBe('decay');
    for (let midi = STANDARD_TUNING[0]!; midi <= STANDARD_TUNING[5]! + 14; midi++) expect(Math.abs(pickSample(guitar.samples, midi).midi - midi)).toBeLessThanOrEqual(3);
  });
});
