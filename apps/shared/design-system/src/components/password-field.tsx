"use client";
import { useState } from "react";
import type { InputHTMLAttributes } from "react";
import { IconButton } from "./button";
import { FormField, Input } from "./field";
import { Icon } from "./icons";
import { cx } from "./utils";
import { Toggle } from "./ui/toggle";

/**
 * Labelled password input with a show/hide button. `defaultVisible` starts it showing the text. `copyable` adds a copy button
 * (the clipboard, then a tick for 1.5 s), for read-only values such as a default password shown to an admin.
 */
export function PasswordField({ label = "Password", id, defaultVisible = false, copyable = false, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label?: string; defaultVisible?: boolean; copyable?: boolean }) {
  const [visible, setVisible] = useState(defaultVisible), [copied, setCopied] = useState(false);
  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    const input = event.currentTarget.closest(".auth-password")?.querySelector("input");
    if (!input) return;
    try { await navigator.clipboard.writeText(input.value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked: the text is still visible to copy by hand */ }
  }
  return (
    <div className={cx("auth-password", copyable && "auth-password--copy")}>
      <FormField label={label}>
        <Input id={id} type={visible ? "text" : "password"} autoComplete="current-password" {...props} />
      </FormField>
      {copyable && <IconButton className="auth-password-copy" aria-label={copied ? "Copied" : "Copy password"} onClick={copy}><Icon name={copied ? "check" : "copy"} size={19} /></IconButton>}
      <Toggle asChild pressed={visible} onPressedChange={setVisible}>
        <IconButton className="auth-password-toggle" aria-label="Show password"><Icon name={visible ? "eye-off" : "eye"} size={19} /></IconButton>
      </Toggle>
    </div>
  );
}
