// Recognising concurrent-write errors from Prisma with the PostgreSQL driver
// adapter, whose unique violations do not carry meta.target.
import { describe, expect, it } from 'vitest';

import {
  isSerializationFailure,
  isUniqueViolationOn,
  uniqueViolationTarget,
} from '../src/lib/prisma-errors.js';

const adapterUniqueViolation = (index) => ({
  code: 'P2002',
  meta: {
    modelName: 'DonationIdempotencyRecord',
    driverAdapterError: {
      name: 'DriverAdapterError',
      cause: {
        originalCode: '23505',
        kind: 'UniqueConstraintViolation',
        constraint: { index },
      },
    },
  },
});

describe('unique violations', () => {
  it('reads the constraint from the driver adapter (no meta.target)', () => {
    const error = adapterUniqueViolation(
      'donation_idempotency_records_key_digest_key',
    );
    expect(isUniqueViolationOn(error, 'keydigest')).toBe(true);
    expect(isUniqueViolationOn(error, 'trackingcodedigest')).toBe(false);
  });

  it('still reads meta.target (classic engine shape)', () => {
    expect(
      isUniqueViolationOn(
        { code: 'P2002', meta: { target: ['key_digest'] } },
        'keydigest',
      ),
    ).toBe(true);
    expect(
      uniqueViolationTarget({
        code: 'P2002',
        meta: { target: 'assistance_requests_tracking_code_digest_key' },
      }),
    ).toContain('trackingcodedigest');
  });

  it('ignores other errors', () => {
    expect(uniqueViolationTarget({ code: 'P2003' })).toBeNull();
    expect(isUniqueViolationOn(new Error('x'), 'keydigest')).toBe(false);
    expect(isUniqueViolationOn(undefined, 'keydigest')).toBe(false);
  });
});

describe('serialization failures', () => {
  it('recognises the Prisma and adapter shapes', () => {
    expect(isSerializationFailure({ code: 'P2034' })).toBe(true);
    expect(isSerializationFailure({ originalCode: '40001' })).toBe(true);
    expect(
      isSerializationFailure({ cause: { kind: 'TransactionWriteConflict' } }),
    ).toBe(true);
    expect(isSerializationFailure({ code: 'P2002' })).toBe(false);
  });
});
