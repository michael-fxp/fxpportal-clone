"use client";
import { createContext, useContext, useEffect } from "react";
import type { TrackerLive } from "@/lib/journey-tracker";

/** Issue #368: the player frame's setter for what a page publishes into the journey tracker while it is on screen. Null outside the player frame (nothing to publish to). */
export type JourneyPublish = <K extends keyof TrackerLive>(key: K, value: TrackerLive[K] | undefined) => void;
export const JourneyLiveContext = createContext<JourneyPublish | null>(null);

/**
 * Publishes one live value into the journey tracker (the payment wizard's step, the CV form's ready sections, the footage running total) and clears it when the page goes.
 * Outside the player frame it does nothing.
 */
export function useJourneyLive<K extends keyof TrackerLive>(key: K, value: TrackerLive[K] | undefined) {
  const publish = useContext(JourneyLiveContext), shown = JSON.stringify(value ?? null);
  // `shown` stands for `value`: an object rebuilt on every render with the same numbers publishes once.
  useEffect(() => { publish?.(key, value); }, [publish, key, shown]);
  useEffect(() => () => publish?.(key, undefined), [publish, key]);
}
