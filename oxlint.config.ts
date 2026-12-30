import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  // The preset turns oxlint's defaults off; this repo already relied on them,
  // most of all for accessibility.
  categories: { correctness: "error" },
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    "**/dist/**",
    "markdown-renderer/**",
  ],
  rules: {
    // Solid assigns `let ref!: T` bindings through `ref={ref}` at compile time.
    "no-unassigned-vars": "off",
    // Off in the preset itself from 0.4.0.
    "no-console": "off",

    // DOM code narrows event targets and nodes with `instanceof`.
    "@nkzw/no-instanceof": "off",
    // StyleX is documented and compiled as `import * as stylex`; Monaco's types
    // are a namespace.
    "import/no-namespace": [
      "error",
      { ignore: ["@stylexjs/stylex", "monaco-editor"] },
    ],

    // These model React's hooks, rendering and DOM props; Solid's components
    // run once, mutate refs freely and take native attributes like `class`.
    "@nkzw/require-use-effect-arguments": "off",
    "react/exhaustive-deps": "off",
    "react/immutability": "off",
    "react/jsx-key": "off",
    "react/no-unknown-property": "off",
    "react/purity": "off",
    "react/refs": "off",
    "react/rules-of-hooks": "off",
  },
  overrides: [
    {
      files: ["**/*.cjs"],
      rules: { "typescript/no-require-imports": "off" },
    },
  ],
});
