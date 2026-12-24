import { failureMessage } from "./http";

/**
 * Issue #759: the page side of Download all. A plain download link hides why the server refused: Chrome saves nothing and says "Try to sign in to the site" for a 401, a 403 and a 404 alike.
 * So the card first asks what the ZIP will hold (`/media`), then opens the ZIP in a hidden frame. The browser saves a ZIP straight from the network, so no byte of it enters the page; a refusal
 * loads in the frame instead, where the page reads it and nothing is saved.
 */
export type MediaCheck = { missing: string[] };
export type DownloadResult = { state: "started"; missing: readonly string[] } | { state: "failed"; message: string; signIn: boolean };

/** The 401 of every staff video route: the page tells an ended session from the other refusals by it. */
export const SIGN_IN_REQUIRED = "Sign in required.";
export const DOWNLOAD_FAILED = "The files could not be downloaded.";
export const SESSION_ENDED = "Your session has ended. Sign in again, then come back here and try again.";
export const missingFilesText = (missing: readonly string[]) => `Not in the ZIP, because ${missing.length === 1 ? "this file is" : "these files are"} no longer stored: ${missing.join(", ")}.`;

/** A file went between the check and the ZIP: without this refusal the ZIP would leave it out and the card could not say so. */
export const FILES_CHANGED = "The files changed just now. Try again.";

/** The cookie the ZIP's answer sets for one download's ticket, so two tabs never read each other's. */
export const startedCookie = (ticket: string) => `fxp_zip_${ticket}=1`;

const START_TIMEOUT_MS = 60_000, POLL_MS = 200, FRAME_LIFE_MS = 10_000;

/** Opens the ZIP (`path` with its query) in a hidden frame. True once the browser has it as a download; otherwise the refusal's JSON, or "" when there is none to read. */
export function openDownload(path: string, page: Document = document): Promise<true | string> {
  return new Promise(resolve => {
    const ticket = crypto.randomUUID(), frame = page.createElement("iframe"), deadline = Date.now() + START_TIMEOUT_MS;
    const started = () => page.cookie.split("; ").includes(startedCookie(ticket));
    const settle = (outcome: true | string) => {
      clearInterval(poll);
      // The cookie can arrive just before the browser turns the frame's load into a download: removing the frame then would cancel it.
      if (outcome === true) setTimeout(() => frame.remove(), FRAME_LIFE_MS); else frame.remove();
      resolve(outcome);
    };
    const poll = setInterval(() => { if (started()) settle(true); else if (Date.now() > deadline) settle(""); }, POLL_MS);
    // A download never loads in the frame, so a load is a refusal, or the browser's own error page, which the page may not read.
    frame.addEventListener("load", () => settle(frame.contentDocument?.contentType === "application/json" ? frame.contentDocument.body.textContent ?? "" : ""));
    frame.hidden = true;
    frame.src = `${path}&ticket=${ticket}`;
    page.body.appendChild(frame);
  });
}

async function refused(response: Response): Promise<DownloadResult> {
  const message = await failureMessage(response, DOWNLOAD_FAILED), signIn = message === SIGN_IN_REQUIRED;
  return { state: "failed", message: signIn ? SESSION_ENDED : message, signIn };
}

export async function downloadMedia(videoId: string, ask: typeof fetch = fetch, open: typeof openDownload = openDownload): Promise<DownloadResult> {
  const path = `/api/videos/${encodeURIComponent(videoId)}`;
  try {
    const check = await ask(`${path}/media`, { cache: "no-store" });
    if (!check.ok) return await refused(check);
    const { missing } = await check.json() as MediaCheck, outcome = await open(`${path}/media.zip?missing=${missing.length}`);
    return outcome === true ? { state: "started", missing } : await refused(new Response(outcome));
  } catch { return { state: "failed", message: DOWNLOAD_FAILED, signIn: false }; }
}
