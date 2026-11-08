import { redirect } from "next/navigation";
import { AuthCard } from "@fxp/design-system";
import { ChangePasswordForm } from "@/components/change-password-form";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { session } from "@/server/auth";
import { refusePasswordInUrl } from "@/server/password-url";

export const dynamic = "force-dynamic";

/** Shown at first sign-in to accounts that still have the default password. */
export default async function ChangePassword({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/change-password", searchParams);
  const current = await session();
  if (!current?.user) redirect("/login");
  if (!current.user.mustChangePassword) redirect("/");
  return (
    <PortalAuthLayout>
      <AuthCard title="Set your password" description="You signed in with the default password. Choose your own to continue.">
        <ChangePasswordForm />
      </AuthCard>
    </PortalAuthLayout>
  );
}
