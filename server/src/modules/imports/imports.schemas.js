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
    source: z.enum(['manual', 'osm']),
    managed_by: nonEmptyString.nullable(),
    operational_status: z.literal('active'),
    status_note: z.null(),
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
    created_at: utcTimestamp,
    updated_at: utcTimestamp,
  })
  .strict()
  .superRefine((request, context) => {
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
    review_status: z.enum(['approved', 'pending_expert_review']),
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
  guide: 24,
};

export const approvedDatasetHashes = {
  centers: '7de119f77fccc4ac1515948ddf5ad90f4cb2dffbcff45f46c22d1ceacab2e498',
  requests: '31c953316aceae6f76a29dff6962300b820574ab0fc2091a0627f274f5810b32',
  guide: 'e083071824eebd70c6ef2f2794a3a7cfc80669197b095ed485409adcea82d95d',
};
