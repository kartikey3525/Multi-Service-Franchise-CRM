import { z } from 'zod';

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SUPPORT_TICKETS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SUPPORT_EMAIL_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_SUBMISSION_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_ASSIGNMENT_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_PROCESSING_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_INVOICES_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_REFUNDS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    COMMISSIONS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    PAYOUT_REQUESTS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    PAYOUT_BATCHES_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ORDER_EMAIL_NOTIFICATIONS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    CRM_CUSTOMER_REMINDER_EMAIL_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    CRM_RECURRING_SERVICES_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    CUSTOMER_STATUS_LINKS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    CUSTOMER_STATUS_LINK_TTL_SECONDS: z.coerce.number().int().min(300).max(604_800).default(86_400),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .url()
      .default('mongodb://localhost:27017/franchise_crm?replicaSet=rs0'),
    AUDIT_DATABASE_URL: z.string().url().optional(),
    REDIS_URL: z.string().url().default('redis://localhost:6379'),
    APP_BASE_URL: z.string().url().default('http://localhost:8080'),
    ADMIN_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(1_800),
    PARTNER_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(86_400),
    AUTH_LOCKOUT_ATTEMPTS: z.coerce.number().int().positive().default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
    FIELD_ENCRYPTION_KEY: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/u)
      .default('0000000000000000000000000000000000000000000000000000000000000000'),
    SMTP_URL: z.string().default('smtp://localhost:1025'),
    MAIL_FROM: z.string().email().default('crm@example.test'),
    S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
    S3_INTERNAL_ENDPOINT: z.string().url().default('http://localhost:9000'),
    S3_ACCESS_KEY: z.string().min(1).default('local-dev-minio'),
    S3_SECRET_KEY: z.string().min(1).default('local-only-minio-secret'),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET_KYC: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u)
      .default('kyc'),
    ADMIN_BOOTSTRAP_EMAIL: z.string().email().optional(),
    ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).optional(),
  })
  .superRefine((config, context) => {
    if (Boolean(config.ADMIN_BOOTSTRAP_EMAIL) !== Boolean(config.ADMIN_BOOTSTRAP_PASSWORD)) {
      context.addIssue({
        code: 'custom',
        message: 'Both bootstrap admin email and password must be set together',
      });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse(environment);
  if (!result.success) {
    throw new Error(`Invalid environment configuration: ${z.treeifyError(result.error)}`);
  }
  return result.data;
}
