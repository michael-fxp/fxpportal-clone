import { ACTIVE_CHILD_HEADER, isWriteMethod } from "./portal-context";

/**
 * Issue #605: the one place the child on screen reaches the server. A guardian's pages call `installActiveChildHeader(childId)` (the banner, `GuardianFrameBanner`); from then on
 * every write the page sends (a non-GET `fetch` or `XMLHttpRequest`, uploads and `FormData` included) to this site's `/api/*` carries `ACTIVE_CHILD_HEADER: <childId>`.
 * The server refuses a write whose header is not the child the cookie now picks (`resolvePortalContext`), so a switch in another tab never moves this tab's write to the other child.
 * One patch of the two browser primitives, not a header on each of the ~50 call sites: a new call site is covered without anything else changing. Reads are left alone.
 */
type Scope = { fetch: typeof fetch; XMLHttpRequest: typeof XMLHttpRequest; location: Pick<Location, "href" | "origin"> & { reload?: () => void } };
const PATCHED = Symbol.for("fxp.activeChildHeader");
type Patched = Scope & { [PATCHED]?: { childId: string } };

/** True for a write to this site's API: the requests that carry the header. */
export function carriesChild(method: string, url: string | URL, location: Pick<Location, "href" | "origin">): boolean {
  if (!isWriteMethod(method)) return false;
  try { const target = new URL(url, location.href); return target.origin === location.origin && target.pathname.startsWith("/api/"); } catch { return false; }
}

export function installActiveChildHeader(childId: string, scope: Patched = globalThis as unknown as Patched): void {
  const state = scope[PATCHED];
  // A switch always reloads the page; a re-render that names another child (a refresh after a switch in another tab) would keep this page's typed state, so reload
  // rather than let that state be saved to the other child.
  if (state) { if (state.childId !== childId) scope.location.reload?.(); return; }
  const current = scope[PATCHED] = { childId };
  const send = scope.fetch.bind(scope);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
    if (!carriesChild(init?.method ?? request?.method ?? "GET", request ? request.url : String(input), scope.location)) return send(input, init);
    const headers = new Headers(init?.headers ?? request?.headers);
    headers.set(ACTIVE_CHILD_HEADER, current.childId);
    return send(input, { ...init, headers });
  };
  const proto = scope.XMLHttpRequest?.prototype;
  if (!proto) return;
  const open = proto.open as (this: XMLHttpRequest, ...args: unknown[]) => void;
  proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    open.apply(this, args);
    if (carriesChild(String(args[0]), args[1] as string | URL, scope.location)) this.setRequestHeader(ACTIVE_CHILD_HEADER, current.childId);
  } as typeof proto.open;
}
