import { z } from 'zod';

export const trackingLookupBodySchema = z
  .object({
    trackingCode: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[A-Za-z0-9\s-]+$/),
  })
  .strict();
