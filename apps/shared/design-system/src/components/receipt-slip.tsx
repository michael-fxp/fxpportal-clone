import { useId, type ReactNode } from "react";
import { Card } from "./surfaces";

/** `credit` adds a green plus, `debit` a red minus (the sign is real text, so meaning does not rest on colour), `void` strikes the amount through. Without a tone the amount stands as given. */
export type ReceiptAmountTone = "credit" | "debit" | "void";

export type ReceiptLine = {
  id: string;
  date: ReactNode;
  entry: ReactNode;
  /** A muted second line under the entry. */
  note?: ReactNode;
  /** A further line under the note, for a hint with a link. */
  hint?: ReactNode;
  /** Leave it out for a line that moves no money. */
  amount?: string;
  amountTone?: ReceiptAmountTone;
  status?: ReactNode;
  action?: ReactNode;
};

/** A label and value on a slip that is a statement rather than a history. `figure` sets the value in the monospace figure style. */
export type ReceiptDetail = { label: string; value: ReactNode; figure?: boolean };

export type ReceiptSlipProps = {
  title: string;
  /** Issue #656: the title is for screen readers only (it names the table), when a row or a heading around the slip already says it. */
  titleHidden?: boolean;
  /** A history: a date, entry, amount, status and action on each line. */
  lines?: readonly ReceiptLine[];
  /** A statement, in place of `lines`: one label and value on each line. */
  details?: readonly ReceiptDetail[];
  /** `columns`: a full-width statement. The details sit in two columns when there is room and each label stacks above its value when narrow. */
  layout?: "list" | "columns";
  emptyText?: string;
  /** The closing figure, centred under the line. */
  total?: { label: string; value: string; note?: ReactNode };
};

const SIGN: Partial<Record<ReceiptAmountTone, string>> = { credit: "+ ", debit: "− " };
const HEADERS = ["Date", "Entry", "Amount", "Status", "Action"];
const DETAIL_HEADERS = ["Item", "Value"];

/**
 * A history or statement as a plain card (plans 0079 and 0080): a centred title, muted labels with stronger values and a line above the closing figure. Inside another `Card` it goes flat, with no border of its own.
 * It stays a real table with visually hidden headers. The rows are laid out as grids, which would drop the table meaning in some browsers, so every part also states its role.
 */
export function ReceiptSlip({ title, titleHidden = false, lines = [], details, layout = "list", emptyText = "Nothing recorded yet.", total }: ReceiptSlipProps) {
  const titleId = useId(), headers = details ? DETAIL_HEADERS : HEADERS, empty = (details ?? lines).length === 0;
  return (
    <Card className={layout === "columns" && details ? "receipt-slip receipt-slip--columns" : "receipt-slip"}>
      <h3 className={titleHidden ? "receipt-slip__title sr-only" : "receipt-slip__title"} id={titleId}>{title}</h3>
      <table className="receipt-slip__table" role="table" aria-labelledby={titleId}>
        <thead className="sr-only" role="rowgroup"><tr role="row">{headers.map(header => <th key={header} role="columnheader" scope="col">{header}</th>)}</tr></thead>
        <tbody role="rowgroup">
          {empty && <tr role="row"><td className="receipt-slip__empty" role="cell" colSpan={headers.length}>{emptyText}</td></tr>}
          {details?.map(detail => (
            <tr key={detail.label} className="receipt-slip__detail" role="row">
              <th role="rowheader" scope="row">{detail.label}</th>
              <td className={detail.figure ? "fxp-figure" : undefined} role="cell">{detail.value}</td>
            </tr>
          ))}
          {!details && lines.map(line => (
            <tr key={line.id} className={`receipt-slip__line${line.action ? " receipt-slip__line--action" : ""}`} role="row">
              <td className="receipt-slip__date" role="cell">{line.date}</td>
              <td className="receipt-slip__entry" role="cell">
                <span className={`receipt-slip__name${line.amountTone === "void" ? " receipt-slip__name--void" : ""}`}>{line.entry}</span>
                {line.note && <span className="receipt-slip__note">{line.note}</span>}
                {line.hint && <span className="receipt-slip__note">{line.hint}</span>}
              </td>
              <td className="receipt-slip__amount" role="cell">{line.amount && <Amount tone={line.amountTone}>{line.amount}</Amount>}</td>
              <td className="receipt-slip__status" role="cell">{line.status}</td>
              <td className="receipt-slip__action" role="cell">{line.action}</td>
            </tr>
          ))}
        </tbody>
        {total && (
          <tfoot role="rowgroup">
            <tr className="receipt-slip__total" role="row">
              <th role="rowheader" scope="row">{total.label}</th>
              <td role="cell" colSpan={headers.length - 1}><strong>{total.value}</strong>{total.note && <span className="receipt-slip__note">{total.note}</span>}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </Card>
  );
}

function Amount({ tone, children }: { tone?: ReceiptAmountTone; children: string }) {
  if (tone === "void") return <s className="receipt-slip__value receipt-slip__value--void">{children}</s>;
  return <span className={`receipt-slip__value${tone ? ` receipt-slip__value--${tone}` : ""}`}>{SIGN[tone ?? "void"]}{children}</span>;
}
