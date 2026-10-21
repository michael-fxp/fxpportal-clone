"use client";
import { useState } from "react";
import { Alert, Button, FormField, Input, IconButton } from "@fxp/design-system";

export function LoginForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      if (!res.ok) {
        setError("We couldn’t sign you in. Check your email and password and try again.");
        setLoading(false);
        return;
      }
      location.assign("/users");
    } catch {
      setError("Unable to connect. Please try again.");
      setLoading(false);
    }
  }
  return (
    <form className="hub-login-form" aria-labelledby="login-title" onSubmit={submit}>
      <FormField label="Email address">
        <Input name="email" type="email" required autoComplete="username" disabled={loading} />
      </FormField>
      <div className="hub-password-field">
        <FormField label="Password">
          <Input name="password" type={showPassword ? "text" : "password"} required autoComplete="current-password" disabled={loading} />
        </FormField>
        <IconButton className="hub-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{showPassword && <path d="m3 3 18 18" />}</svg>
        </IconButton>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <Button disabled={loading}>{loading ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
