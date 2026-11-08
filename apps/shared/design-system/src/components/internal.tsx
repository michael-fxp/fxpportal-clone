"use client";
import { Icon } from "./icons";

export { cx, normalizeOptions } from "./utils";
export type { Option, NormalizedOption } from "./utils";

/** Chevron used by the dropdown triggers. */
export function Chevron({ className }: { className: string }) {
  return <Icon name="chevron" className={className} />;
}
