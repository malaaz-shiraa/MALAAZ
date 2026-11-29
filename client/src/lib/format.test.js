import { describe, expect, it } from 'vitest';

import { countLabel, formatPeople, nouns } from './format.js';

describe('Arabic number agreement', () => {
  it.each([
    [1, 'طلب واحد'],
    [2, 'طلبان'],
    [3, '3 طلبات'],
    [10, '10 طلبات'],
    [11, '11 طلبًا'],
    [99, '99 طلبًا'],
    [100, '100 طلب'],
    [103, '103 طلبات'],
    [111, '111 طلبًا'],
  ])('formats %i requests as %s', (count, expected) => {
    expect(countLabel(count, nouns.requests)).toBe(expected);
  });

  it('formats people counts and rejects invalid values', () => {
    expect(formatPeople(1)).toBe('فرد واحد');
    expect(formatPeople(2)).toBe('فردان');
    expect(formatPeople(5)).toBe('5 أفراد');
    expect(formatPeople(30)).toBe('30 فردًا');
    expect(formatPeople(0)).toBe('—');
    expect(formatPeople(null)).toBe('—');
  });

  it('uses the zero form when one is defined', () => {
    expect(countLabel(0, nouns.memberships)).toBe('بلا عضويات');
    expect(countLabel(0, nouns.centers)).toBe('0 مركز');
  });
});
