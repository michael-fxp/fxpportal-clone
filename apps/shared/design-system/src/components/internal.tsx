"use client";
import { Icon } from "./icons";

export { cx, normalizeOptions } from "./utils";
export type { Option, NormalizedOption } from "./utils";

/** Chevron used by the dropdown triggers. */
export function Chevron({ className }: { className: string }) {
  return <Icon name="chevron" className={className} />;
}

/** RangeSlider: the range after moving one thumb to `next`, kept inside min..max and never past the other thumb. */
export function placeThumb(value: readonly [number, number], thumb: 0 | 1, next: number, min: number, max: number): [number, number] {
  const clamped = Math.min(max, Math.max(min, next));
  return thumb === 0 ? [Math.min(clamped, value[1]), value[1]] : [value[0], Math.max(clamped, value[0])];
}

/** RangeSlider: Radix reports both values sorted; the moved one is whichever is not the other thumb's current value. */
export function movedThumbValue(next: readonly number[], value: readonly [number, number], thumb: 0 | 1) {
  const other = value[thumb === 0 ? 1 : 0];
  return next[0] === other ? next[1] : next[0];
}
