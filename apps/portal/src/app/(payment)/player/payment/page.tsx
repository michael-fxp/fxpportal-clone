import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The payment moved into step 1 of the player portal (UI refresh). Links in emails, WhatsApp and notifications still point here, so this opens Home, where step 1 is the payment. */
export default function PlayerPayment() {
  redirect("/player/home?step=onboarding");
}
