// Modified by AgentBounty contributors from Souq (6bf174a).
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-design/**",
    ".next-interactive/**",
    ".next-oi/**",
    ".next-oi-final/**",
    ".next-google/**",
    ".next-demo/**",
    ".next-feedback/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
