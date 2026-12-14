// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id: string;
}

const APP_ORIGIN = Deno.env.get("APP_ORIGIN") || "";
const ALL_STAFF_ROLES = ["owner", "admin", "finance", "technician"] as const;

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let str = "";
  bytes.forEach((b) => (str += String.fromCharCode(b)));
  return btoa(str).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  };
  const toSign = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(toSign));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${toSign}.${base64UrlEncode(new Uint8Array(sig))}`,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token failed: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

const jsonResp = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const resolveActorLabel = (roles: string[], fullName?: string | null) => {
  const name = (fullName || "").trim();
  const roleTag = roles.includes("owner")
    ? "Owner"
    : roles.includes("admin")
    ? "Admin"
    : roles.includes("finance")
    ? "Finance"
    : roles.includes("technician")
    ? "Teknisi"
    : "Staff";
  if (!name) return roleTag;
  if (name.toLowerCase() === roleTag.toLowerCase()) return roleTag;
  return `${name} (${roleTag})`;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResp({ error: "Method not allowed" }, 405);

  try {
    const rawJson = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);

    // 1. Detect native Supabase DB webhook vs direct invoke
    let isWebhook = false;
    let webhookRecord = null;
    let webhookOldRecord = null;
    let webhookTable = "";

    if (rawJson.type && rawJson.table && rawJson.record) {
      isWebhook = true;
      webhookRecord = rawJson.record;
      webhookOldRecord = rawJson.old_record || null;
      webhookTable = rawJson.table;

      if (webhookTable === "internal_notes" && rawJson.type === "UPDATE") {
        if (webhookOldRecord && webhookRecord.content === webhookOldRecord.content) {
          return jsonResp({ ok: true, sent: 0, message: "ignored read event" });
        }
      }
    }

    const update_id = isWebhook ? webhookRecord.id : rawJson.update_id;
    let order_id = isWebhook ? webhookRecord.order_id : rawJson.order_id;
    const ticket_number_input = rawJson.ticket_number;
    const bodyStatus = isWebhook ? webhookRecord.status : rawJson.status;
    let updated_by = isWebhook
      ? webhookRecord.user_id || webhookRecord.updated_by
      : rawJson.updated_by;

    let bodyAction = rawJson.action;
    if (isWebhook && !bodyAction) {
      if (webhookTable === "internal_notes") {
        bodyAction = rawJson.type === "INSERT" ? "note_create" : "note_update";
      } else if (webhookTable === "service_updates") {
        bodyAction = "status_update";
      }
    }

    const note_content =
      isWebhook && webhookTable === "internal_notes"
        ? webhookRecord.content
        : rawJson.note_content;
    const bodyDelayReason = rawJson.delay_reason;
    const assignedToOverride = rawJson.assigned_to || null;
    const financeEvent = rawJson.finance_event || null;

    // 2. Caller Authorization Check (supports staff JWT, service_role, or verified customer approval_token)
    const authHeader = req.headers.get("Authorization") || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (bodyAction === "customer_decision") {
      const tokenCandidate = String(rawJson.approval_token || "").trim();
      if (!tokenCandidate || (!order_id && !ticket_number_input)) {
        return jsonResp({ error: "order_id/ticket_number dan approval_token wajib diisi" }, 400);
      }
      const lookupQuery = supabase
        .from("service_orders")
        .select("id, ticket_number, approval_token, approval_status, unit_checks");
      const { data: verifyOrder } = order_id
        ? await lookupQuery.eq("id", order_id).maybeSingle()
        : await lookupQuery.eq("ticket_number", String(ticket_number_input).toUpperCase().trim()).maybeSingle();

      const storedToken =
        verifyOrder?.approval_token ||
        (verifyOrder?.unit_checks as any)?._approval_token ||
        "";
      if (!verifyOrder || !storedToken || storedToken !== tokenCandidate) {
        return jsonResp({ error: "Token persetujuan pelanggan tidak valid" }, 403);
      }
      order_id = verifyOrder.id;
      updated_by = null; // External customer action: notify all interested staff roles
    } else if (!isWebhook) {
      const isServiceCaller = Boolean(bearerToken && serviceKey && bearerToken === serviceKey);
      if (!isServiceCaller && anonKey) {
        if (!bearerToken) {
          return jsonResp({ error: "Sesi login tidak ditemukan" }, 401);
        }
        const userClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data: authData, error: authErr } = await userClient.auth.getUser();
        if (authErr || !authData?.user) {
          return jsonResp({ error: "Sesi login tidak valid" }, 401);
        }
        const [{ data: allowed }, { data: approved }] = await Promise.all([
          supabase.rpc("is_staff", { _user_id: authData.user.id }),
          supabase.rpc("is_approved", { _user_id: authData.user.id }),
        ]);
        if (!allowed || !approved) {
          return jsonResp({ error: "Akses ditolak: bukan akun staff aktif" }, 403);
        }
        updated_by = authData.user.id;
      }
    }

    if (bodyAction !== "finance_event" && bodyAction !== "customer_decision" && !order_id && !ticket_number_input) {
      return jsonResp({ error: "order_id or ticket_number required" }, 400);
    }

    // 3. Load order context if order_id / ticket_number is available
    let order: any = null;
    if (order_id || ticket_number_input) {
      const orderQuery = supabase
        .from("service_orders")
        .select("id, ticket_number, device_type, device_brand, device_model, assigned_technician, customer_name, status, unit_checks");
      const { data: fetchedOrder, error: orderError } = order_id
        ? await orderQuery.eq("id", order_id).maybeSingle()
        : await orderQuery.eq("ticket_number", String(ticket_number_input).toUpperCase().trim()).maybeSingle();
      if (orderError) throw orderError;
      order = fetchedOrder;
    }

    if (bodyAction !== "finance_event" && !order) {
      return jsonResp({ ok: true, sent: 0, message: "order not found" });
    }

    if (order && !order_id) {
      order_id = order.id;
    }

    // 4. Resolve actor identity & role (all 4 roles supported!)
    let actorRoles: string[] = [];
    let actorFullName: string | null = null;
    if (updated_by) {
      const [{ data: actorProfile }, { data: actorRoleRows }] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", updated_by).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", updated_by),
      ]);
      actorProfile && (actorFullName = actorProfile.full_name || null);
      actorRoles = (actorRoleRows || []).map((item) => item.role);
    }

    const actorIsCustomer = bodyAction === "customer_decision";
    const actorIsTechOnly =
      !actorIsCustomer &&
      actorRoles.includes("technician") &&
      !actorRoles.includes("admin") &&
      !actorRoles.includes("owner") &&
      !actorRoles.includes("finance");
    const actorName = actorIsCustomer
      ? order?.customer_name || "Pelanggan"
      : resolveActorLabel(actorRoles, actorFullName);

    let action = bodyAction;
    let status = bodyStatus || order?.status || "";
    let delayReason = bodyDelayReason;
    let editDescription = "";

    if (!action) {
      if (update_id) {
        const { data: updateData } = await supabase
          .from("service_updates")
          .select("description, status")
          .eq("id", update_id)
          .maybeSingle();
        const description = updateData?.description || "";
        status = updateData?.status || status;

        if (description.startsWith("[ALASAN TERLAMBAT]")) {
          action = "delay_reason";
          delayReason = description.replace("[ALASAN TERLAMBAT]", "").trim();
        } else if (description.startsWith("[EDIT DATA]")) {
          action = "edit_data";
          editDescription = description.replace("[EDIT DATA]", "").trim();
        } else {
          action = "status_update";
        }
      } else {
        action = "status_update";
      }
    }

    // Guard: prevent duplicate status_update push on initial ticket creation (use ticket_created instead)
    if (order_id && action === "status_update") {
      const { count, error: countError } = await supabase
        .from("service_updates")
        .select("id", { count: "exact", head: true })
        .eq("order_id", order_id);
      if (countError) throw countError;
      if (count !== null && count <= 1) {
        return jsonResp({ ok: true, sent: 0, message: "initial ticket creation handled via ticket_created" });
      }
    }

    if (action === "stale_reminder" && order?.status === "Menunggu Persetujuan Pelanggan") {
      return jsonResp({
        ok: true,
        sent: 0,
        skipped: true,
        message: "Pengingat SLA dijeda selama status Menunggu Persetujuan Pelanggan.",
      });
    }

    // 5. Fetch ALL approved staff across all 4 roles: owner, admin, finance, technician
    const { data: staffRoles, error: staffError } = await supabase
      .from("user_roles")
      .select("user_id, role")
      .in("role", [...ALL_STAFF_ROLES]);
    if (staffError) throw staffError;

    const userRolesMap: Record<string, string[]> = {};
    for (const row of staffRoles || []) {
      if (!userRolesMap[row.user_id]) userRolesMap[row.user_id] = [];
      userRolesMap[row.user_id].push(row.role);
    }

    const staffIds = Object.keys(userRolesMap);
    if (staffIds.length === 0) {
      return jsonResp({ ok: true, sent: 0, message: "no staff registered" });
    }

    const { data: approvedProfiles, error: approvedError } = await supabase
      .from("profiles")
      .select("id")
      .in("id", staffIds)
      .eq("is_approved", true);
    if (approvedError) throw approvedError;

    const effectiveAssignedTech = assignedToOverride || order?.assigned_technician || null;
    const isFinanceRelevantTicketStatus =
      status === "Menunggu Persetujuan Pelanggan" ||
      status === "Disetujui Pelanggan" ||
      status === "Siap diAmbil" ||
      status === "Cancelled";

    // 6. Precision Role Routing Matrix (with strict self-notification prevention)
    const targetUserIds = (approvedProfiles || [])
      .map((row) => row.id)
      .filter((userId) => {
        if (action === "stale_reminder") {
          return Boolean(effectiveAssignedTech && userId === effectiveAssignedTech);
        }

        // Prevent redundant self-notification for actor
        if (updated_by && userId === updated_by) {
          return false;
        }

        const roles = userRolesMap[userId] || [];
        const isOwner = roles.includes("owner");
        const isAdmin = roles.includes("admin");
        const isFinance = roles.includes("finance");
        const isTech = roles.includes("technician");
        const isAssignedTech = Boolean(effectiveAssignedTech && userId === effectiveAssignedTech);

        if (isOwner || isAdmin) {
          return true;
        }

        if (action === "finance_event") {
          if (isFinance) return true;
          if (isTech && order?.id) {
            // Assigned technician (or all technicians if ticket unassigned) gets notified on quotation/billing updates
            return effectiveAssignedTech ? isAssignedTech : true;
          }
          return false;
        }

        if (action === "customer_decision") {
          if (isFinance) return true;
          if (isTech) {
            return effectiveAssignedTech ? isAssignedTech : true;
          }
          return false;
        }

        if (action === "ticket_created") {
          if (isFinance) return true;
          if (isTech) {
            // Assigned tech if specified, otherwise broadcast to all active technicians so new job is visible immediately
            return effectiveAssignedTech ? isAssignedTech : true;
          }
          return false;
        }

        if (action === "ticket_assigned") {
          return isTech && isAssignedTech;
        }

        // General ticket events: status_update, estimate_update, delay_reason, edit_data, note_create, note_update
        if (isFinance && isFinanceRelevantTicketStatus) {
          return true;
        }

        if (isTech) {
          // Technician receives updates on their assigned ticket (including updates made by Admin/Owner/Finance)
          // Avoid broadcasting to unrelated technicians when a technician updates a ticket
          if (actorIsTechOnly) return false;
          return isAssignedTech;
        }

        return false;
      });

    if (targetUserIds.length === 0) {
      return jsonResp({ ok: true, sent: 0, message: "no matching role targets" });
    }

    let assigneeName = "Belum ditugaskan";
    if (effectiveAssignedTech) {
      const { data: assigneeProfile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", effectiveAssignedTech)
        .maybeSingle();
      if (assigneeProfile?.full_name) {
        assigneeName = assigneeProfile.full_name;
      }
    }

    const deviceLabel = order
      ? [order.device_brand, order.device_model].filter(Boolean).join(" ") || order.device_type || "Unit"
      : "";
    const ticketLabel = order?.ticket_number ? `#${order.ticket_number}` : "";

    // 7. Build tailored title, message, & role-safe deep-link URL per recipient
    const buildPayloadForUser = (userId: string) => {
      const roles = userRolesMap[userId] || [];
      const canAccessFinance = roles.includes("owner") || roles.includes("finance");
      const isAssignedTech = Boolean(effectiveAssignedTech && userId === effectiveAssignedTech);

      let userTitle = "Update Zona Service";
      let userBody = order
        ? `Ada pembaruan pada tiket ${ticketLabel} (${deviceLabel}).`
        : "Ada pembaruan dokumen keuangan.";
      let userUrl = order?.ticket_number ? `/dashboard/orders/${order.ticket_number}` : "/dashboard";
      let eventTag = `zs-${action}-${order?.id || "doc"}-${Date.now()}`;

      if (action === "ticket_created") {
        userTitle = isAssignedTech ? "🆕 Tugas Servis Baru (Untuk Anda)" : "🆕 Tiket Servis Baru Masuk";
        userBody = `${actorName} membuat tiket ${ticketLabel} (${deviceLabel} • ${order?.customer_name || "-"}) — Status: ${status || "Diterima"}${
          effectiveAssignedTech ? ` • Teknisi: ${assigneeName}` : ""
        }.`;
      } else if (action === "ticket_assigned") {
        userTitle = isAssignedTech ? "🛠️ Tiket Baru Ditugaskan ke Anda" : "👷 Penugasan Teknisi Tiket";
        userBody = isAssignedTech
          ? `${actorName} menugaskan tiket ${ticketLabel} (${deviceLabel} • ${order?.customer_name || "-"}) kepada Anda.`
          : `${actorName} menugaskan tiket ${ticketLabel} (${deviceLabel}) kepada ${assigneeName}.`;
      } else if (action === "customer_decision") {
        const isApproved = rawJson.decision === "approved" || status === "Disetujui Pelanggan";
        const quoteRef = rawJson.quotation_number ? ` (${rawJson.quotation_number})` : "";
        userTitle = isApproved
          ? "✅ Penawaran Disetujui Pelanggan"
          : "❌ Servis Dibatalkan Pelanggan";
        userBody = isApproved
          ? `${actorName} menyetujui estimasi tiket ${ticketLabel} (${deviceLabel})${quoteRef} via link WhatsApp. Siap dikerjakan teknisi!`
          : `${actorName} membatalkan servis tiket ${ticketLabel} (${deviceLabel})${quoteRef} via link WhatsApp.${
              rawJson.reason ? ` Alasan: ${rawJson.reason}` : ""
            }`;
      } else if (action === "estimate_update") {
        userTitle = "🧮 Estimasi / Diagnosa Diperbarui";
        userBody = `${actorName} memperbarui estimasi perbaikan tiket ${ticketLabel} (${deviceLabel})${
          note_content ? `: ${note_content}` : "."
        }`;
      } else if (action === "status_update") {
        userTitle = isAssignedTech ? "🔔 Update Tugas Anda" : "📋 Update Status Tiket";
        userBody = `${actorName} mengubah status tiket ${ticketLabel} (${deviceLabel}) menjadi "${status}"${
          isAssignedTech ? " (Tugas Anda)" : ""
        }.`;
      } else if (action === "delay_reason") {
        userTitle = "⏱️ Alasan Keterlambatan Update";
        userBody = `${actorName} menambahkan alasan keterlambatan pada tiket ${ticketLabel} (${deviceLabel}): ${delayReason || "-"}`;
      } else if (action === "note_create") {
        userTitle = "📝 Memo Baru Tiket";
        userBody = `${actorName} menambahkan memo pada tiket ${ticketLabel} (${deviceLabel}).`;
      } else if (action === "note_update") {
        userTitle = "📝 Update Memo Tiket";
        userBody = `${actorName} memperbarui memo pada tiket ${ticketLabel} (${deviceLabel}).`;
      } else if (action === "stale_reminder") {
        userTitle = "⚠️ Pengingat Tiket Tertunda > 24 Jam";
        userBody = isAssignedTech
          ? `Tiket ${ticketLabel} (${order?.customer_name} • ${deviceLabel}) belum diupdate > 24 jam. Mohon segera ditindaklanjuti.`
          : `[Peringatan] Tiket ${ticketLabel} (${order?.customer_name}) belum diupdate oleh ${assigneeName} > 24 jam.`;
      } else if (action === "edit_data") {
        userTitle = "✏️ Data Tiket Diperbarui";
        userBody = `${actorName} memperbarui data tiket ${ticketLabel} (${deviceLabel}): ${editDescription || "Perubahan data"}.`;
      } else if (action === "finance_event" && financeEvent) {
        const evtType = String(financeEvent.event_type || "");
        const docNumber = String(financeEvent.document_number || "");
        const customerName = String(financeEvent.customer_name || order?.customer_name || "Pelanggan");
        const docTotal = Number(financeEvent.grand_total || 0);
        const formattedTotal = docTotal > 0 ? ` (Rp ${docTotal.toLocaleString("id-ID")})` : "";
        const ticketCtx = order?.ticket_number ? ` • Tiket #${order.ticket_number}` : "";
        eventTag = `zs-fin-${evtType}-${financeEvent.document_id || docNumber || Date.now()}`;

        const financeDocUrl = String(financeEvent.finance_url || "/dashboard/finance/documents");
        userUrl = canAccessFinance
          ? financeDocUrl
          : order?.ticket_number
          ? `/dashboard/orders/${order.ticket_number}`
          : "/dashboard";

        if (evtType === "quotation_created") {
          userTitle = "📑 Surat Penawaran Baru Diterbitkan";
          userBody = `${actorName} menerbitkan penawaran ${docNumber} untuk ${customerName}${formattedTotal}${ticketCtx}.`;
        } else if (evtType === "quotation_approved") {
          userTitle = isAssignedTech
            ? "✅ Penawaran Disetujui — Lanjut Pengerjaan!"
            : "✅ Penawaran Disetujui";
          userBody = `${actorName} mengonfirmasi persetujuan penawaran ${docNumber} (${customerName})${formattedTotal}${ticketCtx}.`;
        } else if (evtType === "quotation_rejected") {
          userTitle = "❌ Penawaran Ditolak Pelanggan";
          userBody = `${actorName} menandai penawaran ${docNumber} (${customerName}) ditolak${ticketCtx}.`;
        } else if (evtType === "quotation_expired") {
          userTitle = "⌛ Penawaran Kadaluarsa (Expired)";
          userBody = `${actorName} menandai penawaran ${docNumber} (${customerName}) kadaluarsa${ticketCtx}.`;
        } else if (evtType === "invoice_created") {
          const isInv = financeEvent.document_category === "invoice" || /^ZS\/INV/i.test(docNumber);
          userTitle = isInv ? "📄 Invoice Resmi (A4) Diterbitkan" : "🧾 Struk Nota (A6) Diterbitkan";
          userBody = `${actorName} menerbitkan ${docNumber} untuk ${customerName}${formattedTotal}${ticketCtx}.`;
        } else if (evtType === "invoice_voided") {
          userTitle = "🚫 Dokumen Nota / Invoice Di-Void";
          userBody = `${actorName} membatalkan (Void) ${docNumber} (${customerName})${
            financeEvent.reason ? ` — Alasan: ${financeEvent.reason}` : ""
          }${ticketCtx}.`;
        } else if (evtType === "delivery_order_created") {
          userTitle = "🚚 Surat Jalan (A4) Diterbitkan";
          userBody = `${actorName} menerbitkan Surat Jalan ${docNumber} untuk ${customerName}${ticketCtx}.`;
        }
      }

      return { userTitle, userBody, userUrl, eventTag };
    };

    // 8. Insert internal bell notifications (notifications table)
    const dbNotifications = targetUserIds.map((userId) => {
      const { userTitle, userBody, userUrl } = buildPayloadForUser(userId);
      return {
        user_id: userId,
        title: userTitle,
        message: userBody,
        order_id: order_id || null,
        target_url: userUrl,
        is_read: false,
      };
    });

    let { error: insertError } = await supabase.from("notifications").insert(dbNotifications);
    if (insertError && /target_url/i.test(insertError.message || "")) {
      const stripped = dbNotifications.map(({ target_url: _u, ...rest }) => rest);
      const retry = await supabase.from("notifications").insert(stripped);
      insertError = retry.error;
    }
    if (insertError) {
      console.error("notify-staff-update: gagal insert notifikasi DB:", insertError);
    }

    // 9. Send Web Push via FCM HTTP v1 to active device tokens
    const { data: tokens, error: tokenError } = await supabase
      .from("staff_push_tokens")
      .select("id, fcm_token, user_id")
      .in("user_id", targetUserIds)
      .eq("is_active", true);
    if (tokenError) throw tokenError;

    if (!tokens || tokens.length === 0) {
      return jsonResp({
        ok: true,
        sent: 0,
        targets: targetUserIds.length,
        dbNotified: dbNotifications.length,
        message: "no active FCM tokens; DB notifications inserted",
      });
    }

    const saRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
    if (!saRaw) {
      return jsonResp({
        ok: true,
        sent: 0,
        targets: targetUserIds.length,
        dbNotified: dbNotifications.length,
        message: "FIREBASE_SERVICE_ACCOUNT not configured",
      });
    }

    const sa: ServiceAccount = JSON.parse(saRaw);
    const accessToken = await getAccessToken(sa);
    const projectId = sa.project_id || Deno.env.get("FIREBASE_PROJECT_ID")!;
    const invalidTokenIds: string[] = [];
    let sent = 0;

    await Promise.all(
      tokens.map(async ({ id, fcm_token, user_id }) => {
        const { userTitle, userBody, userUrl, eventTag } = buildPayloadForUser(user_id);
        const absoluteLink = APP_ORIGIN ? `${APP_ORIGIN}${userUrl}` : userUrl;

        try {
          const res = await fetch(
            `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                message: {
                  token: fcm_token,
                  data: {
                    title: userTitle,
                    body: userBody,
                    order_id: order_id || "",
                    ticket_number: order?.ticket_number || "",
                    status: status || "",
                    event_type: action || "",
                    tag: eventTag,
                    url: userUrl,
                  },
                  webpush: {
                    headers: {
                      Urgency: "high",
                    },
                    fcm_options: {
                      link: absoluteLink,
                    },
                  },
                },
              }),
            }
          );

          if (res.ok) {
            sent++;
          } else {
            const errText = await res.text();
            console.warn(`notify-staff-update: FCM gagal untuk token ${id}: ${res.status} ${errText}`);
            if (
              res.status === 404 ||
              res.status === 400 ||
              res.status === 403 ||
              /UNREGISTERED|INVALID_ARGUMENT|SENDER_ID_MISMATCH/i.test(errText)
            ) {
              invalidTokenIds.push(id);
            }
          }
        } catch (fcmErr) {
          console.error(`notify-staff-update: FCM error untuk token ${id}:`, fcmErr);
        }
      })
    );

    if (invalidTokenIds.length > 0) {
      await supabase
        .from("staff_push_tokens")
        .update({ is_active: false })
        .in("id", invalidTokenIds);
    }

    return jsonResp({
      ok: true,
      sent,
      total: tokens.length,
      targets: targetUserIds.length,
      invalidated: invalidTokenIds.length,
      dbNotified: dbNotifications.length,
    });
  } catch (err) {
    console.error("notify-staff-update error:", err);
    const msg = err instanceof Error ? err.message : "unknown error";
    return jsonResp({ error: msg }, 500);
  }
});
