import type { StatusTone } from "./status-badge";

export type DecisionItem = { id: string; title: string; meta: string; reason?: string; tone?: StatusTone };

/** Timeline of decisions, shown in the order given (newest first). Each item has a coloured left edge for its tone, a meta line and an optional reason. */
export function DecisionHistory({ items, emptyText = "No decisions yet." }: { items: DecisionItem[]; emptyText?: string }) {
  if (items.length === 0) return <p className="decision-empty">{emptyText}</p>;
  return (
    <ol className="decision-history">
      {items.map(item => {
        const tone = item.tone ?? "neutral";
        return (
          <li key={item.id} className={`decision-item decision-item--${tone}`}>
            <strong>{item.title}</strong>
            <p className="decision-meta">{item.meta}</p>
            {item.reason && <blockquote className="decision-reason">{item.reason}</blockquote>}
          </li>
        );
      })}
    </ol>
  );
}
