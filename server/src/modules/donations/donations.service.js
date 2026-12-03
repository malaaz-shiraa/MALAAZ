import { ApiError, conflict } from '../../lib/api-error.js';
import { fromPiasters, toDecimalString, toPiasters } from '../../lib/money.js';
import {
  isSerializationFailure,
  isUniqueViolationOn,
} from '../../lib/prisma-errors.js';
import { createDefaultIdempotencyService } from '../idempotency/index.js';
import { toDonationDto, toDonationReceiptDto } from './donations.dto.js';

const earmarkCenterNotEligible = () =>
  conflict(
    'EARMARK_CENTER_NOT_ELIGIBLE',
    'The earmarked center must be an existing aid center',
  );

const MAX_ATTEMPTS = 4;

// Another submission with the same key committed first (unique key
// digest), or the database aborted the transaction: the next attempt sees
// the stored record and replays it.
const isConcurrentSubmission = (error) =>
  isUniqueViolationOn(error, 'keydigest') || isSerializationFailure(error);

export function createDonationsService(
  repository,
  { idempotencyService = createDefaultIdempotencyService() } = {},
) {
  return {
    // Prototype payments: the donation is recorded immediately (plan-add.pdf,
    // "التبرع"); no payment is processed. A retried submission with the same
    // Idempotency-Key returns the original donation instead of a new one.
    async submitPublic(body, { idempotencyKey } = {}) {
      const prepared = idempotencyService.prepareDonation({
        rawKey: idempotencyKey,
        body,
      });

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        try {
          const result = await repository.transaction(async (transaction) => {
            const existing = await transaction.findIdempotencyRecord(
              prepared.keyDigest,
            );
            if (existing)
              return {
                replayed: true,
                donation: idempotencyService.replayDonation(existing, prepared),
              };

            if (body.earmark_center_id) {
              const center = await transaction.findEarmarkCenter(
                body.earmark_center_id,
              );
              if (!center) throw earmarkCenterNotEligible();
            }
            const donation = await transaction.create({
              amount: toDecimalString(body.amount),
              channel: body.channel,
              donorType: body.donor_type,
              donorName: body.donor_name,
              country: body.country,
              earmarkNeedType: body.earmark_need_type,
              earmarkCenterId: body.earmark_center_id,
              inKindDescription: body.in_kind_description,
            });
            await transaction.createIdempotencyRecord({
              keyDigest: prepared.keyDigest,
              keyVersion: prepared.keyVersion,
              payloadFingerprint: prepared.payloadFingerprint,
              donationId: donation.id,
              expiresAt: prepared.expiresAt,
            });
            return { replayed: false, donation };
          });
          return {
            replayed: result.replayed,
            data: toDonationReceiptDto(result.donation),
          };
        } catch (error) {
          // The center check and the foreign key agree; this only covers a
          // center removed in between.
          if (error?.code === 'P2003') throw earmarkCenterNotEligible();
          if (!isConcurrentSubmission(error) || attempt === MAX_ATTEMPTS)
            throw error;
        }
      }
      throw new ApiError(
        503,
        'IDEMPOTENCY_CONCURRENCY_FAILED',
        'Unable to record this donation safely; please retry',
      );
    },

    async list(filters) {
      const { rows, total, totalAmount } = await repository.list(filters);
      return {
        data: rows.map(toDonationDto),
        meta: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
          totalAmount: fromPiasters(toPiasters(totalAmount)),
          currency: 'EGP',
        },
      };
    },
  };
}
