import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { progressPercent } from '../src/domain/progress';

describe('progressPercent', () => {
  it('computes the approved ratio', () => {
    expect(progressPercent(12, 45)).toBe(26);
  });

  it('returns 100 when there are no mandatory gates', () => {
    expect(progressPercent(0, 0)).toBe(100);
  });

  it('stays total for non-finite inputs', () => {
    expect(progressPercent(0, Number.NaN)).toBe(100);
    expect(progressPercent(Number.NaN, 45)).toBe(0);
    expect(progressPercent(Number.POSITIVE_INFINITY, 45)).toBe(0);
  });

  it('stays within 0..100 for any input (INV-11)', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.nat(200),
          fc.integer({ min: -1000, max: 0 }),
          fc.double({
            noNaN: false,
            noDefaultInfinity: false,
            min: -1e6,
            max: 1e6,
          }),
        ),
        fc.oneof(
          fc.nat(200),
          fc.integer({ min: -1000, max: 0 }),
          fc.double({
            noNaN: false,
            noDefaultInfinity: false,
            min: -1e6,
            max: 1e6,
          }),
        ),
        (approved, mandatory) => {
          const percent = progressPercent(approved, mandatory);
          return percent >= 0 && percent <= 100;
        },
      ),
    );
  });

  it('never decreases when an approved gate is added (INV-12)', () => {
    fc.assert(
      fc.property(
        fc.nat(100),
        fc.integer({ min: 0, max: 200 }),
        (approved, mandatory) => {
          return (
            progressPercent(approved + 1, mandatory) >=
            progressPercent(approved, mandatory)
          );
        },
      ),
    );
  });
});
