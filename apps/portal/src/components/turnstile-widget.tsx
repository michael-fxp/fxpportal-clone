"use client";
import { useEffect, useRef } from "react";

type TurnstileApi = { render: (element: HTMLElement, options: Record<string, unknown>) => string; reset: (id?: string) => void; remove: (id?: string) => void };
declare global { interface Window { turnstile?: TurnstileApi } }

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | undefined;
function loadScript() {
  loading ??= new Promise<void>((resolve, reject) => {
    if (window.turnstile) return resolve();
    const script = document.createElement("script");
    script.src = SCRIPT; script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { loading = undefined; reject(new Error("Turnstile failed to load")); };
    document.head.appendChild(script);
  });
  return loading;
}

/** Cloudflare Turnstile check. Bump `resetKey` after a submission attempt: a token works once. */
export function TurnstileWidget({ siteKey, onToken, onError, resetKey = 0 }: { siteKey: string; onToken: (token: string) => void; onError?: () => void; resetKey?: number }) {
  const host = useRef<HTMLDivElement>(null), widget = useRef<string | undefined>(undefined), callbacks = useRef({ onToken, onError });
  callbacks.current = { onToken, onError };
  useEffect(() => {
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !host.current || !window.turnstile) return;
      widget.current = window.turnstile.render(host.current, {
        sitekey: siteKey, theme: "light",
        callback: (token: string) => callbacks.current.onToken(token),
        "expired-callback": () => callbacks.current.onToken(""),
        "error-callback": () => { callbacks.current.onToken(""); callbacks.current.onError?.(); },
      });
    }).catch(() => callbacks.current.onError?.());
    return () => { cancelled = true; if (widget.current && window.turnstile) window.turnstile.remove(widget.current); widget.current = undefined; };
  }, [siteKey]);
  useEffect(() => {
    if (resetKey > 0 && widget.current && window.turnstile) { callbacks.current.onToken(""); window.turnstile.reset(widget.current); }
  }, [resetKey]);
  return <div ref={host} className="turnstile-slot" aria-label="Security check" />;
}
