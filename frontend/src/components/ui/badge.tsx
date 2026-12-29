import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium leading-tight transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-brand text-white",
        secondary: "border-border-hairline bg-surface-muted text-ink-secondary",
        outline: "border-border-control bg-surface text-ink-secondary",
        brand: "border-brand-border bg-brand-soft text-accent-text",
        info: "border-info-border bg-info-soft text-info",
        success: "border-positive-border bg-positive-soft text-positive",
        warning: "border-warning-border bg-warning-soft text-warning",
        danger: "border-negative-border bg-negative-soft text-negative",
        muted: "border-border-hairline bg-surface-muted/70 text-ink-muted",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
