"use client";
import type { ReactNode } from "react";
import { cx } from "./utils";

/*
 * ToneChip has its own module because form-section.tsx draws it (the error count of a section). `tone-chip.tsx` imports the Popover (IssuesChip), and a route that only needs
 * the chip (the sign-in and payment pages draw FormActions from form-section.tsx) would load the Popover and Popper chunks with it (the bundle budget of the (auth) routes).
 */

/**
 * Issue #356: one tone set for the small coloured chips of a record table (the Players table mockup). Each tone has a fill, a text colour and an edge, held as tokens
 * (`--chip-<tone>-bg|fg|line`) in light, dark and the player theme, so every chip reads at WCAG AA (tests/player-contrast.test.tsx checks the ratios).
 * `info` is blue (EU, Onboarding), `warning` amber (Non-EU, Paused, In progress, a data gap), `danger` red (Overdue, Broken, a critical issue), `success` green (Active,
 * Paid in full), `gold` the pro levels, `neutral` anything else.
 */
export type ChipTone = "neutral" | "info" | "warning" | "danger" | "success" | "gold";

/** A small square chip in one tone. `mono` sets numbers and codes in the mono face with tabular figures ("40 EU", "1 critical"). Colour is never the only signal: the text says it. */
export function ToneChip({ tone = "neutral", mono = false, title, className, children }: { tone?: ChipTone; mono?: boolean; title?: string; className?: string; children: ReactNode }) {
  return <span className={cx("ds-tone-chip", `ds-tone-chip--${tone}`, mono && "ds-tone-chip--mono", className)} title={title}>{children}</span>;
}
