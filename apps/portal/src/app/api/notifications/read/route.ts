import { z } from "zod";
import { markNotificationsRead } from "@/server/notifications";
import { noticeAnswer, withOwnNotifications } from "@/server/notifications-route";

const readSchema = z.union([z.object({ all: z.literal(true) }).strict(), z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(50) }).strict()]);

/** Marks the account's own notifications read: `{ ids }` or `{ all: true }`. IDs of another account change nothing. */
export async function POST(request: Request) {
  return withOwnNotifications(request, async (accountId, database, guardian) => {
    // Issue #605: a guardian reads the child's notices but marks nothing: the player's unread state is not the guardian's to clear (the guardian's own read state is issue #604).
    if (guardian) return noticeAnswer({ ok: true, marked: 0 });
    const input = readSchema.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return noticeAnswer({ error: "Send { ids } or { all: true }." }, 400);
    return noticeAnswer({ ok: true, marked: await markNotificationsRead(database, accountId, input.data) });
  });
}
