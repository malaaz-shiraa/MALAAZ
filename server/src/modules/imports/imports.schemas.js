import { z } from 'zod';

const nonEmptyString = z.string().min(1);
const utcTimestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'must be a valid UTC timestamp',
  });

export const centerSchema = z
  .object({
    id: z.string().regex(/^ctr_\d{3}$/),
    name: nonEmptyString,
    type: z.enum(['aid_center', 'hospital', 'clinic', 'water_point']),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    governorate: z.enum(['القاهرة', 'الجيزة']),
    city: nonEmptyString,
    phone: nonEmptyString.nullable(),
    source: z.enum(['manual', 'osm', 'hdx']),
    managed_by: nonEmptyString.nullable(),
    // Data schema v1: `full` exists only for shelters, which MALAZ does not
    // store as a center type, so it is rejected here.
    operational_status: z.enum(['active', 'out_of_service']),
    status_note: nonEmptyString.nullable(),
    status_updated_at: utcTimestamp,
  })
  .strict();

export const requestSchema = z
  .object({
    id: z.string().regex(/^req_\d{4}$/),
    tracking_code: z.string().regex(/^MZ-\d{4}$/),
    text: nonEmptyString,
    need_type: z.enum(['food', 'medical', 'water', 'shelter', 'other']),
    people_count: z.number().int().positive().nullable(),
    center_id: z.string().regex(/^ctr_\d{3}$/),
    governorate: z.enum(['القاهرة', 'الجيزة']),
    priority_score: z.number().int(),
    priority_reason: nonEmptyString,
    status: z.enum(['new', 'in_review', 'delivered']),
    // EGP spent on the request: set only once it is delivered (data schema v1).
    amount_spent: z.number().finite().positive().max(10_000_000).nullable(),
    created_at: utcTimestamp,
    updated_at: utcTimestamp,
  })
  .strict()
  .superRefine((request, context) => {
    if ((request.status === 'delivered') !== (request.amount_spent !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['amount_spent'],
        message:
          'must be a positive amount for delivered requests and null otherwise',
      });
    }
    if (Date.parse(request.updated_at) < Date.parse(request.created_at)) {
      context.addIssue({
        code: 'custom',
        path: ['updated_at'],
        message: 'must not precede created_at',
      });
    }
  });

export const guideArticleSchema = z
  .object({
    id: z.string().regex(/^gd_[a-z_]+_\d{2}$/),
    category: z.enum([
      'contacts',
      'water',
      'food',
      'first_aid',
      'safety',
      'shelter',
      'hygiene',
      'wellbeing',
      'maternal',
    ]),
    icon: nonEmptyString,
    title: nonEmptyString,
    summary: nonEmptyString,
    steps: z.array(nonEmptyString).min(1),
    warnings: z.array(nonEmptyString).min(1),
    source: nonEmptyString,
    source_url: z.url().refine((value) => value.startsWith('https://'), {
      message: 'must use HTTPS',
    }),
    review_status: z.enum([
      'approved',
      'pending_expert_review',
      'needs_revision',
    ]),
    updated_at: utcTimestamp,
  })
  .strict();

export const datasetSchemas = {
  centers: centerSchema,
  requests: requestSchema,
  guide: guideArticleSchema,
};

export const expectedDatasetCounts = {
  centers: 495,
  requests: 200,
  guide: 31,
};

// Audited source files (data schema v1, 2 Dec 2026): two centers out of
// service, expenses on delivered requests, 31 guide articles.
export const approvedDatasetHashes = {
  centers: 'bf203cfedef1dc571a3c4636dc022168b4f1eedd165065a56f8f42a41bd57f4e',
  requests: '0627801eb3bf27a2954d362ca3663e21b8a86724c39a2ef4fe7e3fc047ec0a15',
  guide: '255264d797905cfce1a4302284a6ef2935ee6988aa361f2bc7a54a7d3f8eb244',
};

// Data schema center states → MALAZ's operational states.
export const centerStatusFromSource = {
  active: 'active',
  out_of_service: 'temporarily_closed',
};
