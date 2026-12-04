import { z } from 'zod';

import {
  PASSWORD_MAX_LENGTH,
  refinePassword,
} from '../../security/password-policy.js';
export const loginSchema = z
  .object({
    username: z.string().trim().min(3).max(100),
    // Existing passwords keep working; the policy applies to new ones.
    password: z.string().min(1).max(1024),
  })
  .strict();
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(1024),
    newPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPasswordConfirmation: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict()
  .refine((body) => body.newPassword === body.newPasswordConfirmation, {
    message: 'Passwords do not match',
    path: ['newPasswordConfirmation'],
  })
  .refine((body) => body.newPassword !== body.currentPassword, {
    message: 'The new password must differ from the current one',
    path: ['newPassword'],
  })
  // The username is checked in the service (it is not in the body).
  .superRefine((body, context) =>
    refinePassword(body.newPassword, context, { path: ['newPassword'] }),
  );
