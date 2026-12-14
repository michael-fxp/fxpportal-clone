"use client";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * Issue #537 (PRD #535, decision 3): a value the `(app)` layout streams to the shell instead of awaiting it before the first paint (a count, the journey, the contacts).
 * The layout passes a Promise; React streams its result to the browser in the same response.
 */
export type Streamed<T> = T | Promise<T>;

const isPromise = <T,>(value: Streamed<T>): value is Promise<T> => typeof (value as { then?: unknown } | null)?.then === "function";

function Take<T>({ value, onValue }: { value: Promise<T>; onValue: (value: T) => void }) {
  const resolved = use(value);
  useEffect(() => { onValue(resolved); }, [resolved, onValue]);
  return null;
}

/**
 * A streamed value for code that needs the value itself rather than markup (a context, a badge count). `value` is undefined (and `pending` true) until it arrives; render
 * `node` somewhere in the component so it can be received. A plain value is used at once. A new Promise (a server refresh of the layout) replaces the value when it arrives.
 */
export function useStreamed<T>(value: Streamed<T>): { value: T | undefined; pending: boolean; node: ReactNode } {
  const [received, setReceived] = useState<{ value: T } | null>(null);
  const take = useCallback((next: T) => setReceived(current => current && Object.is(current.value, next) ? current : { value: next }), []);
  if (!isPromise(value)) return { value, pending: false, node: null };
  // A refreshed layout's new Promise keeps the last value on screen until its own arrives.
  return { value: received?.value, pending: received === null, node: <Suspense fallback={null}><Take value={value} onValue={take} /></Suspense> };
}

/** Markup from a streamed value, inside its own Suspense: `fallback` (a fitted Skeleton) until the value arrives, then `children(value)`. */
export function StreamedSection<T>({ value, fallback, children }: { value: Streamed<T>; fallback: ReactNode; children: (value: T) => ReactNode }) {
  if (!isPromise(value)) return <>{children(value)}</>;
  return <Suspense fallback={fallback}><Resolved value={value}>{children}</Resolved></Suspense>;
}
function Resolved<T>({ value, children }: { value: Promise<T>; children: (value: T) => ReactNode }) {
  return <>{children(use(value))}</>;
}
