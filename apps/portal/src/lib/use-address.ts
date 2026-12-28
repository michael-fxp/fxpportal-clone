"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Issue #862: the query string as state, for a page whose tabs, filters and open dialog live in the address. A change shows at once and is written with `replaceState`; a link
 * followed while the page is open (a notice in the bell, a card on the Dashboard) arrives through `useSearchParams` and replaces it.
 * Next reports each of our own writes back a moment later. `pending` holds them, so a late report never undoes newer typing.
 */
export function useAddress(): [URLSearchParams, (patch: Readonly<Record<string, string>>) => void] {
  const params = useSearchParams(), current = params?.toString() ?? "";
  const [query, setQuery] = useState(current), latest = useRef(current), pending = useRef<string[]>([]), seen = useRef(current);
  useEffect(() => {
    // Only an address that changed counts: a second run of this effect must not undo what the page wrote since.
    if (seen.current === current) return;
    seen.current = current;
    const own = pending.current.indexOf(current);
    if (own >= 0) { pending.current.splice(0, own + 1); return; }
    latest.current = current; setQuery(current);
  }, [current]);
  /** Sets each key to its value; "" removes it. */
  const change = useCallback((patch: Readonly<Record<string, string>>) => {
    const next = new URLSearchParams(latest.current);
    for (const [key, value] of Object.entries(patch)) if (value) next.set(key, value); else next.delete(key);
    const text = next.toString();
    if (text === latest.current) return;
    // Back where Next already is: it may report nothing, and a write left waiting would swallow a later link to the same place.
    pending.current = text === seen.current ? [] : [...pending.current, text];
    latest.current = text; setQuery(text);
    window.history.replaceState(null, "", text ? `${window.location.pathname}?${text}` : window.location.pathname);
  }, []);
  return [new URLSearchParams(query), change];
}
