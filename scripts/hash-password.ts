/**
 * Prints a password hash for ADMIN_PASSWORD_HASH.
 *
 *   npm run staff:password -- "your-chosen-password"
 *
 * The plaintext is never written to disk and no credential is generated
 * silently — you choose the password, this only hashes it.
 */
import { hashPassword } from '../src/server/auth/password.ts';

const password = process.argv[2];

if (!password) {
  console.error('Usage: npm run staff:password -- "your-chosen-password"');
  process.exit(1);
}

const hash = await hashPassword(password);
console.log('\nAdd this line to .env.local (keep the quotes):\n');
console.log(`ADMIN_PASSWORD_HASH="${hash}"\n`);
