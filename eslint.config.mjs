import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { STRICT_BUTTON_DIRECTORIES } from "./scripts/audit-native-buttons.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: STRICT_BUTTON_DIRECTORIES.map((directory) => `${directory}/**/*.tsx`),
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='button']",
          message: "请改用 app/components/ui/Button 或 app/components/ui/CardButton。",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    ".sites-package-*/**",
    "next-env.d.ts",
    "worker-configuration.d.ts",
    // Scratch space: throwaway builds, vendored packages and one-off scripts.
    // Linting it pulled in bundled third-party code (tens of thousands of findings).
    ".tmp/**",
    ".wrangler/**",
    // Build output nested anywhere, not just at the repo root.
    "**/dist/**",
    // Checked-in prototype bundles: generated output, not source.
    "docs/prototypes/**/build/**",
  ]),
]);

export default eslintConfig;
