/** The signature Airwallex sends (issue #344): HMAC-SHA256 of the `x-timestamp` value followed by the raw body, hex. The webhook checks it, and the release smoke check (issue #349) signs its test event with it. */
export async function signatureOf(secret: string, timestamp: string, raw: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}${raw}`)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
