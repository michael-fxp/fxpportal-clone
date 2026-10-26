import { listCloserPlayers } from "@/server/closers";
import { closerDeps } from "@/server/closers-runtime";

/** The Closer Dashboard list: a closer's own players, or every closer's for admins. */
export async function GET(request: Request) {
  return listCloserPlayers(request, await closerDeps());
}
