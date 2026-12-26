import { Item, buttonClass } from "@fxp/design-system";
import { NEXT_WINDOW_HREF } from "@/lib/next-window";
import type { NextWindowCardData } from "@/lib/next-window";

/** Issue #794: a completed player's way back, on Home. A link to the team thread with a message to read and send: it sends, charges and invoices nothing. */
export function NextWindowCard({ card }: { card: NextWindowCardData }) {
  return (
    <Item variant="outline" icon="calendar" title={card.price ? `Your next window: ${card.price}` : "Your next window"} description="Opens a message to the team with your details. You read it before you send it."
      actions={<a className={buttonClass({ variant: "primary" })} href={NEXT_WINDOW_HREF}>{card.label}</a>} />
  );
}
