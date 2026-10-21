import tseslint from "typescript-eslint";
export default [
  { ignores: [".next/**", ".open-next/**", "node_modules/**"] },
  ...tseslint.configs.recommended,
  { files: ["**/*.{ts,tsx,mts}"], rules: {} }
];
