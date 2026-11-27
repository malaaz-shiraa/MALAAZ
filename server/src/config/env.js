import 'dotenv/config';
import { z } from 'zod';

const databaseUrlSchema = z.string().superRefine((value, context) => {
  try {
    const url = new URL(value);
    const hasPostgresProtocol = ['postgres:', 'postgresql:'].includes(
      url.protocol,
    );
    const hasDatabaseName = url.pathname.length > 1;

    if (!hasPostgresProtocol || !url.hostname || !hasDatabaseName) {
      throw new Error('Invalid PostgreSQL URL');
    }
  } catch {
    context.addIssue({
      code: 'custom',
      message: 'must be a valid PostgreSQL connection URL',
    });
  }
});

const strongHmacSecretSchema = z.string().superRefine((value, context) => {
  const isBase64 =
    value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
  const decodedLength = isBase64 ? Buffer.from(value, 'base64').length : 0;
  if (!isBase64 || decodedLength < 32) {
    context.addIssue({
      code: 'custom',
      message: 'must contain at least 32 random bytes encoded as Base64',
    });
  }
});

const keyVersionSchema = z.coerce.number().int().min(1).max(32767);
const optionalStrongHmacSecretSchema = z.preprocess(
  (value) => (value === '' ? undefined : value),
  strongHmacSecretSchema.optional(),
);
const optionalKeyVersionSchema = z.preprocess(
  (value) => (value === '' ? undefined : value),
  keyVersionSchema.optional(),
);

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: databaseUrlSchema,
  MALAZ_IDEMPOTENCY_HMAC_SECRET: optionalStrongHmacSecretSchema,
  MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION: optionalKeyVersionSchema,
  MALAZ_TRACKING_DERIVATION_HMAC_SECRET: optionalStrongHmacSecretSchema,
  MALAZ_TRACKING_DERIVATION_KEY_VERSION: optionalKeyVersionSchema,
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  const safeIssues = parsedEnv.error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));

  throw new Error(
    `Invalid environment configuration: ${JSON.stringify(safeIssues)}`,
  );
}

export const env = parsedEnv.data;
