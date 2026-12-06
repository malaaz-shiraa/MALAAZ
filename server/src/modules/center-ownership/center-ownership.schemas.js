import { z } from 'zod';

export const centerOwnershipIdParamsSchema = z
  .object({ id: z.uuid() })
  .strict();
export const centerVerificationStatuses = ['verified', 'awaiting_verification'];
export const needTypesList = ['food', 'water', 'medical', 'shelter', 'other'];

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
    status: z
      .enum([
        'active',
        'temporarily_closed',
        'damaged',
        'permanently_unavailable',
      ])
      .optional(),
    verificationStatus: z.enum(centerVerificationStatuses).optional(),
    needType: z.enum(needTypesList).optional(),
    availableForRecommendations: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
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
export const centerOperationalStatuses = [
  'active',
  'temporarily_closed',
  'damaged',
  'permanently_unavailable',
];
// Approved policy: a non-empty reason is required for every status change,
// including reactivation. It becomes the center's public status note.
// `expectedStatus` is the status the user saw. If the center no longer has
// it, the change is rejected instead of silently overwriting someone else's.
export const changeCenterStatusSchema = z
  .object({
    status: z.enum(centerOperationalStatuses),
    expectedStatus: z.enum(centerOperationalStatuses),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
export const changeCenterVerificationSchema = z
  .object({
    verificationStatus: z.enum(centerVerificationStatuses),
    expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
export const changeCenterCategoriesSchema = z
  .object({
    supportedNeedTypes: z
      .array(z.enum(needTypesList))
      .max(5)
      .transform((items) => [...new Set(items)]),
    expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

// Platform-admin center management. Governorates are Egypt's 27, written as
// in the dataset; coordinates must fall inside Egypt's bounding box.
export const EGYPT_GOVERNORATES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الشرقية',
  'الدقهلية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'شمال سيناء',
  'جنوب سيناء',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'الوادي الجديد',
  'مطروح',
];
export const EGYPT_BOUNDS = {
  minLatitude: 22,
  maxLatitude: 31.7,
  minLongitude: 24.7,
  maxLongitude: 36.9,
};
const centerTypes = ['aid_center', 'hospital', 'clinic', 'water_point'];
const text = (max) => z.string().trim().min(1).max(max);
// Six decimal places, as stored (numeric(9,6)).
const coordinate = (min, max) =>
  z
    .number()
    .finite()
    .min(min)
    .max(max)
    .transform((value) => Math.round(value * 1e6) / 1e6);
const centerFields = {
  name: text(200),
  type: z.enum(centerTypes),
  governorate: z.enum(EGYPT_GOVERNORATES),
  city: text(120),
  latitude: coordinate(EGYPT_BOUNDS.minLatitude, EGYPT_BOUNDS.maxLatitude),
  longitude: coordinate(EGYPT_BOUNDS.minLongitude, EGYPT_BOUNDS.maxLongitude),
  // Digits and the separators found in the dataset; null removes it.
  phone: z
    .string()
    .trim()
    .max(100)
    .regex(/^[0-9+\-\s()/;,]*$/, 'phone may contain digits and + - ( ) / ; ,')
    .refine((value) => value === '' || /\d{3,}/.test(value), 'phone too short')
    .nullable()
    .transform((value) => (value ? value : null)),
  phonePublic: z.boolean(),
  managedBy: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .transform((value) => (value ? value : null)),
};
export const createCenterSchema = z
  .object({
    ...centerFields,
    phone: centerFields.phone.optional().transform((value) => value ?? null),
    phonePublic: centerFields.phonePublic.default(true),
    managedBy: centerFields.managedBy
      .optional()
      .transform((value) => value ?? null),
    verificationStatus: z.enum(centerVerificationStatuses).optional(),
    supportedNeedTypes: z
      .array(z.enum(needTypesList))
      .max(5)
      .transform((items) => [...new Set(items)])
      .optional(),
  })
  .strict();
// Partial update; expectedUpdatedAt is the version the administrator saw.
export const updateCenterSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(centerFields).map(([key, schema]) => [
        key,
        schema.optional(),
      ]),
    ),
    expectedUpdatedAt: z.iso.datetime({ offset: true }),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict()
  .refine(
    (body) =>
      Object.keys(centerFields).some((field) => body[field] !== undefined),
    { message: 'at least one field must change' },
  );
