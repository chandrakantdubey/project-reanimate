import type { NextConfig } from "next";
import { existsSync } from "fs";
import { resolve } from "path";

// Load the repo-root .env (server-side only). Shell variables still take precedence.
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // The app uses no next/image; turning the optimiser off removes the sharp/libvips path
  images: { unoptimized: true },
  poweredByHeader: false,
  // Caddy compresses in front of us; Next's own gzip would buffer the incident event stream
  compress: false,
  // No NEXT_PUBLIC secrets: the browser calls /api/reanimate/*, which adds the
  // bearer token on the server (see src/app/api/reanimate/[...path]/route.ts).
};

export default nextConfig;
