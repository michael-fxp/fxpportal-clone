import type { ReactNode } from "react";
import { Button } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

export type AlertTone = "neutral" | "info" | "success" | "warning" | "error";
const ALERT_ICON: Record<AlertTone, IconName> = { neutral: "warning-circle", info: "info", success: "checks", warning: "warning-circle", error: "warning" };
/** Used when no `title` is given, so every alert still reads as a header plus a short description. */
const ALERT_TITLE: Record<AlertTone, string> = { neutral: "Note", info: "Note", success: "Done", warning: "Check this", error: "Something went wrong" };

/**
 * Inline message: a tone icon, a short bold `title` (the header) and `children` as the short description under it. Without a title the tone's default header is used.
 * `error` is announced as an alert; the other tones are status messages.
 */
export function Alert({ title, children, tone = "info" }: { title?: ReactNode; children?: ReactNode; tone?: AlertTone }) {
  return (
    <div className={cx("fxp-alert", `fxp-alert--${tone}`)} role={tone === "error" ? "alert" : "status"}>
      <Icon name={ALERT_ICON[tone]} size={16} className="fxp-alert__icon" />
      <div className="fxp-alert__text">
        <p className="fxp-alert__title">{title ?? ALERT_TITLE[tone]}</p>
        {children != null && children !== false && children !== "" && <div className="fxp-alert__description">{children}</div>}
      </div>
    </div>
  );
}
/**
 * A button (or a row of buttons) with its notice underneath, never beside it: the result, an error or a report of what the button did.
 * Render `notice` only when there is something to say; without one the stack is just the button.
 */
export function ActionStack({ children, notice }: { children: ReactNode; notice?: ReactNode }) {
  return <div className="fxp-action-stack">{children}{notice}</div>;
}
export function Badge({ children, muted = false }: { children: ReactNode; muted?: boolean }) { return <span className={cx("fxp-badge", muted && "fxp-badge--muted")}>{children}</span>; }
export function DataTable({ children, bordered = false, className }: { children: ReactNode; /** Frame the table in a crisp 1px bordered container with a tinted header band and row hover. */ bordered?: boolean; className?: string }) {
  return <div className={cx("fxp-table-wrap", bordered && "fxp-table-wrap--bordered", className)}><table className="fxp-table">{children}</table></div>;
}
export function Pagination({ page, pages, onPageChange }: { page: number; pages: number; onPageChange?: (page: number) => void }) {
  return (
    <nav className="fxp-row" aria-label="Pagination">
      <Button variant="secondary" type="button" disabled={page <= 1} onClick={() => onPageChange?.(page - 1)}>Previous</Button>
      <span className="field-help" aria-live="polite">Page {page} of {pages}</span>
      <Button variant="secondary" type="button" disabled={page >= pages} onClick={() => onPageChange?.(page + 1)}>Next</Button>
    </nav>
  );
}
export function EmptyState({ children }: { children: ReactNode }) { return <div className="fxp-empty">{children}</div>; }
export function LoadingState() { return <div className="fxp-empty" role="status">Loading…</div>; }
export function ErrorState({ children }: { children: ReactNode }) { return <Alert tone="error">{children}</Alert>; }
