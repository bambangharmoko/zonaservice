import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/integrations/api/client";
import { toast } from "sonner";
import { LogIn, Eye, EyeOff, ShieldAlert } from "lucide-react";
import { AppLogo } from "@/components/AppLogo";
import { ForgotPasswordDialog } from "@/components/ForgotPasswordDialog";
import { getPublicUrl } from "@/lib/appUrls";
import {
  getRateLimitStatus,
  recordRateLimitFailure,
  resetRateLimit,
  sanitizePlainText,
} from "@/lib/security";

const GENERIC_LOGIN_ERROR = "Email/username atau password tidak valid.";

export default function LoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState<number>(
    () => getRateLimitStatus("login").remainingSeconds
  );
  const navigate = useNavigate();

  const isLocked = lockSeconds > 0;
  useEffect(() => {
    if (!isLocked) return;
    const timer = window.setInterval(() => {
      const status = getRateLimitStatus("login");
      setLockSeconds(status.remainingSeconds);
      if (status.remainingSeconds <= 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLocked]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    const rl = getRateLimitStatus("login");
    if (rl.blocked) {
      setLockSeconds(rl.remainingSeconds);
      toast.error(`Terlalu banyak percobaan gagal. Coba lagi dalam ${rl.remainingSeconds} detik.`);
      return;
    }

    const cleanIdentifier = sanitizePlainText(identifier, 160);
    if (!cleanIdentifier || !password) {
      toast.error(GENERIC_LOGIN_ERROR);
      return;
    }

    setLoading(true);
    try {
      const { data: emailLookup, error: lookupErr } = await api.rpc(
        "lookup_login_email",
        { _identifier: cleanIdentifier }
      );

      if (lookupErr) {
        const failState = recordRateLimitFailure("login");
        if (failState.blocked) setLockSeconds(failState.remainingSeconds);
        throw new Error(`Gagal memeriksa akun (${lookupErr.code || "RPC_ERR"}): ${lookupErr.message}`);
      }

      if (!emailLookup) {
        const failState = recordRateLimitFailure("login");
        if (failState.blocked) setLockSeconds(failState.remainingSeconds);
        throw new Error(
          "Email atau username tidak terdaftar. Periksa kembali penulisan atau daftar akun terlebih dahulu."
        );
      }

      const { data, error } = await api.auth.signInWithPassword({
        email: emailLookup as string,
        password,
      });

      if (error || !data?.user) {
        const failState = recordRateLimitFailure("login");
        if (failState.blocked) setLockSeconds(failState.remainingSeconds);

        const rawMsg = (error?.message || "").toLowerCase();
        const errCode = (error as { code?: string; status?: number } | null)?.code || "";
        const errStatus = (error as { status?: number } | null)?.status;

        if (rawMsg.includes("invalid login credentials") || errCode === "invalid_credentials") {
          throw new Error(
            "Password yang Anda masukkan salah. Periksa kembali atau klik Lupa Password."
          );
        }
        if (rawMsg.includes("email not confirmed") || errCode === "email_not_confirmed") {
          throw new Error(
            "Email Anda belum terkonfirmasi. Cek inbox email Anda atau minta Owner menyetujui akun Anda."
          );
        }
        if (rawMsg.includes("rate limit") || rawMsg.includes("too many") || errStatus === 429) {
          throw new Error("Terlalu banyak percobaan login (HTTP 429). Tunggu beberapa menit.");
        }

        const codePrefix = errCode || (errStatus ? `HTTP ${errStatus}` : "AUTH_ERR");
        throw new Error(`Gagal login (${codePrefix}): ${error?.message || "Sesi tidak valid"}`);
      }

      const [{ data: profile }, { data: roles }] = await Promise.all([
        api
          .from("profiles")
          .select("is_approved")
          .eq("id", data.user.id)
          .maybeSingle(),
        api.from("user_roles").select("role").eq("user_id", data.user.id),
      ]);

      const roleList = (roles || []).map((r) => r.role);
      const isStaff = roleList.some((r) =>
        ["owner", "admin", "technician", "finance"].includes(r)
      );

      if (!profile?.is_approved || !isStaff) {
        await api.auth.signOut();
        const failState = recordRateLimitFailure("login");
        if (failState.blocked) setLockSeconds(failState.remainingSeconds);
        throw new Error(
          !profile?.is_approved
            ? "Akun Anda belum disetujui oleh Owner (Status: Pending Approval)."
            : "Akun Anda belum memiliki role staf aktif. Hubungi Owner untuk penetapan role."
        );
      }

      resetRateLimit("login");
      toast.success("Login berhasil!");
      navigate("/dashboard", { replace: true });
    } catch (error) {
      console.error("login error:", error);
      const message =
        error instanceof Error ? error.message : GENERIC_LOGIN_ERROR;
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#111111] font-display flex items-center justify-center p-3 sm:p-6 antialiased selection:bg-[#EE543D] selection:text-white">
      <div className="w-full max-w-[960px] rounded-[24px] bg-white border border-neutral-200/80 shadow-[0_16px_48px_rgba(17,19,24,0.08)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Editorial Photographic Panel (Desktop) */}
        <div className="hidden lg:flex lg:col-span-6 relative bg-[#111318] p-8 flex-col justify-between overflow-hidden min-h-[560px]">
          <img
            src="/images/landing/hero-technician.jpg"
            alt="Tim teknisi Zona Service Balikpapan"
            className="absolute inset-0 w-full h-full object-cover object-[70%_center]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#111318]/65 via-[#111318]/55 to-[#111318]/85" />

          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-white/15 backdrop-blur-md border border-white/25">
              <AppLogo className="h-6 w-6 rounded-md" />
              <span className="font-bold text-sm tracking-tight text-white">
                Zona<span className="text-[#FF7F6B]">Service</span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 backdrop-blur-sm border border-white/20 text-[11px] font-medium text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Sistem Online
            </span>
          </div>

          <div className="relative z-10 space-y-3">
            <span className="inline-flex items-center rounded-full bg-[#EE543D]/90 px-3 py-1 text-[11px] font-semibold text-white">
              Portal Internal Staff
            </span>
            <h2 className="text-[28px] font-medium text-white leading-[1.18] tracking-[-0.02em] text-balance">
              Kelola tiket servis, keuangan, iklan &amp; konten website dari satu dashboard.
            </h2>
            <p className="text-xs text-white/80 leading-relaxed max-w-sm">
              ZONTRA — Zona Tracking &amp; Real-Time Application untuk operasional resmi Zona Service Balikpapan.
            </p>
          </div>
        </div>

        {/* Right Clean White Form Panel */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center">
          <div className="w-full max-w-sm mx-auto">
            {/* Mobile Brand Header */}
            <div className="flex lg:hidden items-center justify-center gap-2.5 mb-6">
              <AppLogo className="h-8 w-8 rounded-lg" />
              <span className="font-bold text-lg tracking-tight text-[#111111]">
                Zona<span className="text-[#EE543D]">Service</span>
              </span>
            </div>

            <div className="mb-7 text-center lg:text-left">
              <h1 className="text-2xl sm:text-[26px] font-semibold text-[#111111] tracking-[-0.02em]">
                Login Staff
              </h1>
              <p className="text-xs sm:text-[13px] text-[#737373] mt-1.5 leading-relaxed">
                Masuk dengan akun staf terverifikasi untuk mengakses dashboard ZONTRA.
              </p>
            </div>

            {lockSeconds > 0 && (
              <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Batas percobaan tercapai. Silakan tunggu{" "}
                  <strong>{lockSeconds} detik</strong> sebelum mencoba kembali.
                </span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              {/* Identifier */}
              <div className="space-y-1.5">
                <label htmlFor="identifier" className="text-xs font-medium text-[#111111]">
                  Email atau Username
                </label>
                <input
                  id="identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Masukkan email atau username"
                  required
                  disabled={lockSeconds > 0}
                  className="w-full h-11 px-4 rounded-xl border border-neutral-200 bg-[#FAFAFA] text-[#111111] placeholder:text-neutral-400 text-sm focus:outline-none focus:bg-white focus:border-[#EE543D] focus:ring-2 focus:ring-[#EE543D]/20 transition-all disabled:opacity-50"
                />
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label htmlFor="password" className="text-xs font-medium text-[#111111]">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password"
                    required
                    disabled={lockSeconds > 0}
                    className="w-full h-11 px-4 pr-11 rounded-xl border border-neutral-200 bg-[#FAFAFA] text-[#111111] placeholder:text-neutral-400 text-sm focus:outline-none focus:bg-white focus:border-[#EE543D] focus:ring-2 focus:ring-[#EE543D]/20 transition-all disabled:opacity-50"
                  />
                  <button
                    type="button"
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-[#111111] transition-colors cursor-pointer"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label="Tampilkan atau sembunyikan password"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading || lockSeconds > 0}
                className="w-full h-11 mt-2 rounded-xl bg-[#EE543D] hover:bg-[#D9442E] active:scale-[0.99] text-white text-sm font-semibold disabled:opacity-50 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                {lockSeconds > 0
                  ? `Tunggu ${lockSeconds}s...`
                  : loading
                  ? "Memproses..."
                  : "Login"}
              </button>
            </form>

            {/* Forgot password */}
            <div className="mt-4 text-center">
              <ForgotPasswordDialog />
            </div>

            {/* Divider */}
            <div className="my-5 border-t border-neutral-100" />

            {/* Links */}
            <div className="space-y-2.5 text-center text-xs">
              <p className="text-[#737373]">
                Akun staff dibuat oleh Owner melalui menu <strong>Kelola User</strong>.
              </p>
              <div>
                <a href={getPublicUrl("/")} className="text-neutral-500 hover:text-[#111111] transition-colors">
                  ← Kembali ke Beranda
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
