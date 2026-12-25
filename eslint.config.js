import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// A name's possessive depends on its last letter ("Chris’", "Ada’s"), so it comes from possessive()
// in core/format, never from a template that appends ’s.
const possessive = "Form a name’s possessive with possessive() from @rabbit-ears/core/format.";
const naivePossessives = [
  "TemplateElement[value.raw=/^[’']s\\b/]",
  "JSXExpressionContainer + JSXText[value=/^\\s*[’']s\\b/]",
  "BinaryExpression[operator='+'][right.value=/^[’']s\\b/]",
].map((selector) => ({ selector, message: possessive }));

export default tseslint.config(
  { ignores: ["build", "node_modules", "test-results", "playwright-report"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["src/**/*.{ts,tsx}", "e2e/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...naivePossessives] },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
