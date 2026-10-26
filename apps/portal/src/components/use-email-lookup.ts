"use client";
import { useEffect, useState } from "react";
import { emailOk } from "@/lib/onboarding";
import { scheduleLookup } from "@/lib/email-lookup";
import type { LookupContact } from "@/lib/email-lookup";

/**
 * The contacts for the email typed in one form field. `slot` names the field ("player" or "guardian") so switching the respondent starts over even when both
 * fields hold the same address. Nothing runs until the address is valid; each change cancels the pending or running lookup, and an answer is only
 * ever returned for the address it was asked about.
 */
export function useEmailLookup(slot: string, email: string): { matches: LookupContact[]; searching: boolean } {
  const address = email.trim().toLowerCase(), active = slot !== "" && emailOk(address), key = active ? `${slot}\n${address}` : "";
  const [answer, setAnswer] = useState<{ key: string; matches: LookupContact[] }>({ key: "", matches: [] });
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!active) return;
    const cancel = scheduleLookup(address, () => setSearching(true), matches => {
      setAnswer({ key, matches });
      setSearching(false);
    });
    return () => { cancel(); setSearching(false); };
  }, [key]);

  return { matches: answer.key === key ? answer.matches : [], searching };
}
