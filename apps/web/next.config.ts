import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@baton/core"],
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
};

export default config;
