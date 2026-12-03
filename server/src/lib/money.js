import { z } from 'zod';

// Money is Egyptian pounds (EGP) with at most two decimals, stored as
// DECIMAL(12, 2). Arithmetic is done in whole piasters (1/100 EGP) so sums
// never pick up floating-point error.
export const MAX_AMOUNT_EGP = 10_000_000;

export function toPiasters(value) {
  if (value === null || value === undefined) return 0;
  return Math.round(Number(value) * 100);
}

export const fromPiasters = (piasters) => piasters / 100;

// Positive, finite, at most two decimals and at most MAX_AMOUNT_EGP.
export const amountSchema = z
  .number()
  .finite()
  .positive()
  .max(MAX_AMOUNT_EGP)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: 'must have at most two decimal places',
  });

// The DECIMAL value written to the database, as an exact string.
export const toDecimalString = (amount) =>
  (toPiasters(amount) / 100).toFixed(2);
