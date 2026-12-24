import { Item, buttonClass } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { SECOND_PAY_HREF } from "@/lib/payment-target";
import { agreedDueLine } from "@/lib/shortlist";
import type { ShortlistBalance } from "@/lib/shortlist-form";
import { SettleDateCard } from "./settle-date-card";

export const BALANCE_CHECKING = "We are checking your payment", BALANCE_PAY = "Pay now";
export const balanceLeft = (owing: string | null) => (owing ? `${owing} left to pay` : "Balance left to pay");

/**
 * Issue #769 (Q16): what a submitted player still owes, under the Shortlist form and on Home. A second payment: the amount, its due date when there is one and the button to the
 * payment step. Any other balance: the settle date question or the agreed date. A proof waiting for the team asks for nothing. `pay` false: the page has that button already.
 */
export function ShortlistBalanceCard({ balance, pay = true }: { balance: ShortlistBalance; pay?: boolean }) {
  if (balance.checking) return <Item variant="outline" icon="wallet" title={BALANCE_CHECKING} description={balanceLeft(balance.owing)} />;
  if (balance.kind === "second") {
    return <Item variant="outline" tone="warning" icon="wallet" title={balanceLeft(balance.owing)} description={balance.dueOn ? `Due ${playerDate(balance.dueOn)}` : undefined}
      actions={pay ? <a className={buttonClass({ size: "small" })} href={SECOND_PAY_HREF}>{BALANCE_PAY}</a> : undefined} />;
  }
  if (balance.settle) return <SettleDateCard card={balance.settle.card} title={balance.settle.card.settleOn ? undefined : balance.settle.question} />;
  return <Item variant="outline" icon="wallet" title={balanceLeft(balance.owing)} description={balance.agreedOn ? agreedDueLine(balance.agreedOn) : undefined} />;
}
