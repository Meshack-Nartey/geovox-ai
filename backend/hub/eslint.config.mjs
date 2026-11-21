import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", "data/**", "certificates/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // caught errors are often intentionally ignored (best-effort I/O)
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "no-empty": ["error", { allowEmptyCatch: true }],
      // control characters are stripped on purpose when sanitising client input
      "no-control-regex": "off",
    },
  },
);
