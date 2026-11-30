/** The shipped glyph classifier, decoded once on first use. */
import { GLYPH_MODEL_B64, GLYPH_MODEL_SPEC } from './glyph-model.generated.ts';
import { decodeWeights, type MlpWeights } from './mlp.ts';

let cached: MlpWeights | null = null;

export function glyphModel(): MlpWeights {
  cached ??= decodeWeights(GLYPH_MODEL_B64, GLYPH_MODEL_SPEC);
  return cached;
}
