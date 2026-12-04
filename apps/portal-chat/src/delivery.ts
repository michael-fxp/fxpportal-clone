import { CLOSE_REMOVED, frameFor, isSide, reaches } from "./protocol";
import type { Envelope, SocketTag } from "./protocol";

/**
 * Issue #375: the room's fan-out, pure so it can be tested without the Workers runtime. A room keeps no state in memory: each socket's tag (account id and side) is its
 * hibernation attachment, so a room that wakes from hibernation on a publish delivers from the attachments alone.
 */
export type RoomSocket = { deserializeAttachment(): unknown; send(message: string): void; close?(code?: number, reason?: string): void };

/** The socket's tag, or null when the attachment is missing or malformed (that socket gets nothing). */
export function tagOf(socket: RoomSocket): SocketTag | null {
  try {
    const value = socket.deserializeAttachment() as Partial<SocketTag> | null;
    return value && typeof value.accountId === "string" && isSide(value.side) ? { accountId: value.accountId, side: value.side } : null;
  } catch { return null; }
}

/** Sends each envelope to every socket it reaches. A socket that fails to send is skipped (it is closing); the count is the frames sent. An envelope with `close` closes the sockets it reaches. */
export function deliver(sockets: Iterable<RoomSocket>, envelopes: readonly Envelope[]): number {
  let sent = 0;
  for (const socket of sockets) {
    const tag = tagOf(socket);
    if (!tag) continue;
    for (const envelope of envelopes) {
      if (!reaches(envelope.to, tag)) continue;
      try { socket.send(frameFor(envelope, tag)); sent++; } catch { /* closing socket */ }
      if (envelope.close) { try { socket.close?.(CLOSE_REMOVED, "removed"); } catch { /* already closed */ } break; }
    }
  }
  return sent;
}
