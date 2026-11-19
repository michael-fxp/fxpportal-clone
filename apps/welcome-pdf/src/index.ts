import { generate, log, json } from "./generate";
import { letter } from "./letter";
import type { Env } from "./types";

/**
 * welcome-pdf (plan 0067): makes the player's Welcome PDF and stores it under `welcome/` in the portal's private R2 bucket (see generate.ts; the portal serves the file). One route, POST /generate, called by the portal through its service binding
 * WELCOME_PDF: the Worker has no public address, no route and no preview URL, so the binding is the only caller and needs no token. A Worker entry point may export handlers only,
 * so everything else lives in the other modules.
 * Issue #152 adds POST /letter: the Acceptance Letter PDF from the plan's letter snapshot, answered as bytes (letter.ts). /generate is unchanged.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path !== "/generate" && path !== "/letter") return json({ error: "Not found." }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    try { return path === "/letter" ? await letter(request) : await generate(request, env); }
    catch { log("welcome_pdf_unhandled"); return json({ error: "The PDF could not be made." }, 500); }
  },
} satisfies ExportedHandler<Env>;
