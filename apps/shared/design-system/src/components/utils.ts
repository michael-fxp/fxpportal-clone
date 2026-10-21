/** Pure helpers. No hooks, so server components can import them. */
export type Option = string | { value: string; label: string; disabled?: boolean };
export type NormalizedOption = { value: string; label: string; disabled?: boolean };

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export const normalizeOptions = (options: readonly Option[]): NormalizedOption[] =>
  options.map(option => (typeof option === "string" ? { value: option, label: option } : { ...option, value: String(option.value) }));
