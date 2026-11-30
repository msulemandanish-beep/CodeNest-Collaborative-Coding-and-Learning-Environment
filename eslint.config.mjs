import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

const unused = ["error", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_" }];
const empty = ["error", { allowEmptyCatch: true }];
const workerd = { WebSocketPair: "readonly", WebSocketRequestResponsePair: "readonly" };

export default [
  {
    ignores: [
      "node_modules/",
      "client/dist/",
      "client/public/python/",
      ".wrangler/",
      "test-results/",
      "playwright-report/",
    ],
  },
  js.configs.recommended,
  {
    // Worker, shared modules, scripts and tests run on Node or workerd.
    files: [
      "edge/**/*.mjs",
      "shared/**/*.mjs",
      "scripts/**/*.mjs",
      "tests/**/*.mjs",
      "*.config.{js,mjs}",
      "client/*.config.js",
    ],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.node, ...globals.serviceworker, ...workerd },
    },
    rules: { "no-unused-vars": unused, "no-empty": empty },
  },
  {
    // Browser application.
    files: ["client/src/**/*.{js,jsx}"],
    plugins: { react, "react-hooks": reactHooks },
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    rules: {
      "no-unused-vars": unused,
      "no-empty": empty,
      "react/jsx-uses-vars": "error",
      "react/jsx-uses-react": "off",
      "react-hooks/rules-of-hooks": "error",
    },
  },
  {
    // Code that is serialised into an isolated worker must stay self-contained.
    files: ["client/src/ai/ai-worker.js", "client/src/python/python-worker.js"],
    languageOptions: { globals: { ...globals.worker } },
  },
  {
    // Playwright specs run page.evaluate callbacks in the browser.
    files: ["tests/e2e/**/*.mjs", "tests/browser-runner.mjs", "scripts/validate-runner.mjs"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
];
