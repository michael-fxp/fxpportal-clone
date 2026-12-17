import { z } from "zod";
import { markGuardianNoticesRead, markNotificationsRead } from "@/server/notifications";
import { noticeAnswer, withOwnNotifications } from "@/server/notifications-route";

const readSchema = z.union([z.object({ all: z.literal(true) }).strict(), z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(50) }).strict()]);

/** Marks the account's own notifications read: `{ ids }` or `{ all: true }`. IDs of another account change nothing. */
export async function POST(request: Request) {
  return withOwnNotifications(request, async (accountId, database, guardian) => {
    const input = readSchema.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return noticeAnswer({ error: "Send { ids } or { all: true }." }, 400);
    // Issue #604: a guardian reads the child's notices for themselves: the player's own unread state is not theirs to clear.
    return noticeAnswer({ ok: true, marked: guardian ? await markGuardianNoticesRead(database, guardian, accountId, input.data) : await markNotificationsRead(database, accountId, input.data) });
  });
}
