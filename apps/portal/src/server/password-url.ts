import { redirect } from "next/navigation";
import { PASSWORD_NAME } from "./password-name";

/**
 * A password in the address came from a plain GET of a form, or a bookmark or history entry of one. Send the browser to the same page without it, and without the
 * email that travelled with it, so the page does not render or stay in the address bar with it. The request itself has already reached any access log, and the value is never logged here.
 */
export async function refusePasswordInUrl(path: string, searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const query = Object.entries(await searchParams);
  if (!query.some(([name]) => PASSWORD_NAME.test(name))) return;
  const kept = new URLSearchParams();
  for (const [name, value] of query) {
    if (value === undefined || PASSWORD_NAME.test(name) || name.toLowerCase() === "email") continue;
    for (const item of [value].flat()) kept.append(name, item);
  }
  const rest = kept.toString();
  redirect(rest ? `${path}?${rest}` : path);
}
