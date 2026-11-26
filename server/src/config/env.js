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

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: databaseUrlSchema,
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
