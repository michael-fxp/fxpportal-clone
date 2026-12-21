"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/** What one confirmation asks. `title` is the question, `body` the rest of the message, `confirmLabel` the action itself. */
export type ConfirmOptions = {
  /** The question, short: "Remove this parent?". */
  title: string;
  /** The rest of the message: what happens, and what does not. */
  body?: ReactNode;
  /** Names the action: "Remove parent", never "OK". */
  confirmLabel: string;
  /** `danger` for a destructive action (a red confirm button, and focus starts on Cancel). Everything else is `brand`, the default (focus starts on the confirm button). */
  tone?: "brand" | "danger";
};
/** Opens the confirmation and answers `true` when it was confirmed, `false` when it was cancelled, closed with Esc or the backdrop, or refused because another one is already open. */
export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

/** The dialog's code loads when the provider mounts (not with the shell's first bundle), so a shell that mounts the provider does not carry Radix Dialog for the first paint. */
const loadModal = () => import("./modal").then(module => module.ConfirmModal);
type Modal = Awaited<ReturnType<typeof loadModal>>;

/** The one dialog that is open: its question, how to answer it, and where focus goes back to. */
type Asking = { id: number; options: ConfirmOptions; answer: (confirmed: boolean) => void; returnTo: HTMLElement | null };

/**
 * Where focus goes back to when the dialog closes: the element that asked, or, when that element sits in a popup that closes as the question opens
 * (a dropdown option), the control that opened the popup (`aria-controls` names the popup's id).
 */
function focusTarget(): HTMLElement | null {
  const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const openers = [...document.querySelectorAll<HTMLElement>("[aria-controls]")];
  for (let node: HTMLElement | null = from; node; node = node.parentElement) {
    const id = node.id;
    const opener = id ? openers.find(entry => !node.contains(entry) && entry.getAttribute("aria-controls")!.split(/\s+/).includes(id)) : undefined;
    if (opener) return opener;
  }
  return from;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Issue #691: shows `useConfirm()`'s questions for everything below it, one at a time, drawn with `ConfirmModal`. A question asked while another is open is refused (answered `false`),
 * so a double click can run an action once at most and an open question is never replaced. If the provider unmounts with a question open, it is answered `false`.
 * If the dialog's code cannot load (a tab left open across a deploy), the question is answered `false` and the page keeps working.
 * Mount it once near the root (the app shell, beside `ToastProvider`).
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<Asking | null>(null), [modal, setModal] = useState<{ Modal: Modal } | null>(null);
  // The open question also lives in a ref: two calls in one tick must see each other before React has rendered the first.
  const open = useRef<Asking | null>(null), last = useRef(0);
  const load = useCallback(() => loadModal().then(Modal => setModal({ Modal })), []);
  const confirm = useCallback<ConfirmFn>(options => {
    if (open.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      const question: Asking = {
        id: ++last.current, options, returnTo: focusTarget(),
        answer: confirmed => {
          if (open.current !== question) return;
          open.current = null; setAsking(null); resolve(confirmed);
          // The dialog gives focus back to what had it; if that is gone (a closed popup), focus would fall to the page: send it to the control instead.
          setTimeout(() => { const target = question.returnTo; if (target?.isConnected && (!document.activeElement || document.activeElement === document.body)) target.focus(); }, 0);
        },
      };
      open.current = question;
      setAsking(question);
    });
  }, []);
  useEffect(() => { void load().catch(() => undefined); return () => open.current?.answer(false); }, [load]);
  // The first question can come before the code has loaded: load it again, and if it still cannot load, answer no.
  useEffect(() => { if (asking && !modal) load().catch(() => asking.answer(false)); }, [asking, modal, load]);

  const tone = asking?.options.tone ?? "brand", Modal = modal?.Modal;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asking && Modal && (
        <Modal key={asking.id} open title={asking.options.title} description={asking.options.body} tone={tone} confirmLabel={asking.options.confirmLabel}
          initialFocus={tone === "danger" ? "cancel" : "confirm"} onConfirm={() => asking.answer(true)} onClose={() => asking.answer(false)} />
      )}
    </ConfirmContext.Provider>
  );
}

/**
 * Issue #691: `const askConfirm = useConfirm();` then `if (await askConfirm({ title: "Disable user?", body: "They are signed out at once.", confirmLabel: "Disable user", tone: "danger" })) …`, in place of the browser's dialog.
 * Needs a `ConfirmProvider` above it. Name the function `askConfirm`, not after the browser's: a local with that name would hide the global, and the lint rule that bans the global could no longer see a stray call to it.
 */
export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm needs a ConfirmProvider above it.");
  return confirm;
}
