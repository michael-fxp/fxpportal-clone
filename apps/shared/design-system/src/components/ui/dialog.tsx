"use client";
import type { ComponentProps, ReactNode } from "react";
import { useRef, useState, useSyncExternalStore } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "./utils";

/**
 * shadcn/ui Dialog on Radix Dialog. Differences from upstream: no Tailwind classes or icon (callers style it and draw
 * their own close button), `DialogContent` takes `overlayClassName` for its backdrop, and it returns focus to whatever
 * had it when the dialog opened (Radix returns it to a `DialogTrigger`, and these dialogs are opened by state, not by one).
 */
function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}

function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger {...props} />;
}

const noSubscribe = () => () => undefined;

/**
 * Radix's portal renders nothing on the server. A dialog that is server-rendered open (and the markup tests) is rendered in
 * place instead, and stays there after hydration so nothing remounts or loses what was typed; a dialog opened on the client
 * portals to `document.body` as upstream does.
 */
function DialogPortal({ children, ...props }: ComponentProps<typeof DialogPrimitive.Portal>) {
  const client = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [inPlace] = useState(!client);
  return inPlace ? <>{children}</> : <DialogPrimitive.Portal {...props}>{children}</DialogPrimitive.Portal>;
}

function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={cn(className)} {...props} />;
}

function DialogContent({ className, overlayClassName, children, onOpenAutoFocus, onCloseAutoFocus, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { overlayClassName?: string; children?: ReactNode }) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content className={cn(className)} {...props}
        onOpenAutoFocus={event => { opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null; onOpenAutoFocus?.(event); }}
        onCloseAutoFocus={event => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented || !opener.current?.isConnected) return;
          event.preventDefault();
          opener.current.focus();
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
