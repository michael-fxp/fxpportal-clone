"use client";
import type { ComponentProps, ReactNode } from "react";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "./utils";
import { usePortalTheme } from "./portal-theme";

/**
 * shadcn/ui Dialog on Radix Dialog. Differences from upstream: no Tailwind classes or icon (callers style it and draw
 * their own close button), `DialogContent` takes `overlayClassName` for its backdrop, and it returns focus to whatever
 * had it when the dialog opened (Radix returns it to a `DialogTrigger`, and these dialogs are opened by state, not by one).
 * The overlay draws the shared scrim (`background: var(--modal-backdrop)` in the backdrop classes): a flat darken with no backdrop blur.
 */
/** Whether the dialog is open, for `DialogPortal`. */
const DialogOpen = createContext(false);

function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogOpen.Provider value={props.open ?? props.defaultOpen ?? false}><DialogPrimitive.Root {...props} /></DialogOpen.Provider>;
}

function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger {...props} />;
}

const noSubscribe = () => () => undefined;

/**
 * Radix's portal renders nothing on the server. A dialog that is open in a server render (and in the markup tests) is rendered
 * in place instead, and stays there through hydration so nothing remounts or loses what was typed; once it closes, it portals
 * to `document.body` like any dialog opened on the client, as upstream does. A closed dialog renders nothing on the server and
 * in the first client render alike, so hydration matches.
 */
function DialogPortal({ children, ...props }: ComponentProps<typeof DialogPrimitive.Portal>) {
  const client = useSyncExternalStore(noSubscribe, () => true, () => false), open = useContext(DialogOpen);
  const [inPlace, setInPlace] = useState(!client && open);
  useEffect(() => { if (!open) setInPlace(false); }, [open]);
  return inPlace ? <>{children}</> : <DialogPrimitive.Portal {...props}>{children}</DialogPrimitive.Portal>;
}

function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={cn(className)} {...props} />;
}

function DialogContent({ className, overlayClassName, children, onOpenAutoFocus, onCloseAutoFocus, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { overlayClassName?: string; children?: ReactNode }) {
  const opener = useRef<HTMLElement | null>(null), portal = usePortalTheme();
  return (
    <DialogPortal>
      {/* The scrim takes the frame's theme too, so a dark frame (the player shell) gets the dark `--modal-backdrop` over a light page. */}
      <DialogOverlay data-theme={portal["data-theme"]} className={overlayClassName} />
      <DialogPrimitive.Content data-theme={portal["data-theme"]} className={cn(portal.className, className)} {...props}
        onOpenAutoFocus={event => { opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null; onOpenAutoFocus?.(event); }}
        onCloseAutoFocus={event => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented || !opener.current?.isConnected) return;
          event.preventDefault();
          // Back to the opener without scrolling: the page stays where the user left it (QA on PR 39 saw a jump after a board drop).
          opener.current.focus({ preventScroll: true });
        }}>
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn(className)} {...props} />;
}

function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn(className)} {...props} />;
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger };
