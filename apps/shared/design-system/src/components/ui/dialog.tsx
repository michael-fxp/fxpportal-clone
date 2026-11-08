"use client";
import type { ComponentProps, ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "./utils";

/**
 * shadcn/ui Dialog on Radix Dialog. Differences from upstream: no Tailwind classes or icon (callers style it and draw
 * their own close button), and `DialogContent` takes `overlayClassName` for its backdrop.
 */
function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}

function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger {...props} />;
}

const noSubscribe = () => () => undefined;

/**
 * Radix's portal renders nothing on the server. Until the client has mounted, the dialog is rendered in place instead, so a
 * server render (and the markup tests) still show an open dialog and hydration matches; after that it moves to `document.body`.
 */
function DialogPortal({ children, ...props }: ComponentProps<typeof DialogPrimitive.Portal>) {
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  return mounted ? <DialogPrimitive.Portal {...props}>{children}</DialogPrimitive.Portal> : <>{children}</>;
}

function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={cn(className)} {...props} />;
}

function DialogContent({ className, overlayClassName, children, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { overlayClassName?: string; children?: ReactNode }) {
  return (
    <DialogPortal>
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content className={cn(className)} {...props}>{children}</DialogPrimitive.Content>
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
