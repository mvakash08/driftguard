import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // unpdf ships a serverless build of pdf.js; keep it out of the client bundle.
  serverExternalPackages: ["unpdf"],
  poweredByHeader: false,
  // Lets a production build run next to `next dev` (NEXT_DIST_DIR=.next-build npm run build).
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
