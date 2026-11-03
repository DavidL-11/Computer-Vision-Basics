import { describe, expect, it } from 'vitest';
import {
  C,
  ambiguityRange,
  amplitudeFromSamples,
  distanceFromPhase,
  distanceFromTime,
  fourSamples,
  phaseFromSamples,
  phaseShift,
  quantize,
  roundTrip,
  wrapPhase,
} from './tof';

describe('pulsed time of flight', () => {
  it('takes about 6.67 ns per meter of distance', () => {
    expect(roundTrip(1) * 1e9).toBeCloseTo(6.671, 3);
    expect(distanceFromTime(roundTrip(12.3))).toBeCloseTo(12.3, 12);
  });

  it('needs a timer resolution of about 6.7 ps for 1 mm', () => {
    expect(distanceFromTime(6.671e-12) * 1000).toBeCloseTo(1, 3);
  });

  it('rounds to the timer steps', () => {
    expect(quantize(1.26e-9, 0.5e-9)).toBeCloseTo(1.5e-9, 20);
    expect(quantize(1.24e-9, 0.5e-9)).toBeCloseTo(1e-9, 20);
  });
});

describe('continuous-wave time of flight', () => {
  it('has an ambiguity range of c / 2f, 7.5 m at 20 MHz', () => {
    expect(ambiguityRange(20e6)).toBeCloseTo(7.49, 2);
    expect(phaseShift(ambiguityRange(20e6), 20e6)).toBeCloseTo(2 * Math.PI, 12);
  });

  it('recovers phase and amplitude from four samples, whatever the offset', () => {
    for (const phi of [0.1, 1.7, 3.3, 5.9]) {
      const r = fourSamples(phi, 0.4, 0.9);
      expect(phaseFromSamples(r)).toBeCloseTo(phi, 12);
      expect(amplitudeFromSamples(r)).toBeCloseTo(0.4, 12);
    }
  });

  it('measures distances modulo the ambiguity range', () => {
    const f = 30e6;
    for (const d of [1.2, 4.9, 6.1, 13.7]) {
      const measured = distanceFromPhase(phaseFromSamples(fourSamples(phaseShift(d, f), 1, 1)), f);
      expect(measured).toBeCloseTo(d % ambiguityRange(f), 9);
    }
  });

  it('wraps phases into [0, 2π)', () => {
    expect(wrapPhase(-0.5)).toBeCloseTo(2 * Math.PI - 0.5, 12);
    expect(wrapPhase(7)).toBeCloseTo(7 - 2 * Math.PI, 12);
    expect(C).toBe(299792458);
  });
});
