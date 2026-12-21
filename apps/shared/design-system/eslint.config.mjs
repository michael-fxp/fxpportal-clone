import tseslint from "typescript-eslint";
import { noNativeDialogs } from "./eslint/no-native-dialogs.mjs";

/** Issue #691: the design system's one lint rule so far is the ban on the browser's dialogs; the type check (`tsc`) covers the rest. */
export default [
  { ignores: ["node_modules/**", "preview/**"] },
  { files: ["**/*.{ts,tsx,mts}"], languageOptions: { parser: tseslint.parser }, ...noNativeDialogs },
];
