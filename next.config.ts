import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (see Dockerfile)
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
