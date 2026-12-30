import { useCallback, useEffect, useState } from "react";
import { generatePassword } from "@/lib/generated-password";
import type { GeneratedPassword } from "@/lib/generated-password";

/**
 * The password of the Invite user form and the Reset password modal (issue #900): made in the admin's browser when the form opens, and again by `regenerate`. It is "" until then,
 * so a page rendered on the server (/users/new) holds no password. `field` is what both forms give `PasswordField`: read-only, masked until the admin presses Show password, with Copy and the one helper line.
 */
export function useGeneratedPassword() {
  const [password, setPassword] = useState<GeneratedPassword | "">("");
  const regenerate = useCallback(() => setPassword(generatePassword()), []);
  useEffect(regenerate, [regenerate]);
  const field = {
    label: "Password", value: password, readOnly: true, copyable: true, autoComplete: "off",
    help: "Give this password to the user. They choose their own at first sign-in. You cannot see it again after you close this window.",
  } as const;
  return { password, regenerate, field };
}
