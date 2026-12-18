"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Modal } from "./modal";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { cx } from "./utils";

type DisclosureProps = {
  title: ReactNode;
  /** Muted text after the title, such as the current value. */
  summary?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** An `Alert` under the row, shown open or closed. */
  notice?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  id?: string;
  className?: string;
  /** `inline` (default): the panel opens under the row. `modal`: the same row opens its content in a dialog. */
  presentation?: "inline" | "modal";
  /** The dialog's title (the row's own text when it is a string) and its short description; only for `presentation="modal"`. */
  modalTitle?: string;
  modalDescription?: ReactNode;
  children: ReactNode;
};

/**
 * Disclosure (issue #656): one row that opens in place. The row is a heading with a button (the title, an optional muted `summary`, a caret); the panel under it holds a form or
 * a long detail and is not rendered while closed, so a closed form adds no fields, no tab stops and no weight to the page. Closed by default.
 * Radix Collapsible gives `aria-expanded`, `aria-controls` and the keyboard (Enter and Space). Use it uncontrolled (`defaultOpen`) or controlled (`open` and `onOpenChange`),
 * for example to open a form from a "next action" button elsewhere on the page. `notice` shows under the row whether it is open or closed, so a result ("Saved") stays
 * under the row that caused it after the form folds shut. Stack several in a card: the shared rule line splits them.
 * `presentation="modal"` keeps the same row but opens the content in a `Modal` (a long form that should not push the page down); the row then says `aria-haspopup="dialog"`.
 */
export function Disclosure({ title, summary, open: controlled, defaultOpen = false, onOpenChange, notice, headingLevel = 3, id, className, presentation = "inline", modalTitle, modalDescription, children }: DisclosureProps) {
  const [own, setOwn] = useState(defaultOpen);
  const open = controlled ?? own;
  const change = (next: boolean) => { setOwn(next); onOpenChange?.(next); };
  const Heading = `h${headingLevel}` as const;
  const label = (
    <>
      <span className="ds-disclosure__title">{title}</span>
      {summary !== undefined && <span className="ds-disclosure__summary">{summary}</span>}
      <Icon name={presentation === "modal" ? "arrow-up-right" : "chevron"} size={18} className="ds-disclosure__caret" />
    </>
  );
  if (presentation === "modal") {
    return (
      <section className={cx("ds-disclosure", className)} id={id} data-state={open ? "open" : "closed"}>
        <Heading className="ds-disclosure__heading">
          <button type="button" className="ds-disclosure__trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => change(true)}>{label}</button>
        </Heading>
        {notice && <div className="ds-disclosure__notice">{notice}</div>}
        {open && <Modal open onClose={() => change(false)} title={modalTitle ?? (typeof title === "string" ? title : "Details")} description={modalDescription} size="lg">{children}</Modal>}
      </section>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={change} asChild>
      <section className={cx("ds-disclosure", className)} id={id}>
        <Heading className="ds-disclosure__heading"><CollapsibleTrigger className="ds-disclosure__trigger">{label}</CollapsibleTrigger></Heading>
        {notice && <div className="ds-disclosure__notice">{notice}</div>}
        <CollapsibleContent className="ds-disclosure__panel">{children}</CollapsibleContent>
      </section>
    </Collapsible>
  );
}
