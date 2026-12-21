"use client";
import { Component, createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from "react";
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

/** The dialog loads on the first confirmation, so a shell that mounts the provider does not carry Radix Dialog for the pages that never ask. */
const loadModal = () => import("./modal");
const ConfirmModal = lazy(() => loadModal().then(module => ({ default: module.ConfirmModal })));

/** If the dialog's code cannot load (a tab left open across a deploy), the question is answered `false` and the page keeps working. */
class LoadFailed extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** The one dialog that is open: its question, and how to answer it. */
type Asking = { id: number; options: ConfirmOptions; answer: (confirmed: boolean) => void };

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Issue #691: shows `useConfirm()`'s questions for everything below it, one at a time, drawn with `ConfirmModal`. A question asked while another is open is refused (answered `false`),
 * so a double click can run an action once at most and an open question is never replaced. If the provider unmounts with a question open, it is answered `false`.
 * Mount it once near the root (the app shell, beside `ToastProvider`).
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<Asking | null>(null);
  // The open question also lives in a ref: two calls in one tick must see each other before React has rendered the first.
  const open = useRef<Asking | null>(null), last = useRef(0);
  const confirm = useCallback<ConfirmFn>(options => {
    if (open.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      const question: Asking = {
        id: ++last.current, options,
        answer: confirmed => { if (open.current !== question) return; open.current = null; setAsking(null); resolve(confirmed); },
      };
      open.current = question;
      setAsking(question);
    });
  }, []);
  useEffect(() => { void loadModal().catch(() => undefined); return () => open.current?.answer(false); }, []);

  const tone = asking?.options.tone ?? "brand";
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asking && (
        <LoadFailed key={asking.id} onFail={() => asking.answer(false)}>
          <Suspense fallback={null}>
            <ConfirmModal key={asking.id} open title={asking.options.title} description={asking.options.body} tone={tone} confirmLabel={asking.options.confirmLabel}
              initialFocus={tone === "danger" ? "cancel" : "confirm"} onConfirm={() => asking.answer(true)} onClose={() => asking.answer(false)} />
          </Suspense>
        </LoadFailed>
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
