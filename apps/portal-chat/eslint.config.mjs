import tseslint from "typescript-eslint";
export default [
  { ignores: [".wrangler/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  { files: ["**/*.{ts,mts}"], rules: {} }
];
