import { isIP } from "node:net";
import type { createAccountAuth } from "./account-auth";
import { SIGN_IN_PAGE_SIZE, SIGN_IN_RANGES } from "../lib/sign-in-sessions";
import type { SignInRange, SignInRecord } from "../lib/sign-in-sessions";

export type SignInCfMetadata = { country?: string; city?: string };

/** Only Cloudflare's request context supplies location; forwarded headers are not geolocation. */
export function signInMetadata(request: Request, cf?: SignInCfMetadata) {
  const country = cf?.country;
  let countryName = country && /^[A-Z]{2}$/.test(country) ? country : "";
  if (countryName) {
    try { countryName = new Intl.DisplayNames(["en"], { type: "region" }).of(countryName) ?? countryName; } catch { /* retain the country code */ }
  }
  const location = [cf?.city?.slice(0, 100), countryName].filter(Boolean).join(", ") || "Unknown";
  const ip = cf ? request.headers.get("cf-connecting-ip") ?? "" : "";
  const ua = (request.headers.get("user-agent") ?? "").slice(0, 512);
  const browser = /Edg(?:e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser\//.test(ua) ? "Samsung Internet" : /Firefox\/|FxiOS\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Unknown";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Macintosh|Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown";
  return { location, device: browser === "Unknown" && os === "Unknown" ? "Unknown" : `${browser} - ${os}`, ip_address: isIP(ip) ? ip : "Unknown" };
}

export async function recordSignIn(database: D1Database, request: Request, accountId: string | null, status: "success" | "failure", cf?: SignInCfMetadata) {
  const metadata = signInMetadata(request, cf);
  // History storage failure must not change a login response or leak account existence.
  try {
    await database.prepare("INSERT INTO sign_in_sessions(id,account_id,location,device,ip_address,created_at,status) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), accountId, metadata.location, metadata.device, metadata.ip_address, new Date().toISOString(), status).run();
  } catch { console.error(JSON.stringify({ event: "sign_in_history_write_failed" })); }
}

export async function signInHistory(database: D1Database, auth: ReturnType<typeof createAccountAuth>, request: Request): Promise<Response> {
  try {
    // Issue #605: a guardian's own sign-in history (the signed-in account's, never the child's): their `parent` session counts here.
    const current = await auth.api.getSession({ headers: request.headers, allowParent: true });
    if (!current) return Response.json({ error: "Sign in required." }, { status: 401 });
    if (current.user.mustChangePassword || current.user.status !== "active") return Response.json({ error: "Not allowed." }, { status: 403 });
    const params = new URL(request.url).searchParams, range = params.get("range") ?? "1h", page = Number(params.get("page") ?? "1"), pageSize = Number(params.get("pageSize") ?? SIGN_IN_PAGE_SIZE);
    if (!Object.hasOwn(SIGN_IN_RANGES, range) || !Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return Response.json({ error: "Invalid request." }, { status: 400 });
    const hours: Record<SignInRange, number> = { "1h": 1, "24h": 24, "7d": 168, "30d": 720 };
    const since = new Date(Date.now() - hours[range as SignInRange] * 3600000).toISOString();
    const results = await database.batch([
      database.prepare("SELECT count(*) total FROM sign_in_sessions WHERE account_id=? AND created_at>=?").bind(current.user.id, since),
      database.prepare("SELECT id,location,device,ip_address,created_at,status FROM sign_in_sessions WHERE account_id=? AND created_at>=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?").bind(current.user.id, since, pageSize, (page - 1) * pageSize),
    ]);
    return Response.json({ rows: results[1].results as SignInRecord[], total: (results[0].results[0] as { total: number }).total }, { headers: { "cache-control": "no-store" } });
  } catch { return Response.json({ error: "Sign-in history could not be loaded." }, { status: 500 }); }
}
