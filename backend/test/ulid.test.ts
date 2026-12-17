import { describe, expect, it } from 'vitest';
import { isUlid, ulid } from '../src/lib/ulid.js';

describe('ulid', () => {
  it('is 26 valid characters', () => {
    expect(isUlid(ulid())).toBe(true);
  });

  it('sorts by creation time', () => {
    const a = ulid(1_700_000_000_000);
    const b = ulid(1_700_000_000_001);
    expect(a < b).toBe(true);
  });
});
