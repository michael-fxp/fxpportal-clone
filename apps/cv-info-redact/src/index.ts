import { assemble } from "./assemble";
import { MAX_PDF_BYTES, REDACTOR_VERSION, Refusal, type ContactValue, type ValueKind } from "./contract";
import { redact } from "./redact";

/**
 * cv-info-redact (plan 0113): removes a player's contact details from an approved CV (POST /redact) and builds the image-only partner copy (POST /assemble).
 * Private: the portal's service binding CV_REDACT is the only caller. It stores nothing and logs event names, codes, counts and timings only, never a value or a file name.
 */
const KINDS = new Set<ValueKind>(["email", "phone", "address", "postal", "handle"]);
const headers = { "X-Redactor-Version": String(REDACTOR_VERSION) };
const error = (code: string, status: number) => Response.json({ error: code }, { status, headers });
const log = (event: string, data: Record<string, number | string> = {}) => console.log(JSON.stringify({ event, ...data }));

function parseValues(raw: unknown): ContactValue[] {
  let list: unknown;
  try { list = JSON.parse(String(raw ?? "")); } catch { throw new Refusal("invalid_request", 400); }
  if (!Array.isArray(list) || list.length > 500) throw new Refusal("invalid_request", 400);
  return list.map(v => {
    const { kind, value } = (v ?? {}) as { kind?: unknown; value?: unknown };
    if (typeof kind !== "string" || !KINDS.has(kind as ValueKind) || typeof value !== "string" || value.length > 500) throw new Refusal("invalid_request", 400);
    return { kind: kind as ValueKind, value };
  });
}

async function form(request: Request): Promise<FormData> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_PDF_BYTES + 1024 * 1024) throw new Refusal("too_large", 413);
  try { return await request.formData(); } catch { throw new Refusal("invalid_request", 400); }
}

async function handleRedact(request: Request): Promise<Response> {
  const started = Date.now();
  const data = await form(request);
  const file = data.get("file");
  if (!(file instanceof File)) throw new Refusal("invalid_request", 400);
  if (file.size > MAX_PDF_BYTES) throw new Refusal("too_large", 413);
  const values = parseValues(data.get("values"));
  const out = await redact(new Uint8Array(await file.arrayBuffer()), values);
  log("cv_redact_done", { ms: Date.now() - started, count: out.count });
  return new Response(out.pdf, { headers: { ...headers, "Content-Type": "application/pdf", "X-Redact-Count": String(out.count), "X-Page-Sizes": JSON.stringify(out.sizes) } });
}

async function handleAssemble(request: Request): Promise<Response> {
  const started = Date.now();
  const data = await form(request);
  const parts = data.getAll("pages");
  if (!parts.every(p => p instanceof File)) throw new Refusal("invalid_pages", 422);
  let sizes: unknown;
  try { sizes = JSON.parse(String(data.get("sizes") ?? "")); } catch { throw new Refusal("invalid_pages", 422); }
  const pages = await Promise.all((parts as File[]).map(async p => new Uint8Array(await p.arrayBuffer())));
  const pdf = await assemble(pages, sizes);
  log("cv_assemble_done", { ms: Date.now() - started, pages: pages.length });
  return new Response(pdf, { headers: { ...headers, "Content-Type": "application/pdf" } });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method !== "POST" || (path !== "/redact" && path !== "/assemble")) return error("not_found", 404);
    try {
      return path === "/redact" ? await handleRedact(request) : await handleAssemble(request);
    } catch (e) {
      if (e instanceof Refusal) { log("cv_redact_refused", { code: e.code }); return error(e.code, e.status); }
      log("cv_redact_unhandled");
      return error("failed", 500);
    }
  },
} satisfies ExportedHandler;
