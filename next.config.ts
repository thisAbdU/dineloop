import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // better-sqlite3 is a native module: keep it external to the server bundle.
  serverExternalPackages: ['better-sqlite3', '@prisma/adapter-better-sqlite3'],
  poweredByHeader: false,
  // The dev-tools badge is pinned bottom-left, directly over the workspace
  // sidebar's footer — it covers the sign-out control and photobombs
  // screenshots. Dev-only chrome should not sit on top of the app's own UI.
  devIndicators: false,
};

export default nextConfig;
