import { AppLogo } from "./AppLogo";

export function AppLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[radial-gradient(circle_at_top,#fff5f3_0%,#ffffff_55%)] px-6 font-display antialiased">
      <div className="flex flex-col items-center gap-5" role="status" aria-live="polite">
        <div className="relative flex h-24 w-24 items-center justify-center">
          <div className="absolute inset-0 rounded-full border-2 border-neutral-200/80" />
          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#EE543D] animate-spin" />
          <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-[0_8px_24px_rgba(17,19,24,0.08)] border border-neutral-200/70 p-2">
            <AppLogo className="h-full w-full" />
          </div>
        </div>

        <div className="text-center space-y-2">
          <p className="text-lg font-bold tracking-tight text-[#111111]">
            Zona<span className="text-[#EE543D]">Service</span>
          </p>
          <span className="inline-flex items-center gap-2 rounded-full bg-[#F6F6F6] border border-neutral-200/80 px-3.5 py-1 text-xs font-medium text-[#737373]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#EE543D] animate-pulse" />
            Memuat aplikasi...
          </span>
        </div>
      </div>
    </div>
  );
}
