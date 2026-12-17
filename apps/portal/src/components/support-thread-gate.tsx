"use client";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useRouter } from "@/lib/router";
import { gateAllows, gateSends } from "@/lib/support-target";

/**
 * Issue #438: while the payment gate (or the invoice details screen) holds the pages and `support_messaging` is on, the player's own team thread is the one page that shows
 * through. The server renders both: `gate` (what holds the pages) and `children` (the page, which renders nothing except on that path: `pageHeld`, `threadHeld`). The path picks
 * which one the player sees, also on a client navigation. The Messages list (where the reply emails and notices point) sends the player to the thread. Every other page, the group
 * chats and the announcements stay behind the gate.
 */
export function SupportThreadGate({ gate, children }: { gate: ReactNode; children: ReactNode }) {
  const pathname = usePathname() ?? "", router = useRouter(), to = gateSends(pathname, true);
  useEffect(() => { if (to) router.replace(to); }, [to, router]);
  if (to) return null;
  return <>{gateAllows(pathname, true) ? children : gate}</>;
}
