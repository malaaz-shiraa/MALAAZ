import { z } from 'zod';

// Money is Egyptian pounds (EGP) with at most two decimals, stored as
// DECIMAL(12, 2). Arithmetic is done in whole piasters (1/100 EGP) so sums
// never pick up floating-point error.
export const MAX_AMOUNT_EGP = 10_000_000;

const DECIMAL_TEXT = /^(-?)(\d+)(?:\.(\d+))?$/;

// Whole piasters from a DECIMAL (Prisma Decimal or its string), a numeric
// string or a number. Decimal text is converted digit by digit, so a stored
// amount or a database SUM is never passed through a binary fraction;
// beyond two decimals it rounds half away from zero.
export function toPiasters(value) {
  if (value === null || value === undefined) return 0;
  const text =
    typeof value === 'number' ? value.toFixed(2) : String(value).trim();
  const match = DECIMAL_TEXT.exec(text);
  if (!match) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new TypeError('Invalid money amount');
    return Math.round(number * 100);
  }
  const [, sign, whole, fraction = ''] = match;
  const digits = `${fraction}000`;
  let piasters = Number(whole) * 100 + Number(digits.slice(0, 2));
  if (Number(digits[2]) >= 5) piasters += 1;
  if (!Number.isSafeInteger(piasters))
    throw new RangeError('Money amount out of range');
  return sign ? -piasters : piasters;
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
