/**
 * SUPPORT_WHATSAPP (an E.164 number such as "+44 7700 900123") to its wa.me link, or undefined when unset or not a phone number (issue #177). Only digits, spaces, dots, dashes and
 * brackets after an optional "+"; 8 to 15 digits. Issue #337: the emails no longer carry it; issue #364: nor do player screens (only the club-facing card's "Contact via FXP").
 */
export function supportWhatsappUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : undefined;
}

/**
 * One number rule for the portal (issue #181): `supportWhatsappUrl`, so every WhatsApp number is checked the same way. Anything it rejects gives no link.
 */
export function whatsappDigits(number: string | null | undefined): string | null {
  return supportWhatsappUrl(number ?? undefined)?.replace("https://wa.me/", "") ?? null;
}

/** The `supportWhatsappUrl` link with the prefilled text (https://wa.me/<digits>?text=<message>), or null when the number is not accepted. */
export function whatsappLink(number: string | null | undefined, text: string): string | null {
  const url = supportWhatsappUrl(number ?? undefined);
  return url ? `${url}?text=${encodeURIComponent(text)}` : null;
}

export type ContactTarget = "closer" | "support";
export const CONTACT_TARGETS = ["closer", "support"] as const;

