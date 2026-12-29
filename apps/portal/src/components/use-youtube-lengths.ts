"use client";
import { useEffect, useRef, useState } from "react";
import { READING, readYoutubeLength } from "@/lib/youtube-length";
import type { VideoLength } from "@/lib/youtube-length";

/**
 * Issue #877: the length of each YouTube video in `ids`, read once per video while it is in the list. An id the reader has not answered yet is not in `lengths`.
 * A video that leaves the list is forgotten and its read stops. `retry` reads one again.
 */
export function useYoutubeLengths(ids: readonly string[]) {
  const [lengths, setLengths] = useState<ReadonlyMap<string, VideoLength>>(new Map()), reads = useRef(new Map<string, AbortController>());
  // An id has no space in it, so the list is one string that changes only when the videos do.
  const wanted = [...new Set(ids)].sort().join(" ");
  function read(id: string) {
    reads.current.get(id)?.abort();
    const { signal } = reads.current.set(id, new AbortController()).get(id)!;
    void readYoutubeLength(id, signal).then(length => { if (!signal.aborted) setLengths(known => new Map(known).set(id, length)); });
  }
  useEffect(() => {
    const now = new Set(wanted.split(" ").filter(Boolean)), gone = [...reads.current.keys()].filter(id => !now.has(id));
    for (const id of gone) { reads.current.get(id)?.abort(); reads.current.delete(id); }
    if (gone.length) setLengths(known => new Map([...known].filter(([id]) => now.has(id))));
    for (const id of now) if (!reads.current.has(id)) read(id);
  }, [wanted]);
  useEffect(() => { const running = reads.current; return () => { running.forEach(control => control.abort()); running.clear(); }; }, []);
  const retry = (id: string) => { setLengths(known => new Map(known).set(id, READING)); read(id); };
  return { lengths, retry };
}
