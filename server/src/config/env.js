import 'dotenv/config';
import { z } from 'zod';

import {
  previewDatabaseIssue,
  protectedDatabasesFrom,
} from './preview-guard.js';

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

// A path on the configured AI service: absolute, no scheme, host, query,
// traversal or doubled slashes.
const remotePathSchema = z
  .string()
  .regex(
    /^\/[A-Za-z0-9._~\-/]*$/,
    'must be an absolute path such as /v1/assess',
  )
  .refine(
    (value) => !value.includes('//') && !value.split('/').includes('..'),
    {
      message: 'must not contain // or ..',
    },
  );

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

// Returns an issue message, or null when the base URL is acceptable.
export function remoteBaseUrlIssue(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return 'must be an absolute URL';
  }
  if (url.username || url.password) return 'must not contain credentials';
  if (url.search || url.hash) return 'must not contain a query or fragment';
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return null;
  return 'must use https (plain http is allowed only for a loopback address)';
}

const productionRequired = [
  'MALAZ_IDEMPOTENCY_HMAC_SECRET',
  'MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION',
  'MALAZ_TRACKING_DERIVATION_HMAC_SECRET',
  'MALAZ_TRACKING_DERIVATION_KEY_VERSION',
  'MALAZ_IMPORT_TRACKING_HMAC_KEY',
];

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    // Interface to listen on. Unset keeps the Node default (all interfaces);
    // the team preview binds the API to 127.0.0.1 so only the local proxy
    // can reach it.
    HOST: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(/^[A-Za-z0-9.:-]+$/, 'must be a hostname or IP address')
        .optional(),
    ),
    DATABASE_URL: databaseUrlSchema,
    // Number of trusted reverse-proxy hops in front of the API (0 = none).
    // Rate limits are keyed by client IP, so this must match the deployment.
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    SHUTDOWN_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(120_000)
      .default(10_000),
    // Team preview mode: the API refuses to start unless DATABASE_URL names
    // an isolated QA database (see preview-guard.js).
    MALAZ_PREVIEW_MODE: z.enum(['0', '1']).default('0'),
    MALAZ_PROTECTED_DATABASES: z.string().optional(),
    // AI assessment provider. "mock" (default) is the local deterministic
    // provider; "remote" calls the AI team's assessment-only service, with
    // the local provider as fallback (docs/ai/integration.md).
    AI_PROVIDER: z.enum(['mock', 'remote']).default('mock'),
    AI_REMOTE_BASE_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().optional(),
    ),
    AI_REMOTE_ASSESS_PATH: remotePathSchema.default('/v1/assess'),
    AI_REMOTE_HEALTH_PATH: remotePathSchema.default('/health'),
    AI_REMOTE_API_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .min(16, 'must be at least 16 characters')
        .max(512)
        .regex(/^[\x21-\x7e]+$/, 'must be printable ASCII without spaces')
        .optional(),
    ),
    AI_REMOTE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(200)
      .max(25_000)
      .default(19_500),
    // Citizen conversation provider (docs/ai/conversation-contract.md),
    // separate from the assessment provider above. "mock" (default) is the
    // local deterministic understanding; "remote" calls a future
    // conversation service, with the local one as fallback.
    CONVERSATION_AI_PROVIDER: z.enum(['mock', 'remote']).default('mock'),
    CONVERSATION_AI_REMOTE_BASE_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().optional(),
    ),
    CONVERSATION_AI_REMOTE_TURN_PATH: remotePathSchema.default(
      '/v1/conversation/turn',
    ),
    CONVERSATION_AI_REMOTE_HEALTH_PATH: remotePathSchema.default('/health'),
    CONVERSATION_AI_REMOTE_API_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .min(16, 'must be at least 16 characters')
        .max(512)
        .regex(/^[\x21-\x7e]+$/, 'must be printable ASCII without spaces')
        .optional(),
    ),
    CONVERSATION_AI_REMOTE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(200)
      .max(25_000)
      .default(19_500),
    // Tracking code format for NEW requests. "long" (default): MZ-XXXX-XXXX-
    // XXXX (~60 bits). "short": MZ-XXXX (~20 bits), for demonstrations only:
    // guessable, protected by the lookup guard (docs/api/README.md).
    // Existing codes of every format always remain valid.
    MALAZ_TRACKING_CODE_FORMAT: z.enum(['long', 'short']).default('long'),
    // A need type is underfunded when the donations earmarked for it are
    // below this share of what was spent on it (plan: 0.5 = half).
    MALAZ_FUNDING_SHORTAGE_THRESHOLD: z.coerce
      .number()
      .gt(0)
      .max(1)
      .default(0.5),
    MALAZ_IDEMPOTENCY_HMAC_SECRET: optionalStrongHmacSecretSchema,
    MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION: optionalKeyVersionSchema,
    MALAZ_TRACKING_DERIVATION_HMAC_SECRET: optionalStrongHmacSecretSchema,
    MALAZ_TRACKING_DERIVATION_KEY_VERSION: optionalKeyVersionSchema,
    MALAZ_IMPORT_TRACKING_HMAC_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .refine((value) => Buffer.byteLength(value, 'utf8') >= 32, {
          message: 'must contain at least 32 bytes',
        })
        .optional(),
    ),
  })
  .superRefine((value, context) => {
    if (value.AI_PROVIDER === 'remote') {
      const issue = value.AI_REMOTE_BASE_URL
        ? remoteBaseUrlIssue(value.AI_REMOTE_BASE_URL)
        : 'is required when AI_PROVIDER=remote';
      if (issue)
        context.addIssue({
          code: 'custom',
          path: ['AI_REMOTE_BASE_URL'],
          message: issue,
        });
      if (value.NODE_ENV === 'production' && !value.AI_REMOTE_API_KEY)
        context.addIssue({
          code: 'custom',
          path: ['AI_REMOTE_API_KEY'],
          message: 'is required when AI_PROVIDER=remote in production',
        });
    }
    if (value.CONVERSATION_AI_PROVIDER === 'remote') {
      const issue = value.CONVERSATION_AI_REMOTE_BASE_URL
        ? remoteBaseUrlIssue(value.CONVERSATION_AI_REMOTE_BASE_URL)
        : 'is required when CONVERSATION_AI_PROVIDER=remote';
      if (issue)
        context.addIssue({
          code: 'custom',
          path: ['CONVERSATION_AI_REMOTE_BASE_URL'],
          message: issue,
        });
      if (
        value.NODE_ENV === 'production' &&
        !value.CONVERSATION_AI_REMOTE_API_KEY
      )
        context.addIssue({
          code: 'custom',
          path: ['CONVERSATION_AI_REMOTE_API_KEY'],
          message:
            'is required when CONVERSATION_AI_PROVIDER=remote in production',
        });
    }
    if (value.MALAZ_PREVIEW_MODE === '1') {
      const issue = previewDatabaseIssue(
        value.DATABASE_URL,
        protectedDatabasesFrom(value.MALAZ_PROTECTED_DATABASES),
      );
      if (issue)
        context.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: issue,
        });
    }
    // Development may run without keys (submissions then return 503);
    // production must fail at startup instead of at the first request.
    if (value.NODE_ENV !== 'production') return;
    for (const field of productionRequired)
      if (value[field] === undefined)
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'is required in production',
        });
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
