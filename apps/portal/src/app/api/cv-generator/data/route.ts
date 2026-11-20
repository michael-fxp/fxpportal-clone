import { clientAddress, fromGenerator, generatorHeaders, generatorPayload, redeemGeneratorToken } from "@/server/cv-generator";
import { db } from "@/server/db";
import { withinRateLimit } from "@/server/onboarding";
import { envValue } from "@/server/runtime-env";

const HEADERS = generatorHeaders("POST, OPTIONS"), DATA_RATE_LIMIT = 60;
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });

/** The JSON body needs a CORS preflight. Only the generator's origin gets the allow headers. */
export function OPTIONS(request: Request) {
  return fromGenerator(request) ? new Response(null, { status: 204, headers: HEADERS }) : new Response(null, { status: 403, headers: { "cache-control": "no-store", vary: "Origin" } });
}

/**
 * The CV Generator redeems its one-time token here (issue #164). Another or no `Origin` is a 403 before the token is touched, so it stays usable. Every token failure is the same
 * 401 with no detail. Rate limited per address (hashed). The token is never logged.
 */
export async function POST(request: Request) {
  if (!fromGenerator(request)) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store", vary: "Origin" } });
  try {
    const database = await db();
    if (!(await withinRateLimit(database, clientAddress(request), Date.now(), "cv-generator-data", DATA_RATE_LIMIT))) return answer({ error: "Too many attempts. Try again later." }, 429);
    const body = await request.json().catch(() => undefined) as { token?: unknown } | undefined;
    const redeemed = await redeemGeneratorToken(database, body?.token);
    if (!redeemed) return answer({ error: "Unauthorized" }, 401);
    const key = await envValue("CV_PHOTO_SIGNING_KEY").catch(() => undefined);
    if (!key) { console.error(JSON.stringify({ event: "cv_generator_signing_key_missing" })); return answer({ error: "The generator is not set up." }, 503); }
    return answer(await generatorPayload(database, redeemed.contactId, redeemed.tokenHash, key, new URL(request.url).origin));
  } catch {
    console.error(JSON.stringify({ event: "cv_generator_data_failed" }));
    return answer({ error: "The player could not be loaded." }, 500);
  }
}
