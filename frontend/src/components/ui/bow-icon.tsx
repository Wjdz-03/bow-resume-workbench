import { useId } from "react";
import { cn } from "@/lib/utils";

/** Glossy pink-coral Bow ribbon logo mark matching ui/1-3.jpeg */
export function BowRibbonIcon({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-7 w-7 shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`bowL-${uid}`}
          x1="3"
          y1="7"
          x2="18"
          y2="25"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFA9C4" />
          <stop offset="55%" stopColor="#F45D8B" />
          <stop offset="100%" stopColor="#C8295C" />
        </linearGradient>
        <linearGradient
          id={`bowR-${uid}`}
          x1="33"
          y1="7"
          x2="18"
          y2="25"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFB8CE" />
          <stop offset="55%" stopColor="#F45D8B" />
          <stop offset="100%" stopColor="#C8295C" />
        </linearGradient>
        <linearGradient
          id={`bowK-${uid}`}
          x1="14"
          y1="11"
          x2="22"
          y2="22"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFD4E2" />
          <stop offset="60%" stopColor="#FB7185" />
          <stop offset="100%" stopColor="#BE123C" />
        </linearGradient>
      </defs>
      {/* Flowing ribbon tails */}
      <path d="M15.8 19.2L10.2 31.2L14.8 28.6L16.9 30.8L18.2 20.4Z" fill="#E14675" />
      <path d="M20.2 19.2L25.8 31.2L21.2 28.6L19.1 30.8L17.8 20.4Z" fill="#BE1E52" />
      {/* Left & Right sculpted wings */}
      <path
        d="M3.5 10.6C3.5 7.7 6.8 6.0 9.4 7.5L16.5 13.0V20.4L9.2 25.0C6.6 26.4 3.5 24.6 3.5 21.8V10.6Z"
        fill={`url(#bowL-${uid})`}
      />
      <path
        d="M32.5 10.6C32.5 7.7 29.2 6.0 26.6 7.5L19.5 13.0V20.4L26.8 25.0C29.4 26.4 32.5 24.6 32.5 21.8V10.6Z"
        fill={`url(#bowR-${uid})`}
      />
      {/* Inner wing fold highlights */}
      <path
        d="M7.5 12.2L14.2 16.0L7.5 19.8"
        stroke="#FFE4EC"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28.5 12.2L21.8 16.0L28.5 19.8"
        stroke="#FFE4EC"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Center glossy bow knot */}
      <rect
        x="13.8"
        y="12.0"
        width="8.4"
        height="9.2"
        rx="3.8"
        fill={`url(#bowK-${uid})`}
        stroke="#FFE0EB"
        strokeOpacity="0.55"
        strokeWidth="1"
      />
    </svg>
  );
}
