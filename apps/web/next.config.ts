import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    typedRoutes: false,
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env["NEXT_PUBLIC_API_URL"] ?? "http://localhost:3001",
    NEXT_PUBLIC_API_SECRET: process.env["NEXT_PUBLIC_API_SECRET"] ?? "",
  },
};

export default nextConfig;
