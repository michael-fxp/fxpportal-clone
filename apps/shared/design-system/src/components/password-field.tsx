"use client";
import { useId, useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { AuthFieldRow } from "./auth";
import { IconButton } from "./button";
import { Icon } from "./icons";
import { cx } from "./utils";
import { Toggle } from "./ui/toggle";

/**
 * Labelled password input with a show/hide button. `defaultVisible` starts it showing the text. `copyable` adds a copy button
 * (the clipboard, then a tick for 1.5 s), for read-only values such as a default password shown to an admin. `aside` is a link at the other end of the label ("Forgot password?"). `error` shows under
 * the field and is tied to it (`aria-invalid`, `aria-describedby`).
 */
export function PasswordField({ label = "Password", id, defaultVisible = false, copyable = false, aside, error, className, "aria-describedby": describedBy, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label?: string; defaultVisible?: boolean; copyable?: boolean; aside?: ReactNode; error?: string }) {
  const [visible, setVisible] = useState(defaultVisible), [copied, setCopied] = useState(false);
  const generated = "fxp-" + useId().replaceAll(":", ""), inputId = id ?? generated, errorId = inputId + "-error";
  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    const input = event.currentTarget.closest(".auth-password")?.querySelector("input");
    if (!input) return;
    try { await navigator.clipboard.writeText(input.value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked: the text is still visible to copy by hand */ }
  }
  return (
    <div className={cx("wizard-field", "auth-password", copyable && "auth-password--copy", className)}>
      <AuthFieldRow label={label} htmlFor={inputId} aside={aside} />
      <div className="auth-password__control">
        <input id={inputId} type={visible ? "text" : "password"} autoComplete="current-password" aria-invalid={error ? true : undefined} aria-describedby={[describedBy, error ? errorId : ""].filter(Boolean).join(" ") || undefined} {...props} />
        {copyable && <IconButton className="auth-password-copy" aria-label={copied ? "Copied" : "Copy password"} onClick={copy}><Icon name={copied ? "check" : "copy"} size={19} /></IconButton>}
        <Toggle asChild pressed={visible} onPressedChange={setVisible}>
          <IconButton className="auth-password-toggle" aria-label="Show password"><Icon name={visible ? "eye-off" : "eye"} size={19} /></IconButton>
        </Toggle>
      </div>
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    </div>
  );
}
