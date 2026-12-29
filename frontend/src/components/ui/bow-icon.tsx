import { cn } from "@/lib/utils";

/** Bow brand logo (bow + arrow forming the letter B), cropped from ui/logo.jpeg */
export function BowRibbonIcon({ className }: { className?: string }) {
  return (
    <img
      src="/bow-logo.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn("h-7 w-7 shrink-0 select-none rounded-[22%] object-cover", className)}
    />
  );
}
