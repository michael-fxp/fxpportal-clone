"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Modal } from "./modal";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { cx } from "./utils";

type RowProps = {
  title: ReactNode;
  /** Muted text after the title, such as the current value. It is hidden under 480px (the row stays one line, a screen reader still reads it). */
  summary?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** An `Alert` under the row, shown open or closed. */
  notice?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  id?: string;
  className?: string;
  children: ReactNode;
};
type InlineProps = RowProps & {
  /** `inline` (default): the panel opens under the row. */
  presentation?: "inline";
  modalTitle?: never;
  modalDescription?: never;
};
type ModalProps = RowProps & {
  /** `modal`: the same row opens its content in a dialog (a long form that should not push the page down). */
  presentation: "modal";
  /** The dialog's title (the row's own text when it is a string) and its short description. */
  modalTitle?: string;
  modalDescription?: ReactNode;
};
export type DisclosureProps = InlineProps | ModalProps;

/** Open state for both variants: `open` (controlled) wins over `defaultOpen`; a controlled row never keeps a state of its own, so the caller's value is the only truth. */
function useOpen({ open: controlled, defaultOpen = false, onOpenChange }: Pick<RowProps, "open" | "defaultOpen" | "onOpenChange">) {
  const [own, setOwn] = useState(defaultOpen);
  const change = (next: boolean) => { if (controlled === undefined) setOwn(next); onOpenChange?.(next); };
  return [controlled ?? own, change] as const;
}

const Label = ({ title, summary, icon }: Pick<RowProps, "title" | "summary"> & { icon: "chevron" | "arrow-up-right" }) => (
  <>
    <span className="ds-disclosure__title">{title}</span>
    {summary !== undefined && <span className="ds-disclosure__summary">{summary}</span>}
    <Icon name={icon} size={18} className="ds-disclosure__caret" />
  </>
);

/**
 * Disclosure (issue #656): one row that opens in place. The row is a heading with a button (the title, an optional muted `summary`, a caret); the panel under it holds a form or
 * a long detail and is not rendered while closed, so a closed form adds no fields, no tab stops and no weight to the page. Closed by default.
 * Radix Collapsible gives `aria-expanded`, `aria-controls` and the keyboard (Enter and Space). Use it uncontrolled (`defaultOpen`) or controlled (`open` and `onOpenChange`),
 * for example to open a form from a "next action" button elsewhere on the page. `notice` shows under the row whether it is open or closed, so a result ("Saved") stays
 * under the row that caused it after the form folds shut. When a form folds shut and takes the focused field with it (a save that closes it), focus goes back to the row's button.
 * Stack several in a card: the shared rule line splits them.
 * `presentation="modal"` keeps the same row but opens the content in a `Modal`; the row then says `aria-haspopup="dialog"`, shows an arrow instead of the caret, and `modalTitle`
 * and `modalDescription` apply. They are two components behind one name: the props say which one.
 */
export function Disclosure(props: DisclosureProps) {
  return props.presentation === "modal" ? <ModalDisclosure {...props} /> : <InlineDisclosure {...props} />;
}

function InlineDisclosure({ title, summary, notice, headingLevel = 3, id, className, children, ...state }: InlineProps) {
  const [open, change] = useOpen(state);
  const Heading = `h${headingLevel}` as const;
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), wasOpen = useRef(open);
  useEffect(() => {
    const folded = wasOpen.current && !open;
    wasOpen.current = open;
    const active = document.activeElement;
    // A form that closes itself on a successful save takes the focused field out of the page (the panel is hidden, then unmounted), so focus has nowhere to be: it goes back to the row that opened it.
    // Focus the user has already moved elsewhere stays where it is.
    if (folded && (!active || active === document.body || !active.isConnected || panel.current?.contains(active))) trigger.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <Collapsible open={open} onOpenChange={change} asChild>
      <section className={cx("ds-disclosure", className)} id={id}>
        <Heading className="ds-disclosure__heading"><CollapsibleTrigger ref={trigger} className="ds-disclosure__trigger"><Label title={title} summary={summary} icon="chevron" /></CollapsibleTrigger></Heading>
        {notice && <div className="ds-disclosure__notice">{notice}</div>}
        <CollapsibleContent ref={panel} className="ds-disclosure__panel">{children}</CollapsibleContent>
      </section>
    </Collapsible>
  );
}

function ModalDisclosure({ title, summary, notice, headingLevel = 3, id, className, modalTitle, modalDescription, children, ...state }: ModalProps) {
  const [open, change] = useOpen(state);
  const Heading = `h${headingLevel}` as const;
  return (
    <section className={cx("ds-disclosure", "ds-disclosure--modal", className)} id={id} data-state={open ? "open" : "closed"}>
      <Heading className="ds-disclosure__heading">
        <button type="button" className="ds-disclosure__trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => change(true)}><Label title={title} summary={summary} icon="arrow-up-right" /></button>
      </Heading>
      {notice && <div className="ds-disclosure__notice">{notice}</div>}
      {open && <Modal open onClose={() => change(false)} title={modalTitle ?? (typeof title === "string" ? title : "Details")} description={modalDescription} size="lg">{children}</Modal>}
    </section>
  );
}
