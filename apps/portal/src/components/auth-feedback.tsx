import { AuthNotice } from "@fxp/design-system";
import type { AuthFeedback } from "@/lib/auth-answer";

/** The form's one notice, rendered here only when it is for this action. Put it directly under the action it names. */
export function NoticeUnder({ at, notice }: { at: string; notice: AuthFeedback | null }) {
  return notice?.at === at ? <AuthNotice tone={notice.tone} title={notice.title}>{notice.text}</AuthNotice> : null;
}
