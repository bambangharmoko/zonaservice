import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

interface AppLogoProps extends SVGProps<SVGSVGElement> {
  className?: string;
  alt?: string;
}

/**
 * Lightweight inline SVG ZONTRA brand emblem (< 1.5 KB, zero external GIF network cost).
 */
export function AppLogo({ className, alt = "ZONTRA — Zona Service", ...props }: AppLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label={alt}
      className={cn("object-contain select-none", className)}
      {...props}
    >
      <defs>
        <linearGradient id="zontra-logo-grad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="55%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#zontra-logo-grad)" />
      <rect x="7" y="7" width="50" height="50" rx="13" stroke="white" strokeOpacity="0.24" strokeWidth="1.5" />
      <path
        d="M19 21H45L23 43H45"
        stroke="white"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="46" cy="21" r="3" fill="#34d399" />
    </svg>
  );
}
