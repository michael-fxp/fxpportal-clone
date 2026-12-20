import { redirect } from "next/navigation";
import { passwordFreeTarget } from "./password-query";

/**
 * A password in the address came from a plain GET of a form, or a bookmark or history entry of one. Send the browser to the same page without it, and without the
 * email that travelled with it, so the page does not render or stay in the address bar with it. The request itself has already reached any access log, and the value is never logged here.
 * The prerendered `/login` and `/reset-password` cannot read the query on the server: worker.ts strips it for them (src/server/password-redirect.ts).
 */
export async function refusePasswordInUrl(path: string, searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const query = Object.entries(await searchParams).flatMap(([name, value]) => value === undefined ? [] : [value].flat().map(item => [name, item] as const));
  const target = passwordFreeTarget(path, query);
  if (target !== null) redirect(target);
}
