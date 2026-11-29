import { z } from 'zod';
export const loginSchema = z
  .object({
    username: z.string().trim().min(3).max(100),
    password: z.string().min(1),
  })
  .strict();
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(1),
    newPasswordConfirmation: z.string().min(1),
  })
  .strict()
  .refine((body) => body.newPassword === body.newPasswordConfirmation, {
    message: 'Passwords do not match',
    path: ['newPasswordConfirmation'],
  });
