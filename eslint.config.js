// ESLint for OmniTeX.
// Enforces the core hygiene rules from the build brief:
//   - no DOM globals under src/core (R8.3.11, E14)
//   - no Math.random / Date.now in render & export paths (R8.11.2, P6)
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const DOM_GLOBALS = ["document", "window", "DOMParser", "XMLHttpRequest", "fetch", "localStorage", "navigator", "OffscreenCanvas"];

export default tseslint.config(
  {
    ignores: ["dist/**", "node_modules/**", "build/**", "examples/**", "**/*.js", "**/*.json"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tsconfig.test.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unnecessary-condition": "off",
      "@typescript-eslint/restrict-template-expressions": "off",
      "@typescript-eslint/no-use-before-define": ["error", { functions: false, classes: false, variables: true }],
      "@typescript-eslint/consistent-type-imports": "error",
      // citation payloads are untrusted shapes; the parsers validate them with
      // guarded JSON + caps (R8.4.2), so the unsafe-* rules only add noise here
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": "off",
      eqeqeq: ["error", "always"],
    },
  },
  {
    files: ["src/core/**/*.ts"],
    rules: {
      // R8.3.11: core is DOM-free so it can run in a Worker and headless CLI.
      "no-restricted-globals": [
        "error",
        ...DOM_GLOBALS.map((g) => ({
          name: g,
          message: `core is DOM-free (R8.3.11/E14): ${g} is banned under src/core`,
        })),
      ],
      // P6: core must be deterministic — no wall clock, no randomness.
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "core must be deterministic (P6): use a seeded PRNG if needed" },
        { object: "Date", property: "now", message: "core must be deterministic (P6): timestamps come from export options" },
        { object: "performance", property: "now", message: "core must be deterministic (P6)" },
      ],
    },
  },
  {
    files: ["src/core/render/**", "src/export/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "render/export must be byte-identical for the same input (R8.11.2)" },
        { object: "Date", property: "now", message: "render/export must be byte-identical for the same input (R8.11.2)" },
      ],
    },
  },
);
