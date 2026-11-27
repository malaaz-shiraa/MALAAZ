import { z } from 'zod';

export const guideListQuerySchema = z
  .object({
    category: z
      .enum([
        'contacts',
        'water',
        'food',
        'first_aid',
        'safety',
        'shelter',
        'hygiene',
        'wellbeing',
      ])
      .optional(),
    reviewStatus: z.enum(['approved', 'pending_expert_review']).optional(),
  })
  .strict();

export const guideIdParamsSchema = z
  .object({ id: z.string().regex(/^gd_[a-z_]+_\d{2}$/) })
  .strict();
