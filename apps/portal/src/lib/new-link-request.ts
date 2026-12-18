import { authFailure, browserOffline } from "./auth-answer";
import type { AuthFeedback } from "./auth-answer";
import { NEW_LINK_ANSWER } from "./login-link";

/** Said under "Send me a new link" when the address field is empty (a field error on the address, not a notice). */
export const EMAIL_FIRST = "Enter your email first.";
const SERVER = { text: "We couldn’t send a new link. Try again." };

/**
 * "Send me a new link" (plan 0109, Gap 3, J5): posts the address to /api/auth/new-link and says what happened. The server's one public answer is the same for every address and every refusal reason,
 * so a successful call is always `NEW_LINK_ANSWER`; only a throttle (429), a failed call or no connection says anything else.
 */
export async function requestNewLink(email: string): Promise<AuthFeedback<"newLink">> {
  if (browserOffline()) return authFailure("newLink", "offline", SERVER);
  try {
    const response = await fetch("/api/auth/new-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
    return response.ok ? { at: "newLink", tone: "info", text: NEW_LINK_ANSWER } : authFailure("newLink", response, SERVER);
  } catch { return authFailure("newLink", "offline", SERVER); }
}
