// Money helpers: exact piaster arithmetic for amounts and database sums.
import { describe, expect, it } from 'vitest';

import { Prisma } from '../src/generated/prisma/index.js';
import {
  amountSchema,
  fromPiasters,
  toDecimalString,
  toPiasters,
} from '../src/lib/money.js';

describe('toPiasters', () => {
  it('converts decimal text digit by digit', () => {
    expect(toPiasters('154800')).toBe(15_480_000);
    expect(toPiasters('118770.00')).toBe(11_877_000);
    expect(toPiasters('0.1')).toBe(10);
    expect(toPiasters('0.29')).toBe(29);
    expect(toPiasters('9999999999.99')).toBe(999_999_999_999);
    expect(toPiasters('-150.5')).toBe(-15_050);
  });

  it('reads Prisma decimals (stored amounts and SUM results)', () => {
    expect(toPiasters(new Prisma.Decimal('1310.50'))).toBe(131_050);
    expect(toPiasters(new Prisma.Decimal('0.30'))).toBe(30);
  });

  it('reads validated numbers without drift', () => {
    expect(toPiasters(0.1) + toPiasters(0.2)).toBe(toPiasters(0.3));
    expect(toPiasters(1310.5)).toBe(131_050);
    expect(toPiasters(19.99)).toBe(1999);
  });

  it('treats a missing value (empty SUM) as zero and rejects garbage', () => {
    expect(toPiasters(null)).toBe(0);
    expect(toPiasters(undefined)).toBe(0);
    expect(() => toPiasters('abc')).toThrow(TypeError);
  });

  it('rounds beyond two decimals half away from zero', () => {
    expect(toPiasters('1.005')).toBe(101);
    expect(toPiasters('1.004')).toBe(100);
    expect(toPiasters('-1.005')).toBe(-101);
  });

  it('round-trips with the stored DECIMAL string', () => {
    expect(toDecimalString(1310.5)).toBe('1310.50');
    expect(toDecimalString(0.1)).toBe('0.10');
    expect(fromPiasters(toPiasters('36030.00'))).toBe(36030);
  });
});

describe('amountSchema', () => {
  it('accepts positive amounts with at most two decimals', () => {
    for (const value of [0.01, 1, 19.99, 10_000_000])
      expect(amountSchema.safeParse(value).success, String(value)).toBe(true);
    for (const value of [0, -1, 1.001, 10_000_000.01, Infinity, Number.NaN])
      expect(amountSchema.safeParse(value).success, String(value)).toBe(false);
  });
});
