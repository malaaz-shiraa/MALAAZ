import { z } from 'zod';

export const assignmentLocationListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(100),
    search: z.string().trim().min(1).max(100).optional(),
    governorate: z.string().trim().min(1).max(100).optional(),
    type: z
      .enum(['aid_center', 'hospital', 'clinic', 'water_point'])
      .optional(),
    needType: z
      .enum(['food', 'water', 'medical', 'shelter', 'other'])
      .optional(),
  })
  .strict();
