/**
 * Issue #769: saves a half-filled form while the player types. One request at a time and the newest answers after it, so nothing typed is left unsent and an older save never
 * follows a newer one. Each save carries this editor's `writer` and a rising `seq`; the server drops a save older than the last one it took from that writer.
 */
export type DraftStatus = "idle" | "saving" | "saved" | "failed";
export type DraftReply = { ok: true } | { ok: false; /** The server will refuse every later save too: its message. */ final?: string };
export type DraftSend<T> = (value: T, order: { writer: string; seq: number }, keepalive: boolean) => Promise<DraftReply>;

export function createDraftSaver<T>({ send, onStatus, writer, delayMs = 800, retryMs = 15_000 }: {
  send: DraftSend<T>; onStatus: (status: DraftStatus, final?: string) => void; writer: string; delayMs?: number; retryMs?: number;
}) {
  let seq = 0, waiting: { value: T } | null = null, sending: { value: T } | null = null, held = false, final = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { clearTimeout(timer); timer = undefined; };
  const later = (ms: number) => { clear(); timer = setTimeout(() => void run(false), ms); };

  /** `leaving`: the page may be going, so send now, beside a request still on its way, what the server may not have yet. */
  async function run(leaving: boolean) {
    clear();
    const current = leaving ? waiting ?? sending : sending ? null : waiting;
    if (held || final || !current) return;
    waiting = null; sending = current;
    const mine = ++seq;
    onStatus("saving");
    const reply = await send(current.value, { writer, seq: mine }, leaving).catch((): DraftReply => ({ ok: false }));
    // A newer save or a submit took over while this one was out: its answer no longer matters.
    if (held || mine !== seq) return;
    sending = null;
    if (!reply.ok && reply.final) { final = true; waiting = null; onStatus("failed", reply.final); return; }
    if (!reply.ok) { waiting ??= current; onStatus("failed"); later(retryMs); return; }
    if (!waiting) onStatus("saved");
    else if (!timer) void run(false);
  }

  return {
    change(value: T) {
      if (held || final) return;
      waiting = { value };
      later(delayMs);
    },
    leave: () => void run(true),
    /** Submit is on its way: save nothing while it is. */
    hold() { held = true; waiting = sending = null; clear(); },
    /** Submit did not go through: the answers on screen are a draft again. */
    resume(value: T) { held = false; this.change(value); },
  };
}
