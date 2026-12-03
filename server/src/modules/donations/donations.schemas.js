import { z } from 'zod';

import { amountSchema } from '../../lib/money.js';

// Data schema v1 (data/schemas/malaz-data-schema.md, section 4).
export const DONATION_CHANNELS = [
  'vodafone_cash',
  'etisalat_cash',
  'orange_cash',
  'instapay',
  'bank_transfer',
  'card',
  'in_kind',
];
export const DONOR_TYPES = [
  'individual',
  'organization',
  'company',
  'government',
];
export const NEED_TYPES = ['food', 'water', 'medical', 'shelter', 'other'];
export const DEFAULT_DONOR_COUNTRY = 'مصر';

// Text a donor types: trimmed, no control characters.
const donorText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), {
      message: 'must not contain control characters',
    });

// POST /donations (public). The server sets id and created_at; an empty or
// missing donor_name is an anonymous donation.
export const publicDonationBodySchema = z
  .object({
    amount: amountSchema,
    channel: z.enum(DONATION_CHANNELS),
    donor_type: z.enum(DONOR_TYPES),
    donor_name: donorText(120)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
    country: donorText(60).min(1).optional().default(DEFAULT_DONOR_COUNTRY),
    earmark_need_type: z
      .enum(NEED_TYPES)
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    earmark_center_id: z
      .uuid()
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    in_kind_description: donorText(300)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .strict()
  .superRefine((body, context) => {
    // An in-kind donation is described (its amount is the estimated value);
    // a money donation has no description.
    if (body.channel === 'in_kind' && !body.in_kind_description)
      context.addIssue({
        code: 'custom',
        path: ['in_kind_description'],
        message: 'is required for an in-kind donation',
      });
    if (body.channel !== 'in_kind' && body.in_kind_description)
      context.addIssue({
        code: 'custom',
        path: ['in_kind_description'],
        message: 'is only accepted for an in-kind donation',
      });
  });

// GET /donations (staff).
export const donationListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    channel: z.enum(DONATION_CHANNELS).optional(),
    donorType: z.enum(DONOR_TYPES).optional(),
    earmarkNeedType: z.enum([...NEED_TYPES, 'general']).optional(),
    earmarkCenterId: z.uuid().optional(),
    anonymous: z.enum(['true', 'false']).optional(),
    createdFrom: z.iso.datetime({ offset: true }).optional(),
    createdTo: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.createdFrom &&
      query.createdTo &&
      Date.parse(query.createdFrom) > Date.parse(query.createdTo)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['createdFrom'],
        message: 'createdFrom must not exceed createdTo',
      });
    }
  });
