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
