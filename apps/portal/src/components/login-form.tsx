"use client";
import { useEffect, useState } from "react";
import { Alert, AuthForm, AuthFormLinks, Button, FormField, Input, PasswordField } from "@fxp/design-system";
import { clearFootageDraft } from "@/lib/footage-draft";
import { NEW_LINK_LABEL, NewLinkForm } from "./new-link-form";

export function LoginForm() {
  // The tab may change hands here: a footage draft from the last account never reaches the next (lib/footage-draft).
  useEffect(() => clearFootageDraft(), []);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Plan 0109, Gap 3: "Send me a new link" beside "Forgot password?" opens its own small form under the sign-in form.
  const [newLink, setNewLink] = useState(false);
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
        setError("Check your email and password and try again.");
        setLoading(false);
        return;
      }
      location.assign("/");
    } catch {
      setError("Unable to connect. Please try again.");
      setLoading(false);
    }
  }
  return (
    <>
    <AuthForm aria-labelledby="auth-title" onSubmit={submit}>
      <FormField label="Email address">
        <Input name="email" type="email" required autoComplete="username" disabled={loading} />
      </FormField>
      <PasswordField name="password" required disabled={loading} />
      {error && <Alert tone="error" title="Couldn’t sign you in">{error}</Alert>}
      <Button disabled={loading}>{loading ? "Signing in…" : "Sign in"}</Button>
      <AuthFormLinks><a href="/reset-password">Forgot password?</a><Button type="button" variant="clear" aria-expanded={newLink} onClick={() => setNewLink(true)}>{NEW_LINK_LABEL}</Button></AuthFormLinks>
    </AuthForm>
    {newLink && <NewLinkForm />}
    </>
  );
}
