import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { LogIn, Eye, EyeOff, ShieldAlert } from "lucide-react";
import { AppLogo } from "@/components/AppLogo";
import { ForgotPasswordDialog } from "@/components/ForgotPasswordDialog";
import { CaptchaWidget, isCaptchaConfigured } from "@/components/CaptchaWidget";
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
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [lockSeconds, setLockSeconds] = useState<number>(
    () => getRateLimitStatus("login").remainingSeconds
  );
  const navigate = useNavigate();

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const status = getRateLimitStatus("login");
      setLockSeconds(status.remainingSeconds);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    const rl = getRateLimitStatus("login");
    if (rl.blocked) {
      setLockSeconds(rl.remainingSeconds);
      toast.error(`Terlalu banyak percobaan gagal. Coba lagi dalam ${rl.remainingSeconds} detik.`);
      return;
    }

    if (isCaptchaConfigured() && !captchaToken) {
      toast.error("Selesaikan verifikasi keamanan (CAPTCHA) terlebih dahulu.");
      return;
    }

    const cleanIdentifier = sanitizePlainText(identifier, 160);
    if (!cleanIdentifier || !password) {
      toast.error(GENERIC_LOGIN_ERROR);
      return;
    }

    setLoading(true);
    try {
      const { data: emailLookup, error: lookupErr } = await supabase.rpc(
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

      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailLookup as string,
        password,
        ...(captchaToken ? { options: { captchaToken } } : {}),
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
        if (rawMsg.includes("captcha") || rawMsg.includes("turnstile")) {
          throw new Error("Verifikasi CAPTCHA gagal atau kedaluwarsa. Silakan ulangi.");
        }
        if (rawMsg.includes("rate limit") || rawMsg.includes("too many") || errStatus === 429) {
          throw new Error("Terlalu banyak percobaan login (HTTP 429). Tunggu beberapa menit.");
        }

        const codePrefix = errCode || (errStatus ? `HTTP ${errStatus}` : "AUTH_ERR");
        throw new Error(`Gagal login (${codePrefix}): ${error?.message || "Sesi tidak valid"}`);
      }

      const [{ data: profile }, { data: roles }] = await Promise.all([
        supabase
          .from("profiles")
          .select("is_approved")
          .eq("id", data.user.id)
          .maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", data.user.id),
      ]);

      const roleList = (roles || []).map((r) => r.role);
      const isStaff = roleList.some((r) =>
        ["owner", "admin", "technician", "finance"].includes(r)
      );

      if (!profile?.is_approved || !isStaff) {
        await supabase.auth.signOut();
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
      setCaptchaReset((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#090d16] p-4 relative overflow-hidden">
      {/* Background grid + glow */}
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:48px_48px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-blue-600/8 rounded-full blur-[100px] pointer-events-none" />

      <div className="relative w-full max-w-sm">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <AppLogo className="h-10" />
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">Login Staff</h1>
          <p className="text-[10px] sm:text-xs text-slate-500 leading-tight mt-1 tracking-wide uppercase">
            ZONTRA — Zona Tracking &amp; Real-Time Application
          </p>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-white/8 bg-slate-900/60 backdrop-blur-xl p-6 shadow-2xl">
          {lockSeconds > 0 && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                Batas percobaan tercapai. Silakan tunggu{" "}
                <strong>{lockSeconds} detik</strong> sebelum mencoba kembali.
              </span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            {/* Identifier */}
            <div className="space-y-1.5">
              <label htmlFor="identifier" className="text-xs font-medium text-slate-400 tracking-wide">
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
                className="w-full h-10 px-3.5 rounded-lg border border-white/10 bg-white/5 text-white placeholder:text-slate-600 text-sm focus:outline-none focus:border-blue-500/60 focus:bg-white/8 transition-all disabled:opacity-50"
              />
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-xs font-medium text-slate-400 tracking-wide">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={lockSeconds > 0}
                  className="w-full h-10 px-3.5 pr-10 rounded-lg border border-white/10 bg-white/5 text-white placeholder:text-slate-600 text-sm focus:outline-none focus:border-blue-500/60 focus:bg-white/8 transition-all disabled:opacity-50"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label="Tampilkan atau sembunyikan password"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <CaptchaWidget onToken={setCaptchaToken} resetSignal={captchaReset} />

            {/* Submit */}
            <button
              type="submit"
              disabled={loading || lockSeconds > 0}
              className="w-full h-10 mt-2 rounded-lg bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50 transition-all shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2"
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
          <div className="my-4 border-t border-white/6" />

          {/* Links */}
          <div className="space-y-2 text-center text-xs">
            <div>
              <span className="text-slate-500">Belum punya akun? </span>
              <Link to="/register" className="text-blue-400 hover:text-blue-300 font-medium transition-colors">
                Daftar
              </Link>
            </div>
            <div>
              <Link to="/" className="text-slate-600 hover:text-slate-400 transition-colors">
                ← Kembali ke Beranda
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
