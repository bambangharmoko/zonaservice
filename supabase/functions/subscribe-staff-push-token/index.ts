import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const ROLE_PRIORITY = ["owner", "admin", "finance", "technician"] as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const { fcm_token, user_agent, active_role } = await req.json();
    if (typeof fcm_token !== "string" || !fcm_token.trim()) {
      return jsonResponse({ error: "Token notifikasi wajib diisi" }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const admin = createClient(url, serviceKey);

    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return jsonResponse({ error: "Sesi login tidak valid" }, 401);

    const [{ data: allowed, error: allowedError }, { data: approved, error: approvedError }, { data: roleRows }] =
      await Promise.all([
        admin.rpc("is_staff", { _user_id: userData.user.id }),
        admin.rpc("is_approved", { _user_id: userData.user.id }),
        admin.from("user_roles").select("role").eq("user_id", userData.user.id),
      ]);

    if (allowedError) throw allowedError;
    if (approvedError) throw approvedError;
    if (!allowed || !approved) {
      return jsonResponse({ error: "Akun belum diizinkan menerima notifikasi staff" }, 403);
    }

    const ownedRoles = (roleRows || []).map((r: { role: string }) => String(r.role));
    const requestedRole = typeof active_role === "string" ? active_role.trim() : "";
    const resolvedActiveRole =
      (requestedRole && ownedRoles.includes(requestedRole) ? requestedRole : null) ||
      ROLE_PRIORITY.find((r) => ownedRoles.includes(r)) ||
      ownedRoles[0] ||
      null;

    const cleanToken = fcm_token.trim();
    const nowIso = new Date().toISOString();

    // Remove this device's token from any previously signed-in user to prevent cross-account leakage
    await admin.rpc("remove_push_token", { token_to_remove: cleanToken });

    // Best-effort cleanup of stale/inactive tokens older than 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    await admin
      .from("staff_push_tokens")
      .delete()
      .eq("is_active", false)
      .lt("updated_at", thirtyDaysAgo);

    const upsertRow: Record<string, unknown> = {
      user_id: userData.user.id,
      fcm_token: cleanToken,
      user_agent: typeof user_agent === "string" ? user_agent.slice(0, 500) : null,
      active_role: resolvedActiveRole,
      is_active: true,
      last_seen_at: nowIso,
    };

    let { error } = await admin.from("staff_push_tokens").upsert(upsertRow, {
      onConflict: "user_id,fcm_token",
    });

    // Graceful fallback if new columns haven't been migrated in DB yet
    if (error && /active_role|last_seen_at/i.test(error.message || "")) {
      delete upsertRow.active_role;
      delete upsertRow.last_seen_at;
      const retry = await admin.from("staff_push_tokens").upsert(upsertRow, {
        onConflict: "user_id,fcm_token",
      });
      error = retry.error;
    }

    if (error) throw error;
    return jsonResponse({ ok: true, active_role: resolvedActiveRole });
  } catch (error) {
    console.error("subscribe-staff-push-token error:", error);
    const message = error instanceof Error ? error.message : "Gagal menyimpan token notifikasi staff";
    return jsonResponse({ error: message }, 500);
  }
});
