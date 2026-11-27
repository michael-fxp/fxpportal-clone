/**
 * Issue #155 (D2): the WhatsApp templates the portal asks GHL to send, and for each one its own GHL contact custom field and its own tag. This is the one place their names are
 * defined. The portal finds each field by its name in the location's field list (GHL gives every location its own field IDs), writes the message values there as JSON, then
 * re-adds the tag; the template's GHL workflow (`fxp-wa-<template>`) reads that field only. One field per template, so two templates never overwrite each other's values.
 *
 * Production setup is the owner's deploy step: create the 9 fields below in GHL (contact, single line or large text), then pause the `fxp-wa-*` workflows, deploy, switch each
 * workflow to read its own field, and resume. The shared field of plan 0108 (`LEGACY_WHATSAPP_FIELD`) is no longer written.
 */
export const WHATSAPP_TEMPLATES = ["set_password", "acceptance_letter", "reminder_1d", "reminder_3d", "reminder_expiry", "youre_in", "second_reminder_7d", "second_reminder_2d", "second_reminder_due"] as const;
export type WhatsappTemplate = typeof WHATSAPP_TEMPLATES[number];

/** The GHL custom field a template's values go in: "FXP WhatsApp <template>", for example "FXP WhatsApp set_password". */
export const whatsappFieldName = (template: WhatsappTemplate) => `FXP WhatsApp ${template}`;
/** The tag whose "tag added" trigger starts the template's GHL workflow: `fxp-wa-<template with hyphens>`. */
export const whatsappTag = (template: WhatsappTemplate) => `fxp-wa-${template.replaceAll("_", "-")}`;

/** Every template with its field and tag, for the deploy notes and tests. */
export const WHATSAPP_FIELDS: readonly { template: WhatsappTemplate; field: string; tag: string }[] = WHATSAPP_TEMPLATES.map(template => ({ template, field: whatsappFieldName(template), tag: whatsappTag(template) }));

/** Plan 0108's one shared field. Not written since issue #155; kept so the deploy notes can name it. */
export const LEGACY_WHATSAPP_FIELD = "FXP WhatsApp Message";
