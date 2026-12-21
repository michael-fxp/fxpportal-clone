/**
 * Issue #691: the browser's `confirm`, `alert` and `prompt` are not drawn by the design system, ignore the theme, block the page and cannot be tested in a DOM. The lint fails on one,
 * as a global (`confirm("…")`) or as a property of the window (`window.confirm("…")`, `globalThis.alert("…")`), and names what to use. Spread it into a flat config block that has a
 * TypeScript parser. A local that is named `confirm` is not the browser's and is not flagged; that is why `useConfirm`'s result is named `askConfirm`.
 */
const INSTEAD = {
  confirm: "ask with `useConfirm()` from @fxp/design-system (issue #691)",
  alert: "show the message in an `Alert` or with `useToast()` from @fxp/design-system (issue #691)",
  prompt: "ask in a `PromptModal` or a `ReasonModal` from @fxp/design-system (issue #691)",
};
const message = name => `The browser's ${name} is banned: ${INSTEAD[name]}.`;
const NAMES = Object.keys(INSTEAD);

export const noNativeDialogs = {
  rules: {
    "no-restricted-globals": ["error", ...NAMES.map(name => ({ name, message: message(name) }))],
    "no-restricted-properties": ["error", ...["window", "globalThis", "self"].flatMap(object => NAMES.map(property => ({ object, property, message: message(property) })))],
  },
};
