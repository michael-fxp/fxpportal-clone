import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist/**", "out/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  { files: ["**/*.{ts,mts}"], rules: {} },
];
