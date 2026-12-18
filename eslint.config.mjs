import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["src/domain/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          regex: "^(?:node:|(?:react|next|pg|server-only)(?:/|$))",
          message: "Domain rules must not depend on UI or server packages. Move the import to the calling layer and pass plain values into the domain.",
        }],
      }],
    },
  },
  globalIgnores([".next/**", "next-env.d.ts", "python-workers/**"]),
]);
