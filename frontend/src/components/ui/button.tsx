import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/45 focus-visible:border-brand disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bow-cta-gradient text-white border border-white/15",
        accent: "bow-rose-pill text-white border border-white/15",
        cyan: "bow-cyan-btn text-white border border-white/15",
        indigo: "bow-indigo-btn text-white border border-white/15",
        secondary:
          "bg-surface-raised text-ink hover:bg-surface-active border border-border-hairline",
        outline:
          "border border-border-control bg-surface-raised/85 text-ink hover:bg-surface-active hover:border-border-strong",
        ghost: "text-ink-secondary hover:bg-surface-raised hover:text-ink",
        destructive:
          "bg-[var(--bow-destructive,var(--bow-negative))] text-white hover:bg-[var(--bow-destructive-hover,var(--bow-negative))] focus-visible:ring-negative/40",
        link: "text-brand underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-3.5 py-1.5 text-sm",
        sm: "h-8 px-3 text-[13px]",
        xs: "h-7 rounded-[7px] px-2.5 text-xs",
        lg: "h-10 px-5 text-sm",
        icon: "h-8 w-8",
        "icon-sm": "h-7 w-7 rounded-[7px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
