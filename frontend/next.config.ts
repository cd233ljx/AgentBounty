// Modified by AgentBounty contributors from Souq (6bf174a).
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow visual QA builds without replacing a running local preview's output.
  distDir: process.env.AGENTBOUNTY_BUILD_DIR || ".next",
};

export default nextConfig;
