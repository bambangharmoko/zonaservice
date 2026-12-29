import { ReactNode, useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  LayoutDashboard,
  ClipboardList,
  FileBarChart,
  Users,
  LogOut,
  Briefcase,
  Archive,
  Sparkles,
  Receipt,
  Package,
  ArrowDownRight,
  DollarSign,
  FileText,
  Wifi,
  Megaphone,
  Wallet,
  Globe,
  Tags,
  Image as ImageIcon,
  PenSquare,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ProfileDialog } from "@/components/ProfileDialog";
import { NotificationBell } from "@/components/NotificationBell";
import { useStaffRealtimeNotifications } from "@/hooks/useStaffRealtimeNotifications";
import { useRealtime } from "@/contexts/RealtimeProvider";
import { AppLogo } from "./AppLogo";

const adminNavItems = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard, roles: ["owner", "admin", "finance"] as const },
  { label: "Pesanan", path: "/dashboard/orders", icon: ClipboardList, roles: ["owner", "admin", "technician", "finance"] as const },
  { label: "Tiket Teknisi", path: "/dashboard/workload", icon: Briefcase, roles: ["owner", "admin", "finance"] as const },
  { label: "Laporan", path: "/dashboard/reports", icon: FileBarChart, roles: ["owner", "admin", "finance"] as const },
  { label: "Kelola Tiket Service", path: "/dashboard/closed-tickets", icon: Archive, roles: ["owner"] as const },
  { label: "Kelola Pelanggan", path: "/dashboard/customers", icon: Users, roles: ["owner", "admin", "finance"] as const },
  { label: "Kelola User", path: "/dashboard/users", icon: Users, roles: ["owner"] as const },
];

const financeNavItems = [
  { label: "Ringkasan Keuangan", path: "/dashboard/finance", icon: LayoutDashboard, roles: ["owner", "finance"] as const },
  { label: "Buat Dokumen & Transaksi", path: "/dashboard/finance/pos", icon: Receipt, roles: ["owner", "finance"] as const },
  { label: "Kelola Dokumen", path: "/dashboard/finance/documents", icon: FileText, roles: ["owner", "finance"] as const },
  { label: "Kelola Pelanggan", path: "/dashboard/finance/customers", icon: Users, roles: ["owner", "finance"] as const },
  { label: "Stok Barang", path: "/dashboard/finance/inventory", icon: Package, roles: ["owner", "finance"] as const },
  { label: "Pengeluaran", path: "/dashboard/finance/expenses", icon: ArrowDownRight, roles: ["owner", "finance"] as const },
  { label: "Kelola Gaji & Karyawan", path: "/dashboard/finance/payroll", icon: Wallet, roles: ["owner", "finance"] as const },
];

const adsNavItems = [
  { label: "Manajemen Iklan Publik", path: "/dashboard/ads", icon: Megaphone, roles: ["owner", "admin", "finance"] as const },
];

const cmsNavItems = [
  { label: "Ringkasan CMS", path: "/dashboard/cms", icon: LayoutDashboard, roles: ["owner", "admin"] as const },
  { label: "Landing Page", path: "/dashboard/cms/landing", icon: Globe, roles: ["owner", "admin"] as const },
  { label: "Artikel Blog", path: "/dashboard/cms/blog", icon: FileText, roles: ["owner", "admin"] as const },
  { label: "Kategori Blog", path: "/dashboard/cms/categories", icon: Tags, roles: ["owner", "admin"] as const },
  { label: "Media Library", path: "/dashboard/cms/media", icon: ImageIcon, roles: ["owner", "admin"] as const },
];

