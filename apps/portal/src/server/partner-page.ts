import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { session } from "./auth";
import { redactEnv } from "./cv-routes";
import { partnerFor } from "./partner-portal";

/**
 * Issue #268: what every /partner page checks first. Only a partner session counts (`allowPartner`); no session, a disabled login or a password still to set goes
 * to /login, any other role to its own home. `partner` is the signed-in partner's own record, null once it is archived.
 */
export async function partnerPage() {
  const current = await session({ allowPartner: true });
  if (!current?.user || current.user.status !== "active") redirect("/login");
  if (!can(current.user, "partner.self")) redirect("/");
  if (current.user.mustChangePassword) redirect("/login");
  const env = await redactEnv();
  return { user: current.user, env, partner: await partnerFor(env.DB, current.user.id) };
}
