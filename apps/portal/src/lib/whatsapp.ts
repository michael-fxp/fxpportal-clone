import { supportWhatsappUrl } from "./email-layout";

/**
 * WhatsApp links for the player's contacts card (issue #181). One number rule for the portal: `supportWhatsappUrl` (issue #177), so the cards, the emails and the
 * payment screen accept the same numbers. Anything it rejects gives no link, so the button is hidden.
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
