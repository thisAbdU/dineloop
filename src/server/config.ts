import { z } from 'zod';

if (typeof window !== 'undefined') {
  throw new Error('src/server/config.ts was imported from the browser bundle.');
}

const trimmedOptional = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

const schema = z.object({
  DATABASE_URL: z.string().trim().min(1),
  DATABASE_AUTH_TOKEN: trimmedOptional,
  APP_BASE_URL: z.url(),
  APP_TIMEZONE: z.string().trim().min(1),
  SESSION_SECRET: z.string().trim().min(32, 'must be at least 32 characters'),
  ADMIN_PASSWORD_HASH: z.string().trim().min(1),
  DEMO_MODE: z.enum(['demo', 'live']).default('demo'),
  LIVE_SENDING_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  GEMINI_API_KEY: trimmedOptional,
  GEMINI_MODEL: z.string().trim().default('gemini-4-hydrogen'),
  RESEND_API_KEY: trimmedOptional,
  RESEND_SENDER_EMAIL: trimmedOptional,
  RESEND_SEGMENT_ID: trimmedOptional,
  LIVE_TEST_EMAIL: trimmedOptional,
  GOOGLE_APPLICATION_CREDENTIALS: trimmedOptional,
  /** The same key document inline, for a host with no filesystem to read it from. */
  GOOGLE_SERVICE_ACCOUNT_JSON: trimmedOptional,
  GOOGLE_SHEET_ID: trimmedOptional,
  AGENT_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(86_400).default(60),
})
  // A remote libSQL database is always authenticated. Catching this here turns
  // a confusing runtime auth failure into one named missing variable.
  .refine(
    (value) =>
      !(value.DATABASE_URL.startsWith('libsql:') || value.DATABASE_URL.startsWith('https:')) ||
      Boolean(value.DATABASE_AUTH_TOKEN),
    { path: ['DATABASE_AUTH_TOKEN'], message: 'is required when DATABASE_URL is a remote libsql: URL' },
  );

export type Config = z.infer<typeof schema> & {
  /** True only when the operator has enabled live mode AND the master switch is on. */
  liveSendingAllowed: boolean;
};

let cached: Config | undefined;

/**
 * Validates process.env once. Throws listing the names of missing or invalid
 * variables — never their values.
 */
export function getConfig(): Config {
  if (cached) return cached;

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .sort();
    throw new Error(
      `Invalid environment configuration. Fix these in .env.local (see .env.example):\n  ${problems.join('\n  ')}`,
    );
  }

  const value = parsed.data;
  cached = {
    ...value,
    liveSendingAllowed: value.DEMO_MODE === 'live' && value.LIVE_SENDING_ENABLED,
  };
  return cached;
}

/** Test helper: forget the memoised config after mutating process.env. */
export function resetConfigCache(): void {
  cached = undefined;
}

export type ProviderReadiness = 'NOT_CONFIGURED' | 'CONFIGURED';

/**
 * Reports only whether the credentials needed for a provider are *present*.
 * Presence is not connectivity: the UI must not claim "Connected" from this.
 */
export function providerReadiness(config = getConfig()): Record<'gemini' | 'resend' | 'sheets', ProviderReadiness> {
  return {
    gemini: config.GEMINI_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
    resend:
      config.RESEND_API_KEY && config.RESEND_SENDER_EMAIL && config.RESEND_SEGMENT_ID && config.LIVE_TEST_EMAIL
        ? 'CONFIGURED'
        : 'NOT_CONFIGURED',
    sheets:
      (config.GOOGLE_APPLICATION_CREDENTIALS || config.GOOGLE_SERVICE_ACCOUNT_JSON) && config.GOOGLE_SHEET_ID
        ? 'CONFIGURED'
        : 'NOT_CONFIGURED',
  };
}
