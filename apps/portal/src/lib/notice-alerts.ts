/**
 * Issue #139: which notifications are new since the bell mounted. Pure, so the unit tests drive it directly.
 * - The first applied load seeds every returned ID and never alerts.
 * - A mark-read reload never alerts and adds only the read IDs, so an unrelated unread arrival it finds still alerts on the next check.
 * - Any other load: new = unread items not seen yet; the alerted IDs and every read ID join the set.
 * Only the items of one response are checked (the bell asks for the newest 5).
 */
export type AlertItem = { id: string; title: string; readAt?: string | null; createdAt: string };
export type Seen = { seeded: boolean; ids: ReadonlySet<string> };
export const NO_SEEN: Seen = { seeded: false, ids: new Set() };

export function detectNew<T extends AlertItem>(seen: Seen, items: readonly T[], markRead: boolean): { seen: Seen; fresh: T[] } {
  const ids = new Set(seen.ids);
  if (!seen.seeded) { for (const item of items) ids.add(item.id); return { seen: { seeded: true, ids }, fresh: [] }; }
  for (const item of items) if (item.readAt) ids.add(item.id);
  if (markRead) return { seen: { seeded: true, ids }, fresh: [] };
  const fresh = items.filter(item => !item.readAt && !seen.ids.has(item.id));
  for (const item of fresh) ids.add(item.id);
  return { seen: { seeded: true, ids }, fresh };
}

/** The toast line: the newest new item's title, with "and N more" for the rest. */
export function alertText(fresh: readonly AlertItem[]) {
  const newest = [...fresh].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest) return "";
  return fresh.length > 1 ? `${newest.title} and ${fresh.length - 1} more` : newest.title;
}

/** Retry delays after a failed silent (post-write) reload: 5 s, 15 s, 30 s, then the poll interval. */
export const POLL_MS = 30_000;
export const retryDelay = (attempt: number) => [5_000, 15_000, 30_000][attempt] ?? POLL_MS;

export type FeedList = { unread: number; items: AlertItem[]; sound?: boolean };
type FeedDeps<L extends FeedList> = {
  load: () => Promise<L>;
  hidden: () => boolean;
  apply: (list: L, silent: boolean, sound: boolean) => void;
  fail?: (message: string) => void;
  loading?: (busy: boolean) => void;
  schedule?: (run: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

/**
 * Issue #139: the request rules of one notification list (bell or page), with no React or DOM so the tests drive it.
 * - `request(silent)`: while hidden, no GET runs; triggers coalesce into one deferred GET (silent if any of them was) that `visible()` runs.
 * - Each GET has a sequence number; a response older than the newest applied one, or started before the last mark-read (`changed()`), is dropped.
 * - A response that lands while hidden is not applied; it queues the one reload on return, keeping a pending mark-read flag.
 * - After `changed()`, the next GET is silent (no alert) until one applies, whatever triggers it. A failed silent GET retries (5 s, 15 s, 30 s, then 30 s), coalesced.
 * - `sound`: each applied GET sets it, except one started before `setSound()` (the Settings change wins).
 */
export class NoticeFeed<L extends FeedList> {
  private issued = 0; private applied = 0; private barrier = 0; private silentOwed = false;
  private deferred: { silent: boolean } | null = null;
  private soundFloor = 0; private retries = 0; private retryHandle: unknown = null;
  sound = true;
  constructor(private deps: FeedDeps<L>) {}

  request(wantSilent = false) {
    if (this.deps.hidden()) { this.defer(wantSilent); return; }
    const silent = wantSilent || this.silentOwed, seq = ++this.issued;
    this.deps.loading?.(true);
    const stale = () => seq <= this.barrier || seq < this.applied;
    return this.deps.load().then(list => {
      if (stale()) return;
      if (this.deps.hidden()) { this.defer(silent); return; }
      this.applied = seq;
      if (silent) { this.silentOwed = false; this.retries = 0; this.clearRetry(); }
      if (seq > this.soundFloor) this.sound = list.sound !== false;
      this.deps.apply(list, silent, this.sound);
    }, (error: unknown) => {
      if (stale()) return;
      if (silent || this.silentOwed) this.retry();
      else this.deps.fail?.(error instanceof Error ? error.message : String(error));
    }).finally(() => { if (seq === this.issued) this.deps.loading?.(false); });
  }
  /** A mark-read was answered OK: drop every GET started before it and reload silently. */
  changed() { this.barrier = this.issued; this.silentOwed = true; return this.request(true); }
  /** The tab became visible: run the one deferred GET. */
  visible() { if (this.deps.hidden() || !this.deferred) return; const { silent } = this.deferred; this.deferred = null; return this.request(silent); }
  setSound(sound: boolean) { this.soundFloor = this.issued; this.sound = sound; }
  dispose() { this.clearRetry(); }

  private defer(silent: boolean) { this.deferred = { silent: silent || this.silentOwed || !!this.deferred?.silent }; }
  private retry() {
    if (this.retryHandle !== null) return;
    const schedule = this.deps.schedule ?? ((run, ms) => setTimeout(run, ms));
    this.retryHandle = schedule(() => { this.retryHandle = null; void this.request(true); }, retryDelay(this.retries++));
  }
  private clearRetry() {
    if (this.retryHandle === null) return;
    (this.deps.cancel ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>)))(this.retryHandle);
    this.retryHandle = null;
  }
}
