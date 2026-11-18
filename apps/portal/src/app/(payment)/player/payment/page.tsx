import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PublicLayout } from "@fxp/design-system";
import { PaymentScreenView } from "@/components/payment-screen";
import { session } from "@/server/auth";
import { paymentScreen } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Complete your payment · FutXPerform", robots: { index: false, follow: false } };

/**
 * The new-flow player's terms and payment screen (plan 0108, item 20). Outside the (app) shell: in Awaiting payment, Card requested and Card link sent this is the only page the
 * player can open, and the (app) layout sends every other visit here. A player without a new-flow registration goes to Home; other roles to /forbidden.
 */
export default async function PlayerPayment() {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.mustChangePassword) redirect("/change-password");
  if (current.user.role !== "player") redirect("/forbidden");
  const screen = await paymentScreen(await flowDeps(), current.user);
  if (!screen) redirect("/player/home");
  return <PublicLayout brandLabel="Your payment" brandHref="/player/payment"><PaymentScreenView screen={screen} playerName={current.user.name.split(/\s+/)[0] ?? ""} /></PublicLayout>;
}
