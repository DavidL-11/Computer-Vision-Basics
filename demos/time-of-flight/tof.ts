/**
 * Time of flight: depth from how long light takes to reach a surface and come back, measured directly for a short
 * pulse or as the phase shift of a modulated signal.
 *
 * Conventions:
 *  - Distances in m, times in s, frequencies in Hz, phases in radians. d is the distance from the sensor to the
 *    surface; the light travels 2d.
 *  - Continuous wave: the received signal is r(t) = a cos(2π f t − φ) + B, sampled at the quarter periods
 *    t_k = k / (4 f), k = 0 … 3. A real sensor integrates over many periods instead of taking single samples, which
 *    gives the same four values up to a scale.
 */

/** Speed of light in vacuum, m/s. */
export const C = 299_792_458;

/** Δt = 2d / c. */
export const roundTrip = (d: number) => (2 * d) / C;

/** d = c Δt / 2. */
export const distanceFromTime = (t: number) => (C * t) / 2;

/** A timer that counts in steps of `resolution` reports the nearest step. */
export const quantize = (t: number, resolution: number) => Math.round(t / resolution) * resolution;

/** φ = 2π f Δt = 4π f d / c, not wrapped. */
export const phaseShift = (d: number, f: number) => (4 * Math.PI * f * d) / C;

/** The largest distance with a unique phase: one period of the round trip, c / (2f). */
export const ambiguityRange = (f: number) => C / (2 * f);

export const wrapPhase = (phi: number) => ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/** r(t_k) = a cos(πk/2 − φ) + B for k = 0 … 3: B + a cos φ, B + a sin φ, B − a cos φ, B − a sin φ. */
export function fourSamples(phi: number, a: number, B: number): [number, number, number, number] {
  return [0, 1, 2, 3].map((k) => a * Math.cos((Math.PI / 2) * k - phi) + B) as [number, number, number, number];
}

/** φ = atan2(r₁ − r₃, r₀ − r₂) in [0, 2π); the offset B cancels in both differences. */
export const phaseFromSamples = ([r0, r1, r2, r3]: readonly number[]) => wrapPhase(Math.atan2(r1 - r3, r0 - r2));

export const amplitudeFromSamples = ([r0, r1, r2, r3]: readonly number[]) => Math.hypot(r0 - r2, r1 - r3) / 2;

/** d = c φ / (4π f), in [0, c / (2f)) for a wrapped phase. */
export const distanceFromPhase = (phi: number, f: number) => (C * phi) / (4 * Math.PI * f);
