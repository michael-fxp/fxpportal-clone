"use client";
import dynamic from "next/dynamic";

/**
 * Issue #539 (PRD #535, decision 7, AC 7): the design system's `ConfirmModal`, whose code loads with `next/dynamic` only when a page first mounts it (the dialog opened).
 * The Onboarding form's Clear form, and Settings' Delete my data and Allow sync to GHL confirmations use it, and mount it only while open. Nothing shows while its code
 * loads: the dialog opens a moment later. It reads no data.
 */
export const LazyConfirmModal = dynamic(() => import("@fxp/design-system/modal").then(module => module.ConfirmModal), { loading: () => null });
