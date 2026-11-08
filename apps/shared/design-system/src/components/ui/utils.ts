import { clsx, type ClassValue } from "clsx";

/**
 * shadcn/ui's `cn`. The design system has no Tailwind, so there is no `tailwind-merge` step: classes are joined as given, and no classes means no `class` attribute.
 * The files in this folder are shadcn/ui (new-york-v4) components with the same Radix wiring and props;
 * their Tailwind class strings and `data-slot` attributes are left out: the look comes from the design system's stylesheets, and the markup stays the same as before.
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs) || undefined;
}
