// @ts-check
import convexPlugin from "@convex-dev/eslint-plugin";
import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import { configs as tseslint } from "typescript-eslint";

export default defineConfig(
  { ignores: ["convex/_generated/**", "node_modules/**", "eslint.config.mjs"] },
  eslint.configs.recommended,
  tseslint.strictTypeChecked,
  tseslint.stylisticTypeChecked,
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  ...convexPlugin.configs.recommended,
  {
    files: ["convex/**/*.ts"],
    rules: { "@convex-dev/import-wrong-runtime": "error" },
  },
  {
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/no-deprecated": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
    },
  },
);
