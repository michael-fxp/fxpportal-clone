import "../globals.css";
import { cookies } from "next/headers";
import { FullIconMap } from "@fxp/design-system";
import { CookieThemeProvider } from "@/components/cookie-theme-provider";
import { PartnerShell } from "@/components/partner-shell";
import { partnerPage } from "@/server/partner-page";

export const dynamic = "force-dynamic";

/**
 * Issue #398: the partner portal's layout, around every /partner page. `partnerPage()` checks first, as each page does: only an active partner session with its
 * password set gets the shell; no session goes to /login and any other role to its own home, so the shell and its partner-only navigation never render for anyone else.
 * Issue #660: FullIconMap gives the shell's client icons the full map.
 */
export default async function PartnerLayout({ children }: { children: React.ReactNode }) {
  const { user } = await partnerPage();
  const collapsed = (await cookies()).get("fxp_sidebar")?.value === "1";
  return <FullIconMap><PartnerShell name={user.name} email={user.email} collapsed={collapsed}><CookieThemeProvider>{children}</CookieThemeProvider></PartnerShell></FullIconMap>;
}
