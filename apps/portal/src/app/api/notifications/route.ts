import { listNotifications, NOTICE_LIMIT } from "@/server/notifications";
import { noticeAnswer, withOwnNotifications } from "@/server/notifications-route";

/** The signed-in account's own notifications, newest first (`?limit=`, at most 50), and its unread count. */
export async function GET(request: Request) {
  return withOwnNotifications(request, async (accountId, database, guardian) => {
    const limit = Number(new URL(request.url).searchParams.get("limit") ?? NOTICE_LIMIT);
    return noticeAnswer(await listNotifications(database, accountId, limit, { guardian: guardian ?? undefined }));
  });
}
