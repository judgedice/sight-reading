// Native calibration rules that are plain numbers (AUDIO-DESIGN section 5): predicted latency, the 2 ms staleness test. The service around them is tested in src/app/compose/native-calibration.test.ts.
import { describe, expect, it } from 'vitest';
import { predictedMoved, predictedMsOf, STALE_PREDICTED_MS } from './calibration.ts';

describe('predicted latency', () => {
  it('is output plus input in ms, and null when either side is unknown', () => {
    expect(predictedMsOf({ outputSec: 0.025, inputSec: 0.01 })).toBeCloseTo(35, 9);
    expect(predictedMsOf({ outputSec: 0.025, inputSec: null })).toBeNull();
    expect(predictedMsOf({ outputSec: null, inputSec: 0.01 })).toBeNull();
    expect(predictedMsOf(null)).toBeNull();
  });

  it('counts as moved only beyond 2 ms, and never against a null', () => {
    expect(STALE_PREDICTED_MS).toBe(2);
    expect(predictedMoved(35, 37.1)).toBe(true);
    expect(predictedMoved(35, 32.9)).toBe(true);
    expect(predictedMoved(35, 36.9)).toBe(false);
    expect(predictedMoved(35, 33.1)).toBe(false);
    expect(predictedMoved(35, 37)).toBe(false);
    expect(predictedMoved(35, null)).toBe(false);
    expect(predictedMoved(null, 35)).toBe(false);
    expect(predictedMoved(null, null)).toBe(false);
  });
});


