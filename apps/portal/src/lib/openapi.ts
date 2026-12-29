/**
 * The portal's OpenAPI 3.1 spec, built from the route files (src/app/api/**\/route.ts): one operation per exported method, the summary from the comment above it (or the
 * file's first comment). Pure: the caller reads the files. `pnpm openapi` writes src/data/openapi.json (regenerated nightly at 11 PM). Served at /docs.
 */
export type RouteSource = { file: string; source: string };
type Operation = { tags: string[]; summary: string; operationId: string; parameters?: { name: string; in: "path"; required: true; schema: { type: "string" } }[]; responses: { default: { $ref: string } } };

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
const EXPORT = new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+(${METHODS.join("|")})\\b`, "g");
const SUMMARY_MAX = 200;

/** `src/app/api/players/[id]/route.ts` → `/api/players/{id}`; route groups `(x)` drop out; `[...all]` and `[[...all]]` become `{all}`. */
export function routePath(file: string): string {
  const parts = file.replace(/\\/g, "/").replace(/^.*?src\/app\//, "").replace(/\/route\.ts$/, "").split("/").filter(part => !/^\(.*\)$/.test(part));
  return `/${parts.map(part => part.replace(/^\[+(?:\.\.\.)?([^\]]+)\]+$/, "{$1}")).join("/")}`;
}

/** The text of a `/** … *\/` comment as one line. */
const clean = (comment: string) => comment.replace(/^\/\*\*|\*\/$/g, "").split("\n").map(line => line.replace(/^\s*\*\s?/, "").trim()).join(" ").replace(/\s+/g, " ").trim();
const short = (text: string) => (text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…` : text);

/** The comment right above `index` (only whitespace between), else "". */
function commentBefore(source: string, index: number): string {
  const head = source.slice(0, index).trimEnd();
  if (!head.endsWith("*/")) return "";
  const start = head.lastIndexOf("/**");
  return start < 0 ? "" : clean(head.slice(start));
}

/** `version` is set when served (/docs), so a version bump never makes the stored spec stale. */
export function buildOpenApi(routes: readonly RouteSource[], version = "0.0.0") {
  const paths: Record<string, Record<string, Operation>> = {};
  for (const { file, source } of [...routes].sort((a, b) => routePath(a.file).localeCompare(routePath(b.file)))) {
    const path = routePath(file), params = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]!);
    const fileComment = clean(source.match(/\/\*\*[\s\S]*?\*\//)?.[0] ?? "");
    for (const match of source.matchAll(EXPORT)) {
      const method = match[1]!;
      (paths[path] ??= {})[method.toLowerCase()] = {
        tags: [path.split("/")[2] ?? "api"],
        summary: short(commentBefore(source, match.index!) || fileComment || `${method} ${path}`),
        operationId: `${method.toLowerCase()}${path.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => (next ?? "").toUpperCase())}`,
        ...(params.length ? { parameters: params.map(name => ({ name, in: "path" as const, required: true as const, schema: { type: "string" as const } })) } : {}),
        responses: { default: { $ref: "#/components/responses/Json" } },
      };
    }
  }
  return {
    openapi: "3.1.0",
    info: { title: "FUTXPERFORM Portal API", version, description: "Internal API of the portal. Session cookie auth (Better Auth); writes need the same origin. Generated from the route files." },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: { session: { type: "apiKey", in: "cookie", name: "better-auth.session_token" } },
      responses: { Json: { description: "JSON. Errors: `{ error }` with 400, 401 (signed out), 403 (role), 404, 409 (stale), 429 (rate limit)." } },
    },
    security: [{ session: [] }],
    paths,
  };
}
