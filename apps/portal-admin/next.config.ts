import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["better-auth"],
  allowedDevOrigins: ["127.0.0.1"],
};

export default config;
