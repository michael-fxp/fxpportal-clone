"use client";
import { useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "./button";
import type { ButtonVariant } from "./button";
import type { IconName } from "./icons";

/**
 * Issue #700: a button that opens the file picker, for a row that has no room for a dropzone (a Deliverables row's Choose file and Replace). The chosen file is checked by `validate`
 * (it returns the reason in words, or ""): a refused file goes to `onReject` and nothing else happens, an accepted one to `onFile`. One file at a time; the same file can be chosen again.
 */
export function FileButton({ children = "Choose file", accept, icon = "upload", variant = "secondary", disabled, validate, onFile, onReject, "aria-label": label }: {
  children?: ReactNode; accept: string; icon?: IconName; variant?: ButtonVariant; disabled?: boolean;
  validate?: (file: File) => string; onFile: (file: File) => void; onReject?: (message: string) => void; "aria-label"?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true" disabled={disabled}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const problem = validate?.(file) ?? "";
          if (problem) onReject?.(problem); else onFile(file);
        }} />
      <Button type="button" size="small" variant={variant} icon={icon} disabled={disabled} aria-label={label} onClick={() => input.current?.click()}>{children}</Button>
    </>
  );
}
