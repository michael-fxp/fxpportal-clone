"use client";
import { useState } from "react";
import type { InputHTMLAttributes } from "react";
import { IconButton } from "./button";
import { FormField, Input } from "./field";
import { Icon } from "./icons";

/** Labelled password input with a show/hide button. */
export function PasswordField({ label = "Password", id, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password">
      <FormField label={label}>
        <Input id={id} type={visible ? "text" : "password"} autoComplete="current-password" {...props} />
      </FormField>
      <IconButton className="auth-password-toggle" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? "eye-off" : "eye"} size={19} />
      </IconButton>
    </div>
  );
}
