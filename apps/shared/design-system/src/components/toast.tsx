"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

export type ToastTone = "success" | "error" | "info";
export type ToastSize = "sm" | "md";
export type ToastOptions = { tone?: ToastTone; size?: ToastSize; duration?: number };

/** How long a toast stays: a confirmation is a quick glance, an error is on screen a little longer. */
export const toastLife = (tone: ToastTone = "success", duration?: number) => duration ?? (tone === "success" ? 2500 : 4000);

/**
 * One floating message pill: a filled Phosphor icon (green check for `success`, yellow warning for `error`) and a short line of text. `info` (issue #139, a new notification) has the bell and is announced politely like `success`.
 * `md` is the default, `sm` is the compact one. It carries no state, so it also works in server components; `ToastProvider` shows it.
 * An `error` toast is announced as an alert; a `success` one is announced by the provider's polite live region.
 */
export function Toast({ children, tone = "success", size = "md", className }: { children: ReactNode; tone?: ToastTone; size?: ToastSize; className?: string }) {
  return (
    <div className={cx("ds-toast", `ds-toast--${size}`, `ds-toast--${tone}`, className)} role={tone === "error" ? "alert" : undefined}>
      <Icon name={tone === "error" ? "warning" : tone === "info" ? "bell" : "check-circle"} weight="fill" size={size === "sm" ? 18 : 24} className="ds-toast__icon" />
      <span className="ds-toast__text">{children}</span>
    </div>
  );
}

type Current = { id: number; message: string } & Required<Pick<ToastOptions, "tone" | "size">> & Pick<ToastOptions, "duration">;
const ToastContext = createContext<{ toast: (message: string, options?: ToastOptions) => void } | null>(null);

/**
 * Shows toasts for everything below it, one at a time at the bottom centre of the window; a new message replaces the current one.
 * Mount it once near the root (the app shell) and call `useToast()` anywhere under it.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Current | null>(null);
  const toast = useCallback((message: string, options: ToastOptions = {}) => {
    setCurrent(previous => ({ id: (previous?.id ?? 0) + 1, message, tone: options.tone ?? "success", size: options.size ?? "md", duration: options.duration }));
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setCurrent(null), toastLife(current.tone, current.duration));
    return () => clearTimeout(timer);
  }, [current]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="ds-toast-region" aria-live="polite">
        {current && <Toast key={current.id} tone={current.tone} size={current.size}>{current.message}</Toast>}
      </div>
    </ToastContext.Provider>
  );
}

/** `toast("CV link copied")`, `toast("Could not copy", { tone: "error" })`. Needs a `ToastProvider` above it. */
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast needs a ToastProvider above it.");
  return context;
}