export function DashboardLayout({ children }: { children: ReactNode }) {
  useStaffRealtimeNotifications();
  const { connectionStatus, lastEventAt, lastEventLabel } = useRealtime();
  const [pulseSync, setPulseSync] = useState(false);

  useEffect(() => {
    if (!lastEventAt) return;
    setPulseSync(true);
    const id = window.setTimeout(() => setPulseSync(false), 1600);
    return () => window.clearTimeout(id);
  }, [lastEventAt]);
  const { profile, hasRole, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth >= 768;
    }
    return false;
  });

  useEffect(() => {
    (window as Window & { sidebarOpen?: boolean }).sidebarOpen = sidebarOpen;
  }, [sidebarOpen]);

  useEffect(() => {
    const handleCloseSidebar = () => setSidebarOpen(false);
    window.addEventListener("close-sidebar", handleCloseSidebar);

    const handlePushNavigate = (e: Event) => {
      const target = (e as CustomEvent<string>).detail;
      if (typeof target === "string" && target.startsWith("/")) {
        navigate(target);
      }
    };
    window.addEventListener("push-navigate", handlePushNavigate);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "NOTIFICATION_CLICK" && typeof event.data?.url === "string") {
        navigate(event.data.url);
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    return () => {
      window.removeEventListener("close-sidebar", handleCloseSidebar);
      window.removeEventListener("push-navigate", handlePushNavigate);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [navigate]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/login");
  };

  const canAccessAdmin = hasRole("owner") || hasRole("admin") || hasRole("finance");
  const canAccessFinance = hasRole("owner") || hasRole("finance");
  const canAccessAds = hasRole("owner") || hasRole("admin") || hasRole("finance");
  const canAccessCms = hasRole("owner") || hasRole("admin");
  const showWorkspaceSwitcher = canAccessAdmin || canAccessFinance || canAccessAds || canAccessCms;

  const isFinanceWorkspace = location.pathname.startsWith("/dashboard/finance");
  const isAdsWorkspace = location.pathname.startsWith("/dashboard/ads") || location.pathname === "/ads";
  const isCmsWorkspace = location.pathname.startsWith("/dashboard/cms");
  const isAdminWorkspace = !isFinanceWorkspace && !isAdsWorkspace && !isCmsWorkspace;

  const currentNavItems = isFinanceWorkspace
    ? financeNavItems
    : isAdsWorkspace
    ? adsNavItems
    : isCmsWorkspace
    ? cmsNavItems
    : adminNavItems;
  const filteredNav = currentNavItems.filter((item) =>
    item.roles.some((role) => hasRole(role))
  );
  const workspaceItemCount =
    (canAccessAdmin ? 1 : 0) +
    (canAccessFinance ? 1 : 0) +
    (canAccessAds ? 1 : 0) +
    (canAccessCms ? 1 : 0);

  return (
    <div className="min-h-screen flex bg-background print:min-h-0 print:bg-transparent print:block">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40 md:hidden print:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-64 bg-sidebar text-sidebar-foreground flex flex-col transition-transform duration-300 print:hidden",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="p-4 border-b border-sidebar-border">
          <div className="flex items-center gap-2.5">
            <AppLogo className="h-7 w-7 rounded-lg shrink-0" />
            <h1 className="text-lg font-bold tracking-tight text-white">
              Zona<span className="text-[#FF7F6B]">Service</span>
            </h1>
          </div>
          <p className="text-[10px] leading-tight text-sidebar-foreground/55 mt-1">
            ZONTRA — Operational &amp; CMS Studio
          </p>
        </div>

        {/* Top-Level Workspace Switcher: Admin, Finance, Ads, CMS (hidden for Teknisi) */}
        {showWorkspaceSwitcher && (
          <div className="p-3 pb-2.5 border-b border-sidebar-border/60">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 mb-1.5 px-1 flex items-center justify-between">
              <span>Ruang Kerja</span>
              <span className="text-[9px] font-normal lowercase bg-sidebar-accent px-1.5 py-0.5 rounded-full text-sidebar-foreground/75">
                {isFinanceWorkspace
                  ? "keuangan"
                  : isAdsWorkspace
                  ? "iklan publik"
                  : isCmsWorkspace
                  ? "cms studio"
                  : "operasional"}
              </span>
            </div>
            <div
              className={cn(
                "grid p-1 bg-sidebar-accent/60 rounded-xl border border-sidebar-border text-[11px] font-medium gap-1",
                workspaceItemCount >= 4 || workspaceItemCount === 2
                  ? "grid-cols-2"
                  : workspaceItemCount === 3
                  ? "grid-cols-3"
                  : "grid-cols-1"
              )}
            >
              {canAccessAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    navigate("/dashboard");
                    if (window.innerWidth < 768) setSidebarOpen(false);
                  }}
                  className={cn(
                    "py-1.5 px-2 rounded-lg transition-all text-center flex items-center justify-center gap-1.5 min-w-0 cursor-pointer",
                    isAdminWorkspace
                      ? "bg-white text-[#111318] shadow-sm font-semibold"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  )}
                >
                  <Briefcase className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Admin</span>
                </button>
              )}
              {canAccessFinance && (
                <button
                  type="button"
                  onClick={() => {
                    navigate("/dashboard/finance");
                    if (window.innerWidth < 768) setSidebarOpen(false);
                  }}
                  className={cn(
                    "py-1.5 px-2 rounded-lg transition-all text-center flex items-center justify-center gap-1.5 min-w-0 cursor-pointer",
                    isFinanceWorkspace
                      ? "bg-emerald-600 text-white shadow-sm font-semibold"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  )}
                >
                  <DollarSign className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Finance</span>
                </button>
              )}
              {canAccessAds && (
                <button
                  type="button"
                  onClick={() => {
                    navigate("/dashboard/ads");
                    if (window.innerWidth < 768) setSidebarOpen(false);
                  }}
                  className={cn(
                    "py-1.5 px-2 rounded-lg transition-all text-center flex items-center justify-center gap-1.5 min-w-0 cursor-pointer",
                    isAdsWorkspace
                      ? "bg-violet-600 text-white shadow-sm font-semibold"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  )}
                >
                  <Megaphone className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Ads</span>
                </button>
              )}
              {canAccessCms && (
                <button
                  type="button"
                  onClick={() => {
                    navigate("/dashboard/cms");
                    if (window.innerWidth < 768) setSidebarOpen(false);
                  }}
                  className={cn(
                    "py-1.5 px-2 rounded-lg transition-all text-center flex items-center justify-center gap-1.5 min-w-0 cursor-pointer",
                    isCmsWorkspace
                      ? "bg-[#EE543D] text-white shadow-sm font-semibold"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  )}
                >
                  <PenSquare className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">CMS</span>
                </button>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {filteredNav.map((item) => {
            const isActive =
              item.path === "/dashboard"
                ? location.pathname === "/dashboard"
                : item.path === "/dashboard/finance"
                ? location.pathname === "/dashboard/finance"
                : item.path === "/dashboard/cms"
                ? location.pathname === "/dashboard/cms"
                : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setSidebarOpen(window.innerWidth >= 768 ? sidebarOpen : false)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors",
                  isActive
                    ? isFinanceWorkspace
                      ? "bg-emerald-600/20 text-emerald-300 font-semibold"
                      : isAdsWorkspace
                      ? "bg-violet-600/20 text-violet-300 font-semibold"
                      : isCmsWorkspace
                      ? "bg-[#EE543D]/20 text-[#FF8F7D] font-semibold"
                      : "bg-white/10 text-white font-semibold"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-sidebar-border">
          <div className="px-3 py-2 mb-1">
            <p className="text-sm font-medium text-sidebar-foreground truncate">{profile?.full_name}</p>
            <p className="text-xs text-sidebar-foreground/60 truncate">{profile?.email}</p>
          </div>
          <ProfileDialog />
          <button
            onClick={handleSignOut}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-destructive w-full transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Keluar
          </button>
        </div>
      </aside>

      <div
        className={cn(
          "flex-1 flex flex-col min-h-screen min-w-0 transition-all duration-300 print:min-h-0 print:block print:pl-0",
          sidebarOpen ? "md:pl-64" : "md:pl-0"
        )}
      >
        <header className="sticky top-0 z-30 flex items-center gap-3 p-3 sm:p-4 border-b border-border bg-card/95 backdrop-blur print:hidden">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="flex items-center gap-2.5 hover:bg-muted/50 p-1.5 pr-3 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Toggle Navigation"
          >
            <AppLogo className="h-7 w-7 sm:h-8 sm:w-8" />
            {!sidebarOpen && (
              <h1 className="text-lg font-bold tracking-tight text-[#111111]">
                Zona<span className="text-[#EE543D]">Service</span>
              </h1>
            )}
          </button>

          {/* Quick Top-Level Workspace switcher in topbar */}
          {showWorkspaceSwitcher && (
            <div className="flex items-center p-0.5 bg-[#F6F6F6] rounded-xl border border-neutral-200/80 text-xs">
              {canAccessAdmin && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all font-medium flex items-center gap-1.5 cursor-pointer",
                    isAdminWorkspace
                      ? "bg-[#111318] text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Pindah ke Sub-Dashboard Admin"
                >
                  <Briefcase className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Admin</span>
                </button>
              )}
              {canAccessFinance && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/finance")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all font-medium flex items-center gap-1.5 cursor-pointer",
                    isFinanceWorkspace
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Pindah ke Sub-Dashboard Keuangan"
                >
                  <DollarSign className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Finance</span>
                </button>
              )}
              {canAccessAds && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/ads")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all font-medium flex items-center gap-1.5 cursor-pointer",
                    isAdsWorkspace
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Pindah ke Manajemen Ads Publik"
                >
                  <Megaphone className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ads</span>
                </button>
              )}
              {canAccessCms && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/cms")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg transition-all font-medium flex items-center gap-1.5 cursor-pointer",
                    isCmsWorkspace
                      ? "bg-[#EE543D] text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title="Pindah ke ZONTRA CMS Studio"
                >
                  <PenSquare className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">CMS</span>
                </button>
              )}
            </div>
          )}

          {isFinanceWorkspace && (
            <Badge variant="outline" className="hidden lg:flex border-emerald-500/40 text-emerald-600 bg-emerald-500/10 text-[11px] gap-1 px-2.5 py-0.5 rounded-full">
              <DollarSign className="h-3 w-3" /> Sub-Dashboard Finance
            </Badge>
          )}
          {isAdsWorkspace && (
            <Badge variant="outline" className="hidden lg:flex border-violet-500/40 text-violet-600 bg-violet-500/10 text-[11px] gap-1 px-2.5 py-0.5 rounded-full">
              <Megaphone className="h-3 w-3" /> Manajemen Ads Publik
            </Badge>
          )}
          {isCmsWorkspace && (
            <Badge variant="outline" className="hidden lg:flex border-[#EE543D]/40 text-[#EE543D] bg-[#EE543D]/10 text-[11px] gap-1 px-2.5 py-0.5 rounded-full">
              <PenSquare className="h-3 w-3" /> CMS Studio
            </Badge>
          )}

          <div className="flex-1" />
          <div
            className={cn(
              "hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all",
              connectionStatus === "connected"
                ? pulseSync
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 shadow-sm"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            )}
            title={
              connectionStatus === "connected"
                ? `WebSocket Real-Time Aktif${lastEventLabel ? ` • Terakhir sinkron: ${lastEventLabel}` : ""}`
                : "Menghubungkan ulang WebSocket Real-Time..."
            }
          >
            <span className="relative flex h-2 w-2">
              {connectionStatus === "connected" && (
                <span
                  className={cn(
                    "absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75",
                    pulseSync ? "animate-ping" : ""
                  )}
                />
              )}
              <span
                className={cn(
                  "relative inline-flex rounded-full h-2 w-2",
                  connectionStatus === "connected" ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                )}
              />
            </span>
            <Wifi className="h-3 w-3" />
            <span>{connectionStatus === "connected" ? (pulseSync ? "Synced" : "Live") : "Sync..."}</span>
          </div>
          <NotificationBell />
        </header>

        <main className="flex-1 overflow-auto px-3 py-4 sm:px-4 md:p-6 print:overflow-visible print:p-0 min-w-0">{children}</main>
      </div>
    </div>
  );
}
