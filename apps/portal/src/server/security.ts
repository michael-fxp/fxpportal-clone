export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  // Next's internal URL can use localhost while the browser requested 127.0.0.1.
  // Host is the request authority; do not trust forwarded-host/origin overrides.
  const host = request.headers.get("host");
  let expected = url.origin;
  if (host) {
    try {
      const authority = new URL(`${url.protocol}//${host}`);
      if (authority.host !== host.toLowerCase() || authority.username || authority.password) {
        throw new Error("Invalid Host");
      }
      expected = authority.origin;
    } catch {
      throw new Response("Forbidden", { status: 403 });
    }
  }
  if (!origin || origin !== expected) throw new Response("Forbidden", { status: 403 });
}
