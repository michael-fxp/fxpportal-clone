import { z } from "zod";
import { saveNotificationSound } from "@/server/notifications";
import { noticeAnswer, withOwnNotifications } from "@/server/notifications-route";

const settingsSchema = z.object({ sound: z.boolean() }).strict();

/** Issue #139: saves the account's own "Play a sound" setting. Strict body `{ sound: boolean }`; answers the saved value. */
export async function POST(request: Request) {
  return withOwnNotifications(request, async (accountId, database, guardian) => {
    // Issue #605: the sound setting is the player's own; a guardian is refused.
    if (guardian) return noticeAnswer({ error: "Not allowed." }, 403);
    const input = settingsSchema.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return noticeAnswer({ error: "Send { sound: true } or { sound: false }." }, 400);
    return noticeAnswer({ sound: await saveNotificationSound(database, accountId, input.data.sound) });
  });
}
