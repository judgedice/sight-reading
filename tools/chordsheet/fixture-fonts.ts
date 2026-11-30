/** Fonts the fixture painter uses, all from the repo (their licences are in LICENSES/). Node side: reads the files. */
import { readFileSync } from 'node:fs';

export interface FixtureFont {
  readonly name: string;
  readonly file: string;
  readonly weight: string;
}

export const FIXTURE_FONTS: readonly FixtureFont[] = [
  { name: 'Inter', file: 'src/ui/fonts/inter-latin-wght-normal.woff2', weight: '100 900' },
  { name: 'Source Serif 4', file: 'src/ui/fonts/source-serif-4-latin-wght-normal.woff2', weight: '200 900' },
  { name: 'MusicText', file: 'src/ui/fonts/music-text-subset.woff2', weight: '400' },
  { name: 'Bravura', file: 'src/notation/font/bravura.woff2', weight: '400' },
];

export const fixtureFontData = (): { name: string; b64: string; weight: string }[] => FIXTURE_FONTS.map((f) => ({ name: f.name, b64: readFileSync(f.file).toString('base64'), weight: f.weight }));

/** Page styles of the fixture set: the real fonts, scales, rotations, blur and JPEG quality a phone photo brings. */
export interface FixtureStyle {
  readonly name: string;
  readonly width: number;
  readonly family: string;
  readonly weight: number;
  readonly tracking: number;
  readonly sup: boolean;
  readonly rotateDeg: number;
  readonly blur: number;
  readonly noise: number;
  readonly shading: number;
  readonly quality: number;
  readonly seed: number;
}

export const FIXTURE_STYLES: readonly FixtureStyle[] = [
  { name: 'Inter, 1600 px, clean', width: 1600, family: 'Inter', weight: 500, tracking: 0.05, sup: false, rotateDeg: 0, blur: 0, noise: 2, shading: 0.05, quality: 0.92, seed: 11 },
  { name: 'Inter, 2100 px, phone: rotated 1.2, blur, noise', width: 2100, family: 'Inter', weight: 500, tracking: 0.04, sup: false, rotateDeg: 1.2, blur: 0.8, noise: 6, shading: 0.25, quality: 0.7, seed: 12 },
  { name: 'Source Serif, 1500 px, raised extensions', width: 1500, family: 'Source Serif 4', weight: 500, tracking: 0.05, sup: true, rotateDeg: -0.8, blur: 0.5, noise: 4, shading: 0.15, quality: 0.8, seed: 13 },
  { name: 'Inter, 1200 px, small and soft', width: 1200, family: 'Inter', weight: 600, tracking: 0.06, sup: false, rotateDeg: 0.6, blur: 0.7, noise: 5, shading: 0.2, quality: 0.6, seed: 14 },
  { name: 'Source Serif, 2600 px, rotated -2, light', width: 2600, family: 'Source Serif 4', weight: 400, tracking: 0.04, sup: false, rotateDeg: -2, blur: 1.0, noise: 5, shading: 0.3, quality: 0.75, seed: 15 },
];
