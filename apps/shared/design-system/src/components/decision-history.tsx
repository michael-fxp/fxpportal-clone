import { FigureText } from "./figure";
import type { StatusTone } from "./status-badge";

/** `figures` names the parts of the title and meta to set as figures (amounts, dates, times), as they appear in that text. Without it both stay in the body font. */
export type DecisionItem = { id: string; title: string; meta: string; reason?: string; tone?: StatusTone; figures?: readonly string[] };

/** Timeline of decisions, shown in the order given (newest first). Each item has a coloured left edge for its tone, a meta line and an optional reason. */
export function DecisionHistory({ items, emptyText = "No decisions yet." }: { items: DecisionItem[]; emptyText?: string }) {
  if (items.length === 0) return <p className="decision-empty">{emptyText}</p>;
  return (
    <ol className="decision-history">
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
