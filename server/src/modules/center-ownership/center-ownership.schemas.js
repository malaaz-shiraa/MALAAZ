import { z } from 'zod';

export const centerOwnershipIdParamsSchema = z
  .object({ id: z.uuid() })
  .strict();
export const centerOwnershipListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(100).optional(),
    organizationId: z.uuid().optional(),
    unassigned: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    type: z
      .enum(['aid_center', 'hospital', 'clinic', 'water_point'])
      .optional(),
    status: z
      .enum([
        'active',
        'temporarily_closed',
        'damaged',
        'permanently_unavailable',
      ])
      .optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (query.organizationId && query.unassigned !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['unassigned'],
        message: 'unassigned cannot be combined with organizationId',
      });
    }
  });
export const changeCenterOwnershipSchema = z
  .object({
    organizationId: z.uuid().nullable(),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
export const centerOperationalStatuses = [
  'active',
  'temporarily_closed',
  'damaged',
  'permanently_unavailable',
];
// docs/database/business-rules.md: a note is required for every transition
// away from `active`.
export const changeCenterStatusSchema = z
  .object({
    status: z.enum(centerOperationalStatuses),
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((body, context) => {
    if (body.status !== 'active' && !body.note)
      context.addIssue({
        code: 'custom',
        path: ['note'],
        message: 'note is required when a center becomes unavailable',
      });
  });
