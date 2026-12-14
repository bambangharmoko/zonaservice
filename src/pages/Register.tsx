import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { UserPlus, Eye, EyeOff, ShieldAlert, Lock } from "lucide-react";
import { AppLogo } from "@/components/AppLogo";
import { CaptchaWidget, isCaptchaConfigured } from "@/components/CaptchaWidget";
import {
  getRateLimitStatus,
  recordRateLimitFailure,
  resetRateLimit,
  sanitizePlainText,
} from "@/lib/security";

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState<number>(
    () => getRateLimitStatus("register").remainingSeconds
  );
  const navigate = useNavigate();

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds(getRateLimitStatus("register").remainingSeconds);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    const rl = getRateLimitStatus("register");
    if (rl.blocked) {
      setLockSeconds(rl.remainingSeconds);
      toast.error(`Terlalu banyak percobaan pendaftaran. Tunggu ${rl.remainingSeconds} detik.`);
      return;
    }

    if (isCaptchaConfigured() && !captchaToken) {
      toast.error("Selesaikan verifikasi keamanan (CAPTCHA) terlebih dahulu.");
      return;
    }

    const cleanName = sanitizePlainText(fullName, 120);
    const cleanUsername = sanitizePlainText(username, 60).toLowerCase().replace(/\s+/g, "");
    const cleanEmail = sanitizePlainText(email, 160).toLowerCase();

    if (!cleanName || !cleanUsername || !cleanEmail || !password) {
      toast.error("Semua kolom wajib diisi (Nama Lengkap, Username, Email, Password)!");
      return;
    }

    if (password.length < 8) {
      toast.error("Password minimal 8 karakter demi keamanan akun.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          ...(captchaToken ? { captchaToken } : {}),
          data: {
            full_name: cleanName,
            username: cleanUsername,
          },
        },
      });

      if (error) {
        const failState = recordRateLimitFailure("register");
        if (failState.blocked) setLockSeconds(failState.remainingSeconds);

        const rawMsg = (error.message || "").toLowerCase();
        const errCode = (error as { code?: string; status?: number }).code || "";
        const errStatus = (error as { status?: number }).status;

        if (
          rawMsg.includes("already registered") ||
          rawMsg.includes("already been registered") ||
          errCode === "user_already_exists" ||
          errCode === "email_exists"
        ) {
          throw new Error(
            "Email Anda sudah terdaftar. Silakan login atau gunakan Lupa Password."
          );
        }

        if (
          rawMsg.includes("duplicate") ||
          rawMsg.includes("unique") ||
          rawMsg.includes("database error saving new user")
        ) {
          throw new Error(
            "Email atau username sudah digunakan (Error: DUPLICATE_USER). Gunakan username lain atau silakan login."
          );
        }

        if (rawMsg.includes("rate limit") || rawMsg.includes("too many") || errStatus === 429) {
          throw new Error(
            "Terlalu banyak percobaan pendaftaran (HTTP 429). Silakan tunggu beberapa menit lagi."
          );
        }

        if (rawMsg.includes("captcha") || rawMsg.includes("turnstile")) {
          throw new Error(
            "Verifikasi CAPTCHA gagal atau kedaluwarsa. Silakan centang ulang CAPTCHA."
          );
        }

        if (rawMsg.includes("invalid email") || rawMsg.includes("unable to validate email")) {
          throw new Error("Format email tidak valid. Periksa kembali penulisan email Anda.");
        }

        if (rawMsg.includes("password") || errCode === "weak_password") {
          throw new Error(`Password tidak memenuhi ketentuan: ${error.message}`);
        }

        const codePrefix = errCode || (errStatus ? `HTTP ${errStatus}` : "AUTH_ERR");
        throw new Error(`Gagal mendaftar (${codePrefix}): ${error.message}`);
      }

      // Supabase returns empty identities array when Confirm Email is ON and email already exists
      if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error(
          "Email Anda sudah terdaftar. Silakan login atau gunakan Lupa Password."
        );
      }

      // Ensure pending/unapproved user does not hold an active session
      await supabase.auth.signOut().catch(() => null);
      resetRateLimit("register");

      toast.success(
        "Registrasi berhasil! Akun Anda menunggu persetujuan dan penetapan role dari Owner sebelum bisa login."
      );
      navigate("/login");
    } catch (error) {
      console.error("register error:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Gagal mendaftar. Terjadi kesalahan tidak terduga."
      );
      setCaptchaReset((n) => n + 1);
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    "w-full h-10 px-3.5 rounded-lg border border-white/10 bg-white/5 text-white placeholder:text-slate-600 text-sm focus:outline-none focus:border-blue-500/60 focus:bg-white/8 transition-all disabled:opacity-50";
  const labelClass = "text-xs font-medium text-slate-400 tracking-wide";

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#090d16] p-4 relative overflow-hidden">
      {/* Background grid + glow */}
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:48px_48px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[500px] bg-blue-600/8 rounded-full blur-[100px] pointer-events-none" />

      <div className="relative w-full max-w-sm py-8">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <AppLogo className="h-10" />
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">Registrasi Staff</h1>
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
                Batas percobaan tercapai. Tunggu <strong>{lockSeconds} detik</strong>.
              </span>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            {/* Nama Lengkap */}
            <div className="space-y-1.5">
              <label htmlFor="fullName" className={labelClass}>Nama Lengkap</label>
              <input
                id="fullName"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                disabled={lockSeconds > 0}
                placeholder="Masukkan nama lengkap"
                className={inputClass}
              />
            </div>

            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="username" className={labelClass}>Username</label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                disabled={lockSeconds > 0}
                placeholder="Masukkan username"
                className={inputClass}
              />
            </div>

            {/* Email */}
            <div className="space-y-1.5">
              <label htmlFor="email" className={labelClass}>Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={lockSeconds > 0}
                placeholder="Masukkan email"
                className={inputClass}
              />
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label htmlFor="password" className={labelClass}>Password</label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  required
                  minLength={8}
                  disabled={lockSeconds > 0}
                  className={`${inputClass} pr-10`}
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

            <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-slate-400 flex items-start gap-2">
              <Lock className="h-3.5 w-3.5 text-blue-400 shrink-0 mt-0.5" />
              <span>
                Setiap akun pendaftar baru otomatis dikunci pada status Pending hingga disetujui dan ditetapkan rolenya oleh Owner.
              </span>
            </div>

            <CaptchaWidget onToken={setCaptchaToken} resetSignal={captchaReset} />

            {/* Submit */}
            <button
              type="submit"
              disabled={loading || lockSeconds > 0}
              className="w-full h-10 mt-1 rounded-lg bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50 transition-all shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2"
            >
              <UserPlus className="h-4 w-4" />
              {lockSeconds > 0
                ? `Tunggu ${lockSeconds}s...`
                : loading
                ? "Memproses..."
                : "Daftar"}
            </button>
          </form>

          {/* Divider */}
          <div className="my-4 border-t border-white/6" />

          {/* Links */}
          <div className="space-y-2 text-center text-xs">
            <div>
              <span className="text-slate-500">Sudah punya akun? </span>
              <Link to="/login" className="text-blue-400 hover:text-blue-300 font-medium transition-colors">
                Login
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
