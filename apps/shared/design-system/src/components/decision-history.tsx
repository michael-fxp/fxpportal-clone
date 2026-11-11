import { FigureText } from "./figure";
import type { StatusTone } from "./status-badge";

/** `figures` names the parts of the title and meta to set as figures (amounts, dates, times), as they appear in that text. Without it both stay in the body font. */
export type DecisionItem = { id: string; title: string; meta: string; reason?: string; tone?: StatusTone; figures?: readonly string[] };

/**
 * Timeline of decisions, shown in the order given (newest first). Each item has a coloured left edge for its tone, a meta line and an optional reason.
 * `variant="flat"` (plan 0088) is for a list inside a `Card`: no box around each item, the tone edge stays and a dotted line separates the items.
 */
export function DecisionHistory({ items, emptyText = "No decisions yet.", variant = "boxed" }: { items: DecisionItem[]; emptyText?: string; variant?: "boxed" | "flat" }) {
  if (items.length === 0) return <p className="decision-empty">{emptyText}</p>;
  return (
    <ol className={variant === "flat" ? "decision-history decision-history--flat" : "decision-history"}>
      {items.map(item => {
        const tone = item.tone ?? "neutral";
        return (
          <li key={item.id} className={`decision-item decision-item--${tone}`}>
            <strong><FigureText text={item.title} figures={item.figures} /></strong>
            <p className="decision-meta"><FigureText text={item.meta} figures={item.figures} /></p>
            {item.reason && <blockquote className="decision-reason">{item.reason}</blockquote>}
          </li>
        );
      })}
    </ol>
  );
}
