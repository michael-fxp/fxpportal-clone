"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";
import { useSidebarCollapsed } from "./app-shell";

export type StepListState = "current" | "pending" | "done" | "locked";
export type StepListItem = { id: string; title: string; state: StepListState };

const STATE_TEXT: Record<StepListState, string> = { current: "Next step", pending: "Open", done: "Done", locked: "Locked" };

function Marker({ state, number }: { state: StepListState; number: number | null }) {
  return (
    <span className={cx("ds-step-list__marker", `ds-step-list__marker--${state}`)} aria-hidden="true">
      {state === "current" ? number : state === "done" ? <Icon name="check-circle" size={18} weight="fill" /> : state === "locked" ? <Icon name="lock" size={16} /> : <Icon name="circle-dashed" size={18} />}
    </span>
  );
}

/** The open dropdown closes on Escape, on a press outside the list, or when focus moves outside it. Pure, so it is tested without a DOM. */
export function stepListShouldClose(open: boolean, event: { type: "keydown"; key: string } | { type: "pointerdown" | "focusout"; inside: boolean }): boolean {
  if (!open) return false;
  return event.type === "keydown" ? event.key === "Escape" : !event.inside;
}

/**
 * Focus out of the step list: it counts as leaving only when focus moves to a known element outside the list.
 * No new target (Safari and Firefox on macOS do not focus a clicked button) counts as inside, so the list does not close before a tap on a step lands;
 * a click outside is handled by the pointerdown listener.
 */
export const focusStaysInside = (next: unknown, contains: (node: unknown) => boolean) => !next || contains(next);

/**
 * A vertical step list for a wizard (issue #143): one button per step, with a marker for its state. `current` shows a coloured dot with the step
 * number, `pending` a dotted circle, `done` a check and `locked` a lock. `selected` is the step on screen (`aria-current="step"`); every step can be
 * pressed, so the app decides what a locked step shows. Each step states its state in text for assistive technology.
 * Below 760px the list collapses to a "Step N of M" bar that opens the same list as a dropdown.
 * `variant="sidebar"`: the list sits in the app shell's sidebar (the player's Home): never a dropdown (below 900px the sidebar is itself a drawer, and pressing a step closes it),
 * and only the markers show while the sidebar is collapsed to icons (each step's title is then its tooltip).
 */
export function StepList({ steps, selected, onSelect, label = "Steps", className, variant = "default", numbered = false }: {
  steps: readonly StepListItem[];
  /** The id of the step on screen. */
  selected: string;
  onSelect: (id: string) => void;
  label?: string;
  className?: string;
  variant?: "default" | "sidebar";
  /** Puts the step's number before its title ("1. Payment & approval"), whatever its marker shows. */
  numbered?: boolean;
}) {
  const [open, setOpen] = useState(false), collapsed = useSidebarCollapsed();
  const listId = useId(), navRef = useRef<HTMLElement>(null), toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (stepListShouldClose(true, { type: "keydown", key: event.key })) { setOpen(false); toggleRef.current?.focus(); } };
    const onPointer = (event: PointerEvent) => { if (stepListShouldClose(true, { type: "pointerdown", inside: !!navRef.current?.contains(event.target as Node) })) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer); };
  }, [open]);
  const index = Math.max(0, steps.findIndex(step => step.id === selected)), shown = steps[index];
  return (
    <nav ref={navRef} className={cx("ds-step-list", variant === "sidebar" && "ds-step-list--sidebar", open && "is-open", className)} aria-label={label}
      onBlur={event => { if (stepListShouldClose(open, { type: "focusout", inside: focusStaysInside(event.relatedTarget, node => event.currentTarget.contains(node as Node)) })) setOpen(false); }}>
      {variant === "default" && <button ref={toggleRef} type="button" className="ds-step-list__toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)}>
        <span className="ds-step-list__count">Step {index + 1} of {steps.length}</span>
        {shown && <span className="ds-step-list__toggle-title">{shown.title}</span>}
        <Icon name="chevron" size={16} />
      </button>}
      <ol id={variant === "default" ? listId : undefined} className="ds-step-list__items" role="list">
        {steps.map((step, position) => (
          <li key={step.id}>
            <button type="button" className={cx("ds-step-list__step", `ds-step-list__step--${step.state}`, step.id === selected && "is-selected")} aria-current={step.id === selected ? "step" : undefined} title={variant === "sidebar" && collapsed ? step.title : undefined} data-close-drawer={variant === "sidebar" || undefined}
              // The app moves focus to the new step's content (for example the panel heading), on a phone and on a wide screen.
              onClick={() => { setOpen(false); onSelect(step.id); }}>
              {/* Numbered titles carry the number, so the current step's dot does not repeat it. */}
              <Marker state={step.state} number={numbered ? null : position + 1} />
              <span className="ds-step-list__title">{numbered && <span className="ds-step-list__number">{position + 1}. </span>}{step.title}<span className="sr-only">, {STATE_TEXT[step.state]}</span></span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
