import { z } from 'zod';

export const trackingLookupBodySchema = z
  .object({
    trackingCode: z
      .string()
      .trim()
      .min(4)
      .max(64)
      // Latin letters and digits, Arabic-Indic and Persian digits, spaces
      // and dash variants; normalized by security/tracking-code.js.
      .regex(
        /^[A-Za-z0-9\u0660-\u0669\u06F0-\u06F9\s\-\u2010-\u2015\u2212\u0640_]+$/,
      ),
  })
  .strict();
