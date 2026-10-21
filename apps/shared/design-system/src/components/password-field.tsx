"use client";
import { useState } from "react";
import type { InputHTMLAttributes } from "react";
import { IconButton } from "./button";
import { FormField, Input } from "./field";

/** Labelled password input with a show/hide button. */
export function PasswordField({ label = "Password", id, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password">
      <FormField label={label}>
        <Input id={id} type={visible ? "text" : "password"} autoComplete="current-password" {...props} />
      </FormField>
      <IconButton className="auth-password-toggle" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{visible && <path d="m3 3 18 18" />}</svg>
      </IconButton>
    </div>
  );
}
