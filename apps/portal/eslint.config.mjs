import tseslint from "typescript-eslint";

/** Issue #627: Effect 4 is server only. Only these folders may import it; a client component that did would put it in the browser bundle. */
const EFFECT_ALLOWED = ["src/server/**", "src/app/api/**", "tests/**"];
const NO_EFFECT = {
  paths: [{ name: "effect", message: "Effect is server only. Import it under src/server/, src/app/api/ or tests/ (AGENTS.md, Effect 4)." }],
  patterns: [{ group: ["effect/*"], message: "Effect is server only. Import it under src/server/, src/app/api/ or tests/ (AGENTS.md, Effect 4)." }],
};

export default [
  { ignores: [".next/**", ".open-next/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  { files: ["**/*.{ts,tsx,mts}"], rules: {} },
  { files: ["**/*.{ts,tsx,mts}"], ignores: EFFECT_ALLOWED, rules: { "no-restricted-imports": ["error", NO_EFFECT] } },
];
