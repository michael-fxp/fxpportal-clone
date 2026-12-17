import { staffPage } from "@/server/staff-page";

/** Issue #592: the Flags list, for admins (`flags.manage`; the Resolve route checks again). */
export default async function FlagsLayout({ children }: { children: React.ReactNode }) {
  await staffPage("flags.manage");
  return children;
}
