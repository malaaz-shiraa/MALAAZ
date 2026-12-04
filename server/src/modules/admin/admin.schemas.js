import { z } from 'zod';

import {
  PASSWORD_MAX_LENGTH,
  refinePassword,
} from '../../security/password-policy.js';

export const idParamsSchema = z.object({ id: z.uuid() }).strict();
export const membershipParamsSchema = z
  .object({ id: z.uuid(), membershipId: z.uuid() })
  .strict();
export const listSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(100).optional(),
  })
  .strict();
export const createOrganizationSchema = z
  .object({ name: z.string().trim().min(2).max(160) })
  .strict();
export const updateOrganizationSchema = z
  .object({ name: z.string().trim().min(2).max(160) })
  .strict();
export const activationSchema = z.object({ active: z.boolean() }).strict();
const membershipRole = z.enum(['ngo_admin', 'ngo_operator', 'ngo_viewer']);
export const createStaffSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[a-zA-Z0-9._-]+$/),
    displayName: z.string().trim().min(2).max(160),
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    passwordConfirmation: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    memberships: z
      .array(
        z.object({ organizationId: z.uuid(), role: membershipRole }).strict(),
      )
      .max(20)
      .default([]),
  })
  .strict()
  .refine((body) => body.password === body.passwordConfirmation, {
    message: 'Passwords do not match',
    path: ['passwordConfirmation'],
  })
  .superRefine((body, context) =>
    refinePassword(body.password, context, {
      path: ['password'],
      username: body.username,
    }),
  );
export const createMembershipSchema = z
  .object({ organizationId: z.uuid(), role: membershipRole })
  .strict();
export const updateMembershipSchema = z
  .object({ role: membershipRole.optional(), active: z.boolean().optional() })
  .strict()
  .refine(
    (body) => body.role !== undefined || body.active !== undefined,
    'At least one change is required',
  );
