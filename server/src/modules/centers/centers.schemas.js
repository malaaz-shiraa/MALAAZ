import { z } from 'zod';

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};

export const centerIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const centerListQuerySchema = z
  .object({
    ...pagination,
    search: z.string().trim().min(1).max(100).optional(),
    governorate: z.string().trim().min(1).max(100).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    type: z
      .enum(['aid_center', 'hospital', 'clinic', 'water_point'])
      .optional(),
    needType: z
      .enum(['food', 'water', 'medical', 'shelter', 'other'])
      .optional(),
    status: z
      .enum([
        'active',
        'temporarily_closed',
        'damaged',
        'permanently_unavailable',
      ])
      .optional(),
    minLat: z.coerce.number().min(-90).max(90).optional(),
    maxLat: z.coerce.number().min(-90).max(90).optional(),
    minLng: z.coerce.number().min(-180).max(180).optional(),
    maxLng: z.coerce.number().min(-180).max(180).optional(),
  })
  .strict()
  .superRefine((query, context) => {
    for (const [minimum, maximum] of [
      ['minLat', 'maxLat'],
      ['minLng', 'maxLng'],
    ]) {
      if ((query[minimum] === undefined) !== (query[maximum] === undefined)) {
        context.addIssue({
          code: 'custom',
          path: [minimum],
          message: `${minimum} and ${maximum} must be provided together`,
        });
      } else if (
        query[minimum] !== undefined &&
        query[minimum] > query[maximum]
      ) {
        context.addIssue({
          code: 'custom',
          path: [minimum],
          message: `${minimum} must not exceed ${maximum}`,
        });
      }
    }
  });
