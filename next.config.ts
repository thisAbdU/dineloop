import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Both database drivers load native bindings: keep them external to the
  // server bundle. better-sqlite3 serves local file databases, libSQL the
  // remote (Turso) one a deployment uses.
  serverExternalPackages: [
    'better-sqlite3',
    '@prisma/adapter-better-sqlite3',
    '@libsql/client',
    '@prisma/adapter-libsql',
  ],
  poweredByHeader: false,
  // The dev-tools badge is pinned bottom-left, directly over the workspace
  // sidebar's footer — it covers the sign-out control and photobombs
  // screenshots. Dev-only chrome should not sit on top of the app's own UI.
  devIndicators: false,
};

export default nextConfig;
