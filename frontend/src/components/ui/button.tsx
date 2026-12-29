import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] text-[13px] font-medium transition-[background-color,border-color,color,transform,opacity] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-45 active:scale-[0.98] active:opacity-85 [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-brand text-white hover:bg-brand-hover border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.08)]",
        tinted:
          "bg-brand-soft text-accent-text hover:bg-brand-soft/80 border border-brand-border",
        secondary:
          "bg-surface-muted text-ink hover:bg-surface-muted/80 border border-transparent",
        outline:
          "border border-border-control bg-surface text-ink hover:bg-surface-muted/70 hover:border-border-strong",
        ghost: "text-ink-secondary hover:bg-surface-muted hover:text-ink",
        destructive:
          "bg-[var(--bow-destructive,var(--bow-negative))] text-white hover:bg-[var(--bow-destructive-hover,var(--bow-negative))] focus-visible:ring-negative/45 border border-transparent",
        link: "text-accent-text underline-offset-4 hover:underline active:scale-100",
        /* Safe restrained aliases for legacy call sites */
        accent:
          "bg-brand-soft text-accent-text hover:bg-brand-soft/80 border border-brand-border",
        cyan:
          "bg-info-soft text-info hover:bg-info-soft/80 border border-info-border",
        indigo:
          "bg-brand text-white hover:bg-brand-hover border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.08)]",
      },
      size: {
        default: "h-9 px-3.5 py-1.5 text-[13px]",
        sm: "h-8 px-3 text-[13px]",
        xs: "h-7 rounded-[8px] px-2.5 text-xs",
        lg: "h-10 px-5 text-sm",
        icon: "h-8 w-8",
        "icon-sm": "h-7 w-7 rounded-[8px]",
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
