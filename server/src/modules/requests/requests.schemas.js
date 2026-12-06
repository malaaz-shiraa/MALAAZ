import { z } from 'zod';

import { amountSchema } from '../../lib/money.js';

export const requestIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const publicRequestBodySchema = z
  .object({
    // null or absent: pending triage. The citizen found no verified active
    // operational location; MALAZ staff route the request to one.
    center_id: z
      .uuid()
      .nullish()
      .transform((value) => value ?? null),
    text: z.string().trim().min(1).max(5000),
  })
  .strict();

export const idempotencyHeadersSchema = z
  .object({
    'idempotency-key': z
      .string()
      .trim()
      .regex(
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/,
        'must be a UUID v4',
      ),
  })
  .passthrough();

export const requestListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    status: z
      .enum(['new', 'in_review', 'delivered', 'rejected', 'cancelled'])
      .optional(),
    needType: z
      .enum(['food', 'medical', 'water', 'shelter', 'other'])
      .optional(),
    centerId: z.uuid().optional(),
    // Requests waiting for a center (platform administrators only see them).
    pendingTriage: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    pendingOrganization: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    search: z.uuid().optional(),
    createdFrom: z.iso.datetime({ offset: true }).optional(),
    createdTo: z.iso.datetime({ offset: true }).optional(),
    prioritySort: z.enum(['asc', 'desc']).optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.createdFrom &&
      query.createdTo &&
      Date.parse(query.createdFrom) > Date.parse(query.createdTo)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['createdFrom'],
        message: 'createdFrom must not exceed createdTo',
      });
    }
  });

const reasonSchema = z.string().trim().min(1).max(1000);

// Delivering records what was spent on the request (EGP, data schema v1):
// amount_spent is required for `delivered` and refused for any other status.
export const statusChangeBodySchema = z
  .object({
    status: z.enum(['in_review', 'delivered']),
    reason: reasonSchema.optional(),
    amount_spent: amountSchema.optional(),
  })
  .strict()
  .superRefine((body, context) => {
    if (body.status === 'delivered' && body.amount_spent === undefined)
      context.addIssue({
        code: 'custom',
        path: ['amount_spent'],
        message: 'is required when delivering a request',
      });
    if (body.status !== 'delivered' && body.amount_spent !== undefined)
      context.addIssue({
        code: 'custom',
        path: ['amount_spent'],
        message: 'is only accepted when delivering a request',
      });
  });

export const terminalStatusBodySchema = z
  .object({ reason: reasonSchema })
  .strict();

export const reopenBodySchema = z.object({ reason: reasonSchema }).strict();

export const reassignmentBodySchema = z
  .object({ centerId: z.uuid(), reason: reasonSchema })
  .strict();

export const organizationAssignmentBodySchema = z
  .object({ organizationId: z.uuid().nullable(), reason: reasonSchema })
  .strict();

export const priorityOverrideBodySchema = z
  .object({
    score: z.number().int().min(-2147483648).max(2147483647),
    reason: reasonSchema,
  })
  .strict();
