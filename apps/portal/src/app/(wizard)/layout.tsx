import { redirect } from "next/navigation";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Full-screen pages without the portal shell (issue #143: the player wizard). The same sign-in checks as the (app) layout. */
export default async function WizardGroupLayout({ children }: { children: React.ReactNode }) {
  const current = await session();
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.mustChangePassword) redirect("/change-password");
  return children;
}
