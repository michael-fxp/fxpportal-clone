import { ButtonIcon, PaymentResult, buttonClass } from "@fxp/design-system";
import { NEXT_TWO_DAYS, NEXT_TWO_DAYS_TITLE, YOURE_IN_WELCOME } from "@/lib/payment-flow-mail";
import type { PaymentScreen as Screen } from "@/server/payment-flow";

/**
 * "You're in" (issue #181): the player's name, one celebratory line, what happens in the next 2 business days in three lines (the "You're in" email's words, issue #177), and the receipt. Step 1 of Home once the funds are received;
 * opened by itself on the first Home load after that (`claimYoureIn`).
 */
export function YoureInView({ screen, playerName, embedded = false }: { screen: Screen; playerName?: string; embedded?: boolean }) {
  const first = playerName?.trim().split(/\s+/)[0];
  return (
    <PaymentResult celebrate icon="check-circle" title={first ? `You're in, ${first}` : "You're in"} line={YOURE_IN_WELCOME} align="start"
      details={[
        { label: "Program", value: `${screen.packageLabel} · ${screen.windows}` },
        ...(screen.target ? [{ label: "Window 2", value: screen.target }] : []),
        { label: screen.split ? "First payment" : "Paid", value: screen.sent.amount },
        // Issue #908: the second payment's date, while its card below still waits for the video or the last 7 days.
        ...(screen.split && !screen.second ? [{ label: "Second payment", value: screen.split.secondText }] : []),
        { label: "Reference", value: screen.reference },
      ]}
      action={embedded ? undefined : <a className={buttonClass()} href="/player/home?step=welcome"><ButtonIcon name="arrow-circle-right" motion="nudge" />Continue</a>}>
      <h2 className="section-title">{NEXT_TWO_DAYS_TITLE}</h2>
      <ol>{NEXT_TWO_DAYS.map(line => <li key={line}>{line}</li>)}</ol>
    </PaymentResult>
  );
}
