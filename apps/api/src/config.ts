/** All configuration comes from env vars (12-factor), validated once at boot. */
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const ConfigSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().default(4100),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TRUST_PROXY: bool.default(false),
    PUBLIC_BASE_URL: z.string().default('http://localhost:4100'),

    DATABASE_URL: z.string().min(1),
    DATABASE_POOL_MAX: z.coerce.number().int().default(10),
    MIGRATE_ON_START: bool.default(false),
    VALKEY_URL: z.string().optional(),

    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: bool.default(true),
    S3_BUCKET_PUBLIC: z.string().default('bonplan-public'),
    S3_BUCKET_PRIVATE: z.string().default('bonplan-private'),
    S3_AUTO_CREATE_BUCKETS: bool.default(false),
    PUBLIC_ASSET_BASE_URL: z.string().min(1),

    APP_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, '32 bytes, base64-encoded'),
    IP_HASH_SALT: z.string().min(16),
    SESSION_TTL_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 30)
      .default(12),
    COOKIE_SECURE: bool.default(true),
    /**
     * When true, super admins must enrol TOTP before using the admin. Off by default: 2FA is
     * optional, and any user who enables it is asked for a code at every sign-in.
     */
    ADMIN_TOTP_REQUIRED: bool.default(false),

    JOBS_ENABLED: bool.default(true),
    ADMIN_DIST_DIR: z.string().optional(),

    UPLOAD_MAX_IMAGE_MB: z.coerce.number().default(5),
    UPLOAD_MAX_DOCUMENT_MB: z.coerce.number().default(10),

    /** clamd over TCP. Required in production: ingested files are scanned before they are stored. */
    CLAMAV_HOST: z.string().optional(),
    CLAMAV_PORT: z.coerce.number().int().default(3310),

    /** DeepL key for the editors' machine translation (a Free key ends with ":fx"). Unset = no button. */
    DEEPL_API_KEY: z.string().optional(),
    /** Override DeepL's address (tests); otherwise chosen from the key. */
    DEEPL_API_URL: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV === 'production' && !c.VALKEY_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['VALKEY_URL'],
        message: 'required in production (rate limits must survive restarts and replicas)',
      });
    }
    if (c.NODE_ENV === 'production' && !c.CLAMAV_HOST) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLAMAV_HOST'],
        message: 'required in production (uploads from outside the central team must be scanned)',
      });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
