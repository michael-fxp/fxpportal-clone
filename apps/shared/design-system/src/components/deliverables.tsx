import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Progress } from "./navigation";
import { ModalSection } from "./modal";
import { cx } from "./utils";

/**
 * Issue #700 (Editor Task Modal), the Deliverables list: a modal section headed "Deliverables (2/5 required)" with a note on the right, then one row per item. Server-safe (no state): the row
 * only draws what it is given, and the app puts its buttons in `actions` and an open link field or a refusal under the row in `children`.
 */
export function DeliverableList({ title, note, intro, children, className }: { title: string; note?: ReactNode; /** A banner or status card between the heading and the rows (the upload warning). */ intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <ModalSection variant="plain" title={title} aside={note} className={className}>
      {intro}
      <ul className="ds-deliverables" aria-label={title}>{children}</ul>
    </ModalSection>
  );
}

/** `pending`: nothing attached yet. `uploading`: a file is on its way (`progress` 0 to 100). `uploaded`: attached, as a file or a link. */
export type DeliverableStatus = "pending" | "uploading" | "uploaded";
const STATUS_TEXT: Record<DeliverableStatus, string> = { pending: "Pending", uploading: "Uploading", uploaded: "Uploaded" };

/**
 * One item: an icon, its name with its short formats (`formatsHint` is their title tooltip, where the size limit is), a status line (Uploaded in green, Pending, or Uploading with a progress bar)
 * and, on the right, its `actions`. `detail` is a muted line after the status (the file's name, or the link's host), and `hint` explains a Pending row. `error` shows under the row, as an alert.
 */
export function DeliverableRow({ icon, name, formats, formatsHint, status, statusLabel, progress, detail, hint, actions, error, children, className }: {
  icon: IconName; name: string; formats?: string; formatsHint?: string; status: DeliverableStatus; /** Replaces the status word where it reads wrongly: a file the player downloads is "Ready", not "Uploaded" (issue #701). */ statusLabel?: string; progress?: number; detail?: ReactNode; hint?: ReactNode;
  actions?: ReactNode; error?: string; children?: ReactNode; className?: string;
}) {
  return (
    <li className={cx("ds-deliverable", `ds-deliverable--${status}`, className)}>
      <span className="ds-deliverable__icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div className="ds-deliverable__main">
        <p className="ds-deliverable__title"><span className="ds-deliverable__name">{name}</span>{formats && <span className="ds-deliverable__formats" title={formatsHint}>{formats}</span>}</p>
        <p className="ds-deliverable__status"><span className="ds-deliverable__state">{statusLabel ?? STATUS_TEXT[status]}</span>{detail && <span className="ds-deliverable__detail">{detail}</span>}{hint && status === "pending" && <span className="ds-deliverable__detail">{hint}</span>}</p>
        {status === "uploading" && progress !== undefined && <Progress value={progress} label={`Uploading ${name}`} />}
      </div>
      {actions && <div className="ds-deliverable__actions">{actions}</div>}
      {children && <div className="ds-deliverable__extra">{children}</div>}
      {error && <p className="ds-deliverable__error" role="alert">{error}</p>}
    </li>
  );
}
