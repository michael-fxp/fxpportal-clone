import { Item, buttonClass } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import { PAY_HREF } from "@/lib/payment-target";
import { agreedDueLine } from "@/lib/shortlist";
import type { ShortlistBalance } from "@/lib/shortlist-form";
import { PaySecondItem } from "./pay-rest-card";
import { SettleDateCard } from "./settle-date-card";

export const BALANCE_CHECKING = "We are checking your payment", BALANCE_PAY = "Pay now";
export const balanceLeft = (owing: string | null) => (owing ? `${owing} left to pay` : "Balance left to pay");

/**
 * Issues #769 (Q16) and #897: what the player still owes, under the locked Shortlist form. A first payment: being checked, or the button to the rest of it. A second payment: the
 * amount, its due date when there is one and the button to the payment step. Any other balance: the settle date question or the agreed date. A proof waiting for the team asks for nothing. `pay` false: the page has that button already.
 */
export function ShortlistBalanceCard({ balance, pay = true, onSaved }: { balance: ShortlistBalance; pay?: boolean; onSaved?: () => void }) {
  if (balance.kind === "first") {
    return balance.checking ? <Item variant="outline" icon="wallet" title={BALANCE_CHECKING} />
      : <Item variant="outline" tone="warning" icon="wallet" title={balanceLeft(null)} actions={pay ? <a className={buttonClass({ size: "small" })} href={PAY_HREF}>{BALANCE_PAY}</a> : undefined} />;
  }
  if (balance.checking) return <Item variant="outline" icon="wallet" title={BALANCE_CHECKING} description={balanceLeft(balance.owing)} />;
  if (balance.kind === "second") {
    return <PaySecondItem title={balanceLeft(balance.owing)} description={balance.dueOn ? `Due ${playerDate(balance.dueOn)}` : undefined} button={pay ? BALANCE_PAY : null} />;
  }
  if (balance.settle) return <SettleDateCard card={balance.settle.card} title={balance.settle.card.settleOn ? undefined : balance.settle.question} onSaved={onSaved} />;
  return <Item variant="outline" icon="wallet" title={balanceLeft(balance.owing)} description={balance.agreedOn ? agreedDueLine(balance.agreedOn) : undefined} />;
}
