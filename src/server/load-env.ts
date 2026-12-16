/**
 * Next.js loads .env.local itself. Standalone entry points (prisma CLI, seed,
 * worker, vitest) do not, so they call this first.
 *
 * Variables already present in the environment win, matching dotenv's rule:
 * `DATABASE_URL=... npm run db:seed` must point at the database you named, not
 * silently fall back to the one in .env.local.
 */
export function loadLocalEnv(): void {
  const preset = { ...process.env };

  for (const file of ['.env.local', '.env']) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Absent file is normal; config validation reports what is actually missing.
    }
  }

  for (const [key, value] of Object.entries(preset)) {
    if (value !== undefined) process.env[key] = value;
  }
}
