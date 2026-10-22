import type { ReactNode } from "react";
import { cx } from "./utils";

/** Inline message. `error` is announced as an alert; `success` and `info` are status messages. */
export function Alert({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "success" | "error" }) {
  return <div className={cx("fxp-alert", tone === "error" && "fxp-alert--error", tone === "success" && "fxp-alert--success")} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}
export function Badge({ children, muted = false }: { children: ReactNode; muted?: boolean }) { return <span className={cx("fxp-badge", muted && "fxp-badge--muted")}>{children}</span>; }
export function DataTable({ children }: { children: ReactNode }) { return <div className="fxp-table-wrap"><table className="fxp-table">{children}</table></div>; }
export function Pagination({ page, pages, onPageChange }: { page: number; pages: number; onPageChange?: (page: number) => void }) {
  return (
    <nav className="fxp-row" aria-label="Pagination">
      <button className="btn btn-outline" type="button" disabled={page <= 1} onClick={() => onPageChange?.(page - 1)}>Previous</button>
      <span className="field-help" aria-live="polite">Page {page} of {pages}</span>
      <button className="btn btn-outline" type="button" disabled={page >= pages} onClick={() => onPageChange?.(page + 1)}>Next</button>
    </nav>
  );
}
export function EmptyState({ children }: { children: ReactNode }) { return <div className="fxp-empty">{children}</div>; }
export function LoadingState() { return <div className="fxp-empty" role="status">Loading…</div>; }
export function ErrorState({ children }: { children: ReactNode }) { return <Alert tone="error">{children}</Alert>; }
export const Toast = Alert;
