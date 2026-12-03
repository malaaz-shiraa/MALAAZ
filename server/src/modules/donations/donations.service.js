import { conflict } from '../../lib/api-error.js';
import { fromPiasters, toDecimalString, toPiasters } from '../../lib/money.js';
import { toDonationDto, toDonationReceiptDto } from './donations.dto.js';

const earmarkCenterNotEligible = () =>
  conflict(
    'EARMARK_CENTER_NOT_ELIGIBLE',
    'The earmarked center must be an existing aid center',
  );

export function createDonationsService(repository) {
  return {
    // Prototype payments: the donation is recorded immediately (plan-add.pdf,
    // "التبرع"); no payment is processed.
    async submitPublic(body) {
      if (body.earmark_center_id) {
        const center = await repository.findEarmarkCenter(
          body.earmark_center_id,
        );
        if (!center) throw earmarkCenterNotEligible();
      }
      let donation;
      try {
        donation = await repository.create({
          amount: toDecimalString(body.amount),
          channel: body.channel,
          donorType: body.donor_type,
          donorName: body.donor_name,
          country: body.country,
          earmarkNeedType: body.earmark_need_type,
          earmarkCenterId: body.earmark_center_id,
          inKindDescription: body.in_kind_description,
        });
      } catch (error) {
        // The center check above and the foreign key agree; this only
        // covers a center removed in between.
        if (error?.code === 'P2003') throw earmarkCenterNotEligible();
        throw error;
      }
      return toDonationReceiptDto(donation);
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
