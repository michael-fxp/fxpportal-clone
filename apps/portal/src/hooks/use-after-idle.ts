"use client";
import { useEffect, useState } from "react";
import { afterIdle } from "@/lib/after-idle";

/** Issue #537: false on the server and through hydration, true once the browser is first idle after it (effects run after hydration). For polls, sockets and refetches. */
export function useAfterIdle(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => afterIdle(() => setReady(true)), []);
  return ready;
}
