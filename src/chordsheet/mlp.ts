/** A one-hidden-layer network, inference only (pure). Weights come from tools/chordsheet/train-glyphs.ts. */

export interface MlpWeights {
  readonly inputs: number;
  readonly hidden: number;
  readonly classes: readonly string[];
  /** Row-major [hidden][inputs] quantised to int8 with one scale per layer. */
  readonly w1: Int8Array;
  readonly s1: number;
  readonly b1: Float32Array;
  /** Row-major [classes][hidden]. */
  readonly w2: Int8Array;
  readonly s2: number;
  readonly b2: Float32Array;
  /** Feature standardisation. */
  readonly mean: Float32Array;
  readonly std: Float32Array;
}

/** Class probabilities for one feature vector. */
export function mlpPredict(m: MlpWeights, x: Float32Array): Float32Array {
  const h = new Float32Array(m.hidden);
  for (let j = 0; j < m.hidden; j++) {
    let acc = m.b1[j]!;
    const o = j * m.inputs;
    for (let i = 0; i < m.inputs; i++) acc += m.w1[o + i]! * m.s1 * ((x[i]! - m.mean[i]!) / m.std[i]!);
    h[j] = acc > 0 ? acc : 0;
  }
  const n = m.classes.length;
  const z = new Float32Array(n);
  let max = -Infinity;
  for (let k = 0; k < n; k++) {
    let acc = m.b2[k]!;
    const o = k * m.hidden;
    for (let j = 0; j < m.hidden; j++) acc += m.w2[o + j]! * m.s2 * h[j]!;
    z[k] = acc;
    if (acc > max) max = acc;
  }
  let sum = 0;
  for (let k = 0; k < n; k++) {
    z[k] = Math.exp(z[k]! - max);
    sum += z[k]!;
  }
  for (let k = 0; k < n; k++) z[k] = z[k]! / sum;
  return z;
}

/** Decodes the base64 blob the trainer writes: [int8 w1][int8 w2][f32 b1][f32 b2][f32 mean][f32 std]. */
export function decodeWeights(b64: string, spec: { inputs: number; hidden: number; classes: readonly string[]; s1: number; s2: number }): MlpWeights {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const { inputs, hidden } = spec;
  const nc = spec.classes.length;
  const n1 = hidden * inputs;
  const n2 = nc * hidden;
  const pad = (4 - ((n1 + n2) % 4)) % 4;
  const f = new Float32Array(bytes.buffer.slice(n1 + n2 + pad));
  return {
    inputs,
    hidden,
    classes: spec.classes,
    w1: new Int8Array(bytes.buffer.slice(0, n1)),
    s1: spec.s1,
    w2: new Int8Array(bytes.buffer.slice(n1, n1 + n2)),
    s2: spec.s2,
    b1: f.slice(0, hidden),
    b2: f.slice(hidden, hidden + nc),
    mean: f.slice(hidden + nc, hidden + nc + inputs),
    std: f.slice(hidden + nc + inputs, hidden + nc + 2 * inputs),
  };
}
