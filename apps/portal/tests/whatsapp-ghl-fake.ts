import { WHATSAPP_TEMPLATES, whatsappFieldName } from "../src/lib/whatsapp-fields";
import { seedEmail } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";

/** Issue #155: the location's 9 per-template WhatsApp fields, as a GHL fake answers `/customFields` (IDs `f-<template>`). */
export const WA_FIELDS = WHATSAPP_TEMPLATES.map(template => ({ id: `f-${template}`, name: whatsappFieldName(template) }));
/** The WhatsApp number every seeded player registered with (`phoneCountry` us, `whatsappNational` 2025550100). */
export const SEED_PHONE = "+12025550100";
/** The separate payer every seeded plan has (`payer_whatsapp`, Pat Payer, payer@example.test). */
export const SEED_PAYER_PHONE = "+12025550101";
/** A GHL fake's answer to `GET /contacts/<id>`: the seeded player of `state`, so the recipient check passes. */
export const seedContact = (id: string, state: SeedState) => Response.json({ contact: { id, email: seedEmail(state), phone: SEED_PHONE } });
/** True for a `GET /contacts/<id>` read (not the search or the tags). */
export const isContactRead = (url: URL, init?: RequestInit) => (init?.method ?? "GET").toUpperCase() === "GET" && /^\/contacts\/[^/]+$/.test(url.pathname) && url.pathname !== "/contacts/search";
