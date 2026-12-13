import { cn } from "@/lib/utils";

interface AppLogoProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  className?: string;
}

export function AppLogo({ className, alt = "ZONTRA — Zona Service", ...props }: AppLogoProps) {
  return (
    <img
      src="/zontra_v2.gif"
      alt={alt}
      className={cn("object-contain", className)}
      {...props}
    />
  );
}
