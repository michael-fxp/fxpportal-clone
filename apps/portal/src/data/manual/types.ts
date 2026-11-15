import type { ManualImage, ManualStepItem } from "@fxp/design-system";

/**
 * The shape of one portal manual (plan 0101). Text is ASD-STE100 Simplified Technical English: short sentences, active voice, one instruction per step.
 * Each step has a title, its lines in order, optional facts (for an email step: subject, recipient, button and link validity) and an optional image under `public/manual/<id>/`.
 */
export type ManualStep = ManualStepItem & { facts?: { label: string; value: string }[] };
export type { ManualImage };
export type Manual = { id: string; title: string; summary: string; lastChecked: string; sections: ManualStep[] };

/** All screenshots are 1280 by 800 (see scripts/manual-screenshots.ts). */
export const SHOT = { width: 1280, height: 800 } as const;
/** An image of `public/manual/<manual>/<name>.webp`. */
export const shot = (manual: string, name: string, alt: string, caption?: string): ManualImage => ({ src: `/manual/${manual}/${name}.webp`, alt, ...(caption ? { caption } : {}), ...SHOT });
/** The caption of every email preview: a mail program can show the email a little differently. */
export const EMAIL_PREVIEW_CAPTION = "Preview. The look can change in your email program.";
