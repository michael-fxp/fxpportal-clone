"use client";
import { useEffect, useState } from "react";
import { LOOKUP_DELAY_MS, scheduleLookup } from "@/lib/email-lookup";
import type { LookupContact } from "@/lib/email-lookup";
import { suggestQuery, suggestUrl } from "@/lib/contact-suggest";

/**
 * The contact suggestions for the text just typed in one form field (plan 0034). `typing` names that field and its text; null when nothing is being typed
 * (a pick, a restored draft or a switch of respondent is not typing, so none of them asks). Each change cancels the pending or running request and starts
 * the 1 second wait again, and an answer is only ever returned for the field and text it was asked about.
 */
export function useContactSuggest(typing: { field: string; text: string } | null): { matches: LookupContact[]; searching: boolean } {
  const query = typing ? suggestQuery(typing.text) : undefined, key = typing && query ? `${typing.field}\n${query}` : "";
  const [answer, setAnswer] = useState<{ key: string; matches: LookupContact[] }>({ key: "", matches: [] });
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!key || !query) return;
    const cancel = scheduleLookup(query, () => setSearching(true), matches => {
      setAnswer({ key, matches });
      setSearching(false);
    }, LOOKUP_DELAY_MS, undefined, suggestUrl);
    return () => { cancel(); setSearching(false); };
  }, [key]);

  return { matches: answer.key === key ? answer.matches : [], searching };
}
