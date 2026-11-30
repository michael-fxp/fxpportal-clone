/**
 * SUPPORT_WHATSAPP (an E.164 number such as "+44 7700 900123") to its wa.me link, or undefined when unset or not a phone number (issue #177). Only digits, spaces, dots, dashes and
 * brackets after an optional "+"; 8 to 15 digits. Issue #337: the emails no longer carry it; the payment screen's "Message us" and the contacts card still do.
 */
export function supportWhatsappUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : undefined;
}

/**
 * WhatsApp links for the player's contacts card (issue #181). One number rule for the portal: `supportWhatsappUrl`, so the cards and the payment screen accept the same numbers.
 * Anything it rejects gives no link, so the button is hidden.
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

/**
 * The prefilled message. It always names the player's reference (the payment reference, or for a registration without a payment plan its submission reference),
 * so the closer or FXP Support can find the record. `viaSupport`: the closer has no WhatsApp number, so the message goes to FXP Support and names the closer.
 */
export function contactMessage(input: { target: ContactTarget; playerName: string; reference: string | null; closerName?: string; viaSupport?: boolean }): string {
  const greeting = input.target === "closer" && !input.viaSupport ? `Hi ${firstName(input.closerName ?? "") || "there"}` : "Hi FXP Support";
  const who = input.playerName.trim() ? `, this is ${input.playerName.trim()}` : "";
  const reference = input.reference ? ` My FXP reference is ${input.reference}.` : "";
  const closer = input.target === "closer" && input.viaSupport && input.closerName ? ` I would like to speak to my closer, ${input.closerName}.` : "";
  return `${greeting}${who}.${reference}${closer}`;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
