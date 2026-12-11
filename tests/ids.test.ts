import { describe, expect, it, vi } from 'vitest';
import { newId } from '../src/api/ids';

const PREFIXES = ['usr', 'coh', 'enr', 'evd', 'cv', 'evt', 'req', 'idem'];

describe('newId', () => {
  it('generates unique, well-formed ids per prefix', () => {
    for (const prefix of PREFIXES) {
      const ids = new Set(Array.from({ length: 200 }, () => newId(prefix)));
      expect(ids.size, prefix).toBe(200);
      for (const id of ids) {
        if (prefix === 'idem') {
          expect(id.length).toBeGreaterThan(8);
          continue;
        }
        expect(id).toMatch(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`));
      }
    }
  });

  it('is time-sortable (ULID time prefix)', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const a = newId('enr');
      vi.setSystemTime(new Date('2026-01-01T00:00:01Z'));
      const b = newId('enr');
      expect(a < b).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
