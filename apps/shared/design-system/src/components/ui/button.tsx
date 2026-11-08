import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "./utils";

/** shadcn/ui Button. Variants map to the design system's `.btn` classes in `styles/button.css`. */
const buttonVariants = cva("btn", {
  variants: {
    variant: { primary: "btn-primary", secondary: "btn-secondary", destructive: "btn-destructive", clear: "btn-clear" },
    size: { small: "btn-sm", medium: "", large: "btn-lg", icon: "btn-icon" },
  },
  defaultVariants: { variant: "primary", size: "medium" },
});

function Button({ className, variant, size, asChild = false, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
