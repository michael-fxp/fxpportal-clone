"use client";
import { Fragment, useState, type ReactNode } from "react";
import { Alert, Button, ButtonGroupItem, PaymentLinkDialog, useBusyAction } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { validatePaymentUrl } from "@/lib/payment-link";

/**
 * "Send payment link" / "Resend payment link" (plan 0067): the button, its dialog (the optional provider payment URL) and what happened. The notice (and any error) sits below the button. Shown only to an admin (Approvals and the player page) or the closer who submitted
 * the player (the player page); the API checks that again. A resend revokes the link sent before. In a local run nothing is emailed and the response carries the link, which is shown here so the flow can be tried.
 */
type PaymentLinkOptions = {
  id: string; playerName: string; /** `/api/approvals` on the Approvals review page, `/api/closers/players` on the player page. */ endpoint?: "/api/approvals" | "/api/closers/players"; resend?: boolean; initialUrl?: string; /** Awaited: return the reload, so the window stays busy until the new link state is drawn. */ onSent?: () => unknown;
  /** When given, the notice is handed to the parent (to show under its actions) instead of being kept here. */ onNotice?: (notice: { text: string; link?: string } | null) => void;
};

/**
 * Issue #543: the payment link's state and dialog without its button, so the Approval Details summary can open it from its ⋯ menu. `start` opens the dialog; render `dialog`.
 */
export function usePaymentLink({ id, playerName, endpoint = "/api/closers/players", resend = false, initialUrl = "", onSent, onNotice }: PaymentLinkOptions) {
  const [open, setOpen] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState<{ text: string; link?: string } | null>(null);

  const action = useBusyAction();
  const send = (paymentUrl: string) => action.run(async () => {
    setError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(id)}/payment-link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(paymentUrl ? { paymentUrl } : {}) });
      if (!response.ok) { setError(await failureMessage(response, "The payment link could not be sent. Try again.")); return; }
      const data = await response.json() as { result?: string; link?: string };
      const result = data.result === "sent"
        ? { text: `The payment link was emailed to ${playerName || "the player"}. It works for 24 hours.` }
        : { text: "The payment link was made, but no email was sent from a local run.", link: data.link };
      await onSent?.();
      setOpen(false);
      setNotice(result); onNotice?.(result);
    } catch { setError("We could not reach the server. Check your connection and try again."); }
  });

  const label = resend ? "Resend payment link" : "Send payment link", icon = resend ? "renew" as const : "paper-plane" as const;
  const start = () => { setNotice(null); onNotice?.(null); setError(""); setOpen(true); };
  const dialog = open ? <PaymentLinkDialog open resend={resend} playerName={playerName || "The player"} initialUrl={initialUrl} busy={action.busy} error={error}
    validate={value => { const checked = validatePaymentUrl(value); return checked.ok ? "" : checked.message; }} onSend={value => void send(value)} onClose={() => setOpen(false)} /> : null;
  return { label, icon, start, dialog, notice };
}

export function PaymentLinkButton({ variant = "primary", segment = false, ...options }: PaymentLinkOptions & { variant?: "primary" | "secondary"; /** Render the button as a `ButtonGroupItem` segment (inside a parent `ButtonGroup`, plan 0105). */ segment?: boolean }) {
  const { label, icon, start, dialog, notice } = usePaymentLink(options);
  const Wrapper = options.onNotice ? Fragment : ({ children }: { children: ReactNode }) => <div className="payment-link-action">{children}</div>;
  return (
    <Wrapper>
      {segment
        ? <ButtonGroupItem onClick={start} icon={icon}>{label}</ButtonGroupItem>
        : <Button type="button" variant={variant} onClick={start} icon={icon}>{label}</Button>}
      {notice && !options.onNotice && <Alert tone="success">{notice.text}{notice.link && <> Local link: <a className="link" href={notice.link}>{notice.link}</a></>}</Alert>}
      {dialog}
    </Wrapper>
  );
}
