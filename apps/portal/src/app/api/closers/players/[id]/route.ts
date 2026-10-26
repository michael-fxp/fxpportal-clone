import { getCloserPlayer } from "@/server/closers";
import { closerDeps } from "@/server/closers-runtime";

/** One player's read-only summary. A closer can only open their own. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return getCloserPlayer(request, await closerDeps(), (await params).id);
}
