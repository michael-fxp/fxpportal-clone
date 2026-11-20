/**
 * The CV Generator handoff in the admin's tab (issue #164). The click opens the generator tab synchronously at `CV_GENERATOR_URL#portal-launch`; the token is fetched meanwhile.
 * The tab posts `{ type: "cv-ready" }` once its script runs. Once both the token and `cv-ready` are in, whichever comes first, the token goes to the tab once by `postMessage`,
 * with the target origin `https://futxperform.com`. Only `cv-ready` from that tab and that origin counts. The token is never put in a URL.
 */
export const GENERATOR_ORIGIN = "https://futxperform.com";
export const GENERATOR_HASH = "#portal-launch";
export type GeneratorEnv = "production" | "staging" | "local";
export type HandoffTarget = { postMessage: (message: unknown, targetOrigin: string) => void };

/** The generator page's address with the launch marker. Any existing hash is replaced. */
export const generatorLaunchUrl = (base: string) => base.replace(/#.*$/, "") + GENERATOR_HASH;

export function createHandoff(target: HandoffTarget, env: GeneratorEnv) {
  let token: string | null = null, ready = false, sent = false;
  const deliver = () => {
    if (sent || !token || !ready) return false;
    target.postMessage({ type: "cv-token", token, env }, GENERATOR_ORIGIN);
    sent = true; token = null;
    return true;
  };
  return {
    /** The token from the portal; delivers if the tab is ready. */
    setToken(value: string) { if (!sent) token = value; return deliver(); },
    /** A message event in the admin's tab; only `cv-ready` from the opened tab and the generator origin counts. */
    receive(event: { source: unknown; origin: string; data: unknown }) {
      if (event.source !== target || event.origin !== GENERATOR_ORIGIN) return false;
      if ((event.data as { type?: unknown } | null)?.type !== "cv-ready") return false;
      ready = true;
      return deliver();
    },
    get sent() { return sent; },
  };
}
