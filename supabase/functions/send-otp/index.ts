import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const OWNER_AUTH_EMAIL = "bambanghrmko@gmail.com";
const OTP_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

type OtpPurpose = "owner_register" | "password_reset";
type OtpAction = "request" | "verify" | "reset-password" | "confirm-email" | "delete-user";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const normalizeEmail = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) throw new Error("Email wajib diisi");
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Format email tidak valid");
  return email;
};

const normalizeOtp = (value: unknown) => {
  if (typeof value !== "string" || !/^\d{6}$/.test(value.trim())) throw new Error("Kode OTP harus 6 digit");
  return value.trim();
};

const generateOtp = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");

const MAX_OTP_REQUESTS_PER_15M = 5;

const escapeHtml = (str: string) =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const sendEmail = async (otp: string, purpose: OtpPurpose, requestedEmail: string) => {
  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  if (!RESEND_API_KEY) throw new Error("Konfigurasi email belum tersedia");

  const purposeLabel = purpose === "owner_register" ? "Registrasi Owner" : "Reset Password";
  const safeEmail = escapeHtml(requestedEmail);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: "ZONTRA - Zona Service <onboarding@resend.dev>",
      to: [OWNER_AUTH_EMAIL],
      subject: `Kode OTP ${purposeLabel} - ZONTRA`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827;">
          <h2 style="color: #2563EB; margin: 0 0 16px;">ZONTRA — Zona Service Balikpapan</h2>
          <p>Permintaan otorisasi: <strong>${purposeLabel}</strong></p>
          <p>Email akun/form: <strong>${safeEmail}</strong></p>
          <div style="background: #eff6ff; padding: 22px; text-align: center; border-radius: 8px; margin: 22px 0; border: 1px solid #bfdbfe;">
            <span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #2563EB;">${otp}</span>
          </div>
          <p style="color: #4b5563; font-size: 14px;">Kode berlaku ${OTP_TTL_MINUTES} menit dan hanya boleh diberikan jika permintaan ini disetujui.</p>
        </div>
      `,
    }),
  });

  if (!res.ok) {
    const details = await res.text();
    console.error("send OTP email failed:", details);
    throw new Error("Gagal mengirim email OTP");
  }
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const body = await req.json();

    const action = body.action as OtpAction;
    const purpose = body.purpose as OtpPurpose;
    if (!['request', 'verify', 'reset-password', 'confirm-email', 'delete-user'].includes(action)) {
      return jsonResponse({ error: "Aksi tidak valid" }, 400);
    }

    const verifyOwnerCaller = async () => {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return { error: "Akses ditolak. Token tidak ditemukan.", status: 401 as const };

      const { data: { user: caller }, error: callerError } = await admin.auth.getUser(
        authHeader.replace("Bearer ", "").trim()
      );
      if (callerError || !caller) return { error: "Token tidak valid atau kedaluwarsa.", status: 401 as const };

      const [{ data: callerProfile }, { data: callerRoles }] = await Promise.all([
        admin.from("profiles").select("is_approved").eq("id", caller.id).maybeSingle(),
        admin.from("user_roles").select("role").eq("user_id", caller.id),
      ]);
      const isCallerOwner = Boolean(
        callerProfile?.is_approved && callerRoles?.some((r: any) => r.role === "owner")
      );
      if (!isCallerOwner) {
        return { error: "Hanya Owner terverifikasi yang dapat melakukan tindakan ini.", status: 403 as const };
      }

      return { caller, status: 200 as const };
    };

    if (action === "confirm-email") {
      const authCheck = await verifyOwnerCaller();
      if ("error" in authCheck) return jsonResponse({ error: authCheck.error }, authCheck.status);

      const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
      const relaxedEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!targetUserId && !relaxedEmail) {
        return jsonResponse({ error: "User ID atau email target wajib diisi." }, 400);
      }

      const profileQuery = admin.from("profiles").select("id, is_approved, email");
      const { data: profile, error: profileError } = targetUserId
        ? await profileQuery.eq("id", targetUserId).maybeSingle()
        : await profileQuery.ilike("email", relaxedEmail).maybeSingle();

      if (profileError) throw profileError;
      if (!profile) return jsonResponse({ error: "Pengguna tidak ditemukan" }, 404);
      if (!profile.is_approved) return jsonResponse({ error: "Akun belum disetujui Owner" }, 403);

      const { data: authLookup } = await admin.auth.admin.getUserById(profile.id);
      if (authLookup?.user?.email_confirmed_at) {
        return jsonResponse({ success: true, already_confirmed: true });
      }

      const { error: confirmError } = await admin.auth.admin.updateUserById(profile.id, {
        email_confirm: true,
      });
      if (confirmError) {
        return jsonResponse(
          { error: `Gagal mengonfirmasi email di Auth: ${confirmError.message}` },
          400
        );
      }
      return jsonResponse({ success: true });
    }

    if (action === "delete-user") {
      const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
      if (!targetUserId) return jsonResponse({ error: "User ID target wajib diisi" }, 400);

      const authCheck = await verifyOwnerCaller();
      if ("error" in authCheck) return jsonResponse({ error: authCheck.error }, authCheck.status);
      const { caller } = authCheck;

      if (targetUserId === caller.id) return jsonResponse({ error: "Tidak dapat menghapus akun Anda sendiri." }, 400);

      const { data: targetRoles } = await admin.from("user_roles").select("role").eq("user_id", targetUserId);
      const isTargetOwner = targetRoles?.some((r: any) => r.role === "owner");

      if (isTargetOwner) {
        const { data: allOwners, error: countError } = await admin.from("user_roles").select("user_id").eq("role", "owner");
        if (countError) throw countError;
        if (allOwners && allOwners.length <= 1) {
          return jsonResponse({ error: "Tidak dapat menghapus Owner terakhir di sistem." }, 400);
        }
      }

      // Reassign/nullify all foreign keys referencing auth.users(id) across operational, finance, and ads tables
      const safeCleanup = async (label: string, op: PromiseLike<{ error: any }>) => {
        try {
          const { error } = await op;
          if (error) console.warn(`[delete-user] Non-fatal cleanup warning (${label}):`, error.message);
        } catch (err) {
          console.warn(`[delete-user] Cleanup exception (${label}):`, err);
        }
      };

      const { error: err1 } = await admin.from("service_orders").update({ created_by: caller.id }).eq("created_by", targetUserId);
      if (err1) throw err1;

      const { error: err2 } = await admin.from("service_orders").update({ assigned_technician: null }).eq("assigned_technician", targetUserId);
      if (err2) throw err2;

      const { error: err3 } = await admin.from("service_updates").update({ updated_by: caller.id }).eq("updated_by", targetUserId);
      if (err3) throw err3;

      const { error: err4 } = await admin.from("saved_customers").update({ created_by: caller.id }).eq("created_by", targetUserId);
      if (err4) throw err4;

      await Promise.all([
        safeCleanup("service_orders.warranty_updated_by", admin.from("service_orders").update({ warranty_updated_by: null }).eq("warranty_updated_by", targetUserId)),
        safeCleanup("finance_products.created_by", admin.from("finance_products").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("finance_stock_logs.created_by", admin.from("finance_stock_logs").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("finance_invoices.created_by", admin.from("finance_invoices").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("finance_invoices.void_by", admin.from("finance_invoices").update({ void_by: null }).eq("void_by", targetUserId)),
        safeCleanup("finance_expenses.created_by", admin.from("finance_expenses").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("finance_quotations.created_by", admin.from("finance_quotations").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("finance_settings.updated_by", admin.from("finance_settings").update({ updated_by: null }).eq("updated_by", targetUserId)),
        safeCleanup("finance_delivery_orders.created_by", admin.from("finance_delivery_orders").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("public_ads.created_by", admin.from("public_ads").update({ created_by: null }).eq("created_by", targetUserId)),
        safeCleanup("ai_settings.updated_by", admin.from("ai_settings").update({ updated_by: null }).eq("updated_by", targetUserId)),
        safeCleanup("notifications", admin.from("notifications").delete().eq("user_id", targetUserId)),
        safeCleanup("staff_push_tokens", admin.from("staff_push_tokens").delete().eq("user_id", targetUserId)),
        safeCleanup("user_roles", admin.from("user_roles").delete().eq("user_id", targetUserId)),
      ]);

      const { error: deleteError } = await admin.auth.admin.deleteUser(targetUserId);
      if (deleteError) {
        console.error("Delete user error:", deleteError);
        return jsonResponse({ error: `Gagal menghapus user: ${deleteError.message}` }, 500);
      }

      return jsonResponse({ success: true });
    }

    if (!['owner_register', 'password_reset'].includes(purpose)) {
      return jsonResponse({ error: "Tujuan OTP tidak valid" }, 400);
    }

    const email = normalizeEmail(body.email);

    if (action === "request") {
      // Block public owner self-registration OTP backdoor
      if (purpose === "owner_register") {
        return jsonResponse({ error: "Pendaftaran Owner publik dinonaktifkan demi keamanan." }, 403);
      }

      // Server-side rate limit: max 5 OTP requests per email per 15 minutes
      const fifteenMinsAgo = new Date(Date.now() - 15 * 60_000).toISOString();
      const { count: recentCount } = await admin
        .from("otp_verifications")
        .select("id", { count: "exact", head: true })
        .eq("email", email)
        .gte("created_at", fifteenMinsAgo);

      if ((recentCount ?? 0) >= MAX_OTP_REQUESTS_PER_15M) {
        return jsonResponse({ error: "Terlalu banyak permintaan OTP. Silakan tunggu 15 menit." }, 429);
      }

      if (purpose === "password_reset") {
        const { data: profile, error } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
        if (error) throw error;
        // Anti User-Enumeration: return identical generic response when email is not registered
        if (!profile) {
          return jsonResponse({ success: true });
        }
      }

      const otp = generateOtp();
      const { data: hash, error: hashError } = await admin.rpc("hash_otp", { _code: otp });
      if (hashError || !hash) throw hashError ?? new Error("Gagal membuat OTP");

      await admin
        .from("otp_verifications")
        .update({ verified_at: new Date(Date.now() - 1000).toISOString() })
        .eq("purpose", purpose)
        .eq("email", email)
        .is("verified_at", null);

      const { error: insertError } = await admin.from("otp_verifications").insert({
        purpose,
        email,
        target_email: OWNER_AUTH_EMAIL,
        code_hash: hash,
        expires_at: new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString(),
      });
      if (insertError) throw insertError;

      await sendEmail(otp, purpose, email);
      return jsonResponse({ success: true });
    }

    const otpCode = normalizeOtp(body.otp_code);
    const { data: hash, error: hashError } = await admin.rpc("hash_otp", { _code: otpCode });
    if (hashError || !hash) throw hashError ?? new Error("Gagal memvalidasi OTP");

    const { data: record, error: recordError } = await admin
      .from("otp_verifications")
      .select("id, attempts, expires_at, code_hash, verified_at")
      .eq("purpose", purpose)
      .eq("email", email)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recordError) throw recordError;
    if (!record) return jsonResponse({ error: "OTP belum diminta" }, 400);
    if (new Date(record.expires_at).getTime() < Date.now()) return jsonResponse({ error: "OTP sudah kedaluwarsa" }, 400);
    if ((record.attempts ?? 0) >= MAX_ATTEMPTS) return jsonResponse({ error: "Percobaan OTP terlalu banyak" }, 429);

    if (record.code_hash !== hash) {
      await admin.from("otp_verifications").update({ attempts: (record.attempts ?? 0) + 1 }).eq("id", record.id);
      return jsonResponse({ error: "OTP salah" }, 400);
    }

    if (action === "verify") {
      await admin.from("otp_verifications").update({ verified_at: new Date().toISOString() }).eq("id", record.id);
      return jsonResponse({ success: true });
    }

    if (purpose !== "password_reset") return jsonResponse({ error: "Aksi tidak valid untuk OTP ini" }, 400);
    const newPassword = typeof body.new_password === "string" ? body.new_password : "";
    if (newPassword.length < 6) return jsonResponse({ error: "Password minimal 6 karakter" }, 400);

    const { data: profile, error: profileError } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return jsonResponse({ error: "Email tidak ditemukan" }, 404);

    const { error: updateError } = await admin.auth.admin.updateUserById(profile.id, {
      password: newPassword,
      email_confirm: true,
    });
    if (updateError) throw updateError;

    await admin.from("otp_verifications").update({ verified_at: new Date().toISOString() }).eq("id", record.id);
    return jsonResponse({ success: true });
  } catch (error) {
    console.error("send-otp error:", error);
    const message = error instanceof Error ? error.message : "Terjadi kesalahan pada OTP";
    return jsonResponse({ error: message }, 500);
  }
});
