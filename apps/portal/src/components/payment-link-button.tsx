"use client";
import { Fragment, useState, type ReactNode } from "react";
import { Alert, Button, ButtonGroupItem, PaymentLinkDialog } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { validatePaymentUrl } from "@/lib/payment-link";

/**
 * "Send payment link" / "Resend payment link" (plan 0067): the button, its dialog (the optional provider payment URL) and what happened. The notice (and any error) sits below the button. Shown only to an admin (Approvals and the player page) or the closer who submitted
 * the player (the player page); the API checks that again. A resend revokes the link sent before. In a local run nothing is emailed and the response carries the link, which is shown here so the flow can be tried.
 */
export function PaymentLinkButton({ id, playerName, endpoint = "/api/closers/players", resend = false, initialUrl = "", variant = "primary", segment = false, onSent, onNotice }: {
  id: string; playerName: string; /** `/api/approvals` on the Approvals review page, `/api/closers/players` on the player page. */ endpoint?: "/api/approvals" | "/api/closers/players"; resend?: boolean; initialUrl?: string; variant?: "primary" | "secondary"; /** Render the button as a `ButtonGroupItem` segment (inside a parent `ButtonGroup`, plan 0105). */ segment?: boolean; onSent?: () => void;
  /** When given, the notice is handed to the parent (to show under its ActionGroup) instead of being shown under the button here, and this renders the button and its dialog only. */ onNotice?: (notice: { text: string; link?: string } | null) => void;
}) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState<{ text: string; link?: string } | null>(null);

  async function send(paymentUrl: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(id)}/payment-link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(paymentUrl ? { paymentUrl } : {}) });
      if (!response.ok) { setError(await failureMessage(response, "The payment link could not be sent. Try again.")); return; }
      const data = await response.json() as { result?: string; link?: string };
      setOpen(false);
      const result = data.result === "sent"
        ? { text: `The payment link was emailed to ${playerName || "the player"}. It works for 24 hours.` }
        : { text: "The payment link was made, but no email was sent from a local run.", link: data.link };
      setNotice(result); onNotice?.(result);
      onSent?.();
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  const label = resend ? "Resend payment link" : "Send payment link";
  const start = () => { setNotice(null); onNotice?.(null); setError(""); setOpen(true); };
  const Wrapper = onNotice ? Fragment : ({ children }: { children: ReactNode }) => <div className="payment-link-action">{children}</div>;
  return (
    <Wrapper>
      {segment
        ? <ButtonGroupItem onClick={start} icon={resend ? "renew" : "paper-plane"}>{label}</ButtonGroupItem>
        : <Button type="button" variant={variant} onClick={start} icon={resend ? "renew" : "paper-plane"}>{label}</Button>}
      {notice && !onNotice && <Alert tone="success">{notice.text}{notice.link && <> Local link: <a className="link" href={notice.link}>{notice.link}</a></>}</Alert>}
      {open && <PaymentLinkDialog open resend={resend} playerName={playerName || "The player"} initialUrl={initialUrl} busy={busy} error={error}
        validate={value => { const checked = validatePaymentUrl(value); return checked.ok ? "" : checked.message; }} onSend={value => void send(value)} onClose={() => setOpen(false)} />}
    </Wrapper>
  );
}
