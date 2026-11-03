/**
 * The Welcome PDF (plan 0067). A small Worker, `welcome-pdf` (apps/welcome-pdf), makes the PDF and stores it in a public R2 bucket; the portal calls it through the service
 * binding WELCOME_PDF, exactly as it calls the search engine, and gets the public link back. This is the portal's side: it sends the three values the template needs (the sign-in
 * address, the player's login email, the support text) and returns the link, or undefined when there is no PDF. It never throws: a missing setting logs `welcome_pdf_not_configured`,
 * anything else that goes wrong logs `welcome_pdf_failed`, and the approval email then goes out with the activation link only. Neither log carries an address or a name.
 */
export type WelcomePdfSettings = {
  /** The service binding to the welcome-pdf Worker; absent when the Worker is not running or not bound. */
  worker: Pick<Fetcher, "fetch"> | undefined;
  /** The portal's own address (APP_URL). The PDF shows its sign-in page. */
  baseUrl: string;
  /** SUPPORT_CONTACT: plain text such as an email and a phone number. Without it there is no PDF. */
  contact: string | undefined;
};

/** The sign-in page the PDF points the player to. */
export const portalSignInUrl = (baseUrl: string) => new URL("/login", baseUrl).href;

const log = (event: string) => console.error(JSON.stringify({ event }));
/** The internal address of the Worker. A service binding ignores the host; it only has to be a valid URL. */
const GENERATE_URL = "https://welcome-pdf.internal/generate";

/** The public link of the player's Welcome PDF, or undefined (and the reason logged) when it could not be made. */
export async function createWelcomePdf(settings: WelcomePdfSettings, playerEmail: string): Promise<string | undefined> {
  try {
    const contact = settings.contact?.trim();
    if (!settings.worker || !contact || !settings.baseUrl) { log("welcome_pdf_not_configured"); return undefined; }
    const response = await settings.worker.fetch(GENERATE_URL, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ portalUrl: portalSignInUrl(settings.baseUrl), playerEmail, contact }), signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) { log("welcome_pdf_failed"); return undefined; }
    const body = await response.json() as { url?: unknown };
    if (typeof body.url !== "string" || !/^https:\/\/[^\s]+$/.test(body.url)) { log("welcome_pdf_failed"); return undefined; }
    return body.url;
  } catch { log("welcome_pdf_failed"); return undefined; }
}
