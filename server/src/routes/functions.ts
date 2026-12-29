/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { config } from "../config";
import { sql, withUserContext, type Db } from "../db";
import {
  getAuthUser,
  getUserById,
  hasAnyRole,
  hashOtp,
  hashPassword,
  isApprovedStaff,
  type AuthUser,
} from "../auth";

const OTP_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_OTP_REQUESTS_PER_15M = 5;

function errorMessage(err: any, fallback = "Terjadi kesalahan") {
  return typeof err === "string" ? err : err?.message || fallback;
}

function fail(set: any, status: number, message: string) {
  set.status = status;
  return { error: message };
}

async function requireOwner(request: Request, set: any): Promise<AuthUser | null> {
  const user = await getAuthUser(request);
  if (!user) {
    fail(set, 401, "Akses ditolak. Token tidak ditemukan.");
    return null;
  }
  if (!user.isApproved || !hasAnyRole(user, ["owner"])) {
    fail(set, 403, "Hanya Owner terverifikasi yang dapat melakukan tindakan ini.");
    return null;
  }
  return user;
}

async function sendOtpEmail(otp: string, purpose: string, requestedEmail: string) {
  if (!config.resendApiKey) throw new Error("Konfigurasi email belum tersedia");
  const purposeLabel = purpose === "owner_register" ? "Registrasi Owner" : "Reset Password";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.resendApiKey}` },
    body: JSON.stringify({
      from: config.resendFrom,
      to: [config.ownerAuthEmail],
      subject: `Kode OTP ${purposeLabel} - ZONTRA`,
      html: `<div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="color: #2563EB; margin: 0 0 16px;">ZONTRA — Zona Service Balikpapan</h2>
        <p>Permintaan otorisasi: <strong>${purposeLabel}</strong></p>
        <p>Email akun/form: <strong>${esc(requestedEmail)}</strong></p>
        <div style="background:#eff6ff;padding:22px;text-align:center;border-radius:8px;margin:22px 0;border:1px solid #bfdbfe;">
          <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#2563EB;">${otp}</span>
        </div>
        <p style="color:#4b5563;font-size:14px;">Kode berlaku ${OTP_TTL_MINUTES} menit dan hanya boleh diberikan jika permintaan ini disetujui.</p>
      </div>`,
    }),
  });
  if (!res.ok) {
    console.error("[OTP] Resend error:", await res.text());
    throw new Error("Gagal mengirim email OTP");
  }
}

async function handleSendOtp(body: any, request: Request, set: any) {
  const action = body?.action;
  const purpose = body?.purpose;
  const validActions = ["request", "verify", "reset-password", "confirm-email", "delete-user"];
  if (!validActions.includes(action)) return fail(set, 400, "Aksi tidak valid");

  try {
    if (action === "confirm-email") {
      const owner = await requireOwner(request, set);
      if (!owner) return set.status === 401 ? { error: "Akses ditolak. Token tidak ditemukan." } : { error: "Hanya Owner terverifikasi yang dapat melakukan tindakan ini." };
      const targetId = typeof body?.userId === "string" ? body.userId : "";
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      const [profile] = targetId
        ? await sql`SELECT id FROM public.profiles WHERE id = ${targetId} LIMIT 1`
        : await sql`SELECT id FROM public.profiles WHERE lower(email) = ${email} LIMIT 1`;
      if (!profile) return fail(set, 404, "Pengguna tidak ditemukan");
      await withUserContext(owner.id, async (tx) => {
        await tx`UPDATE public.users SET email_confirmed_at = NOW(), updated_at = NOW() WHERE id = ${profile.id}`;
      });
      return { success: true };
    }

    if (action === "delete-user") {
      const owner = await requireOwner(request, set);
      if (!owner) return set.status === 401 ? { error: "Akses ditolak. Token tidak ditemukan." } : { error: "Hanya Owner terverifikasi yang dapat melakukan tindakan ini." };
      const targetId = typeof body?.userId === "string" ? body.userId : "";
      if (!targetId) return fail(set, 400, "User ID target wajib diisi.");
      if (targetId === owner.id) return fail(set, 400, "Tidak dapat menghapus akun Anda sendiri.");
      const roles = await sql<{ role: string }[]>`SELECT role FROM public.user_roles WHERE user_id = ${targetId}`;
      if (roles.some((r) => r.role === "owner")) {
        const owners = await sql<{ user_id: string }[]>`
          SELECT ur.user_id FROM public.user_roles ur
          JOIN public.profiles p ON p.id = ur.user_id
          WHERE ur.role = 'owner'::public.app_role AND p.is_approved = TRUE
        `;
        if (owners.length <= 1) return fail(set, 400, "Tidak dapat menghapus Owner terakhir di sistem.");
      }
      await withUserContext(owner.id, async (tx) => {
        await tx`UPDATE public.service_orders SET created_by = ${owner.id} WHERE created_by = ${targetId}`;
        await tx`UPDATE public.service_orders SET assigned_technician = NULL WHERE assigned_technician = ${targetId}`;
        await tx`UPDATE public.service_orders SET warranty_updated_by = NULL WHERE warranty_updated_by = ${targetId}`;
        await tx`UPDATE public.service_updates SET updated_by = ${owner.id} WHERE updated_by = ${targetId}`;
        await tx`UPDATE public.saved_customers SET created_by = ${owner.id} WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_products SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_stock_logs SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_invoices SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_invoices SET void_by = NULL WHERE void_by = ${targetId}`;
        await tx`UPDATE public.finance_expenses SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_quotations SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.finance_settings SET updated_by = NULL WHERE updated_by = ${targetId}`;
        await tx`UPDATE public.finance_delivery_orders SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`UPDATE public.public_ads SET created_by = NULL WHERE created_by = ${targetId}`;
        await tx`DELETE FROM public.notifications WHERE user_id = ${targetId}`;
        await tx`DELETE FROM public.user_roles WHERE user_id = ${targetId}`;
        await tx`DELETE FROM public.users WHERE id = ${targetId}`;
      });
      return { success: true };
    }

    if (!["owner_register", "password_reset"].includes(purpose)) return fail(set, 400, "Tujuan OTP tidak valid");
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(set, 400, "Email wajib diisi / format email tidak valid");

    if (action === "request") {
      if (purpose === "owner_register") return fail(set, 403, "Pendaftaran Owner publik dinonaktifkan demi keamanan.");
      const fifteenAgo = new Date(Date.now() - 15 * 60_000);
      const [countRow] = await sql<{ count: string }[]>`
        SELECT COUNT(*)::text AS count FROM public.otp_verifications
        WHERE email = ${email} AND created_at >= ${fifteenAgo.toISOString()}
      `;
      if (Number(countRow?.count || 0) >= MAX_OTP_REQUESTS_PER_15M) {
        return fail(set, 429, "Terlalu banyak permintaan OTP. Silakan tunggu 15 menit.");
      }
      if (purpose === "password_reset") {
        const [profile] = await sql`SELECT id FROM public.profiles WHERE lower(email) = ${email} LIMIT 1`;
        if (!profile) return { success: true };
      }
      const otp = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const hash = hashOtp(otp);
      await sql`
        UPDATE public.otp_verifications SET verified_at = NOW()
        WHERE purpose = ${purpose} AND email = ${email} AND verified_at IS NULL
      `;
      await sql`
        INSERT INTO public.otp_verifications (purpose, email, target_email, code_hash, expires_at)
        VALUES (${purpose}, ${email}, ${config.ownerAuthEmail}, ${hash}, ${new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString()})
      `;
      await sendOtpEmail(otp, purpose, email);
      return { success: true };
    }

    const otpCode = typeof body?.otp_code === "string" ? body.otp_code.trim() : "";
    if (!/^\d{6}$/.test(otpCode)) return fail(set, 400, "Kode OTP harus 6 digit");
    const hash = hashOtp(otpCode);
    const [record] = await sql<
      { id: string; attempts: number; expires_at: string | Date; code_hash: string; verified_at: string | Date | null }[]
    >`
      SELECT id, attempts, expires_at, code_hash, verified_at
      FROM public.otp_verifications
      WHERE purpose = ${purpose} AND email = ${email}
      ORDER BY created_at DESC LIMIT 1
    `;
    if (!record) return fail(set, 400, "OTP belum diminta");
    if (new Date(record.expires_at).getTime() < Date.now()) return fail(set, 400, "OTP sudah kedaluwarsa");
    if ((record.attempts ?? 0) >= MAX_ATTEMPTS) return fail(set, 429, "Percobaan OTP terlalu banyak");
    if (record.code_hash !== hash) {
      await sql`UPDATE public.otp_verifications SET attempts = attempts + 1 WHERE id = ${record.id}`;
      return fail(set, 400, "OTP salah");
    }
    if (action === "verify") {
      await sql`UPDATE public.otp_verifications SET verified_at = NOW() WHERE id = ${record.id}`;
      return { success: true };
    }
    if (purpose !== "password_reset") return fail(set, 400, "Aksi tidak valid untuk OTP ini");
    const newPassword = typeof body?.new_password === "string" ? body.new_password : "";
    if (newPassword.length < 6) return fail(set, 400, "Password minimal 6 karakter");
    const [profile] = await sql<{ id: string }[]>`SELECT id FROM public.profiles WHERE lower(email) = ${email} LIMIT 1`;
    if (!profile) return fail(set, 404, "Email tidak ditemukan");
    const pwHash = await hashPassword(newPassword);
    await withUserContext(null, async (tx) => {
      await tx`UPDATE public.users SET password_hash = ${pwHash}, email_confirmed_at = COALESCE(email_confirmed_at, NOW()), updated_at = NOW() WHERE id = ${profile.id}`;
      await tx`UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE user_id = ${profile.id} AND revoked_at IS NULL`;
      await tx`UPDATE public.otp_verifications SET verified_at = NOW() WHERE id = ${record.id}`;
    });
    return { success: true };
  } catch (err: any) {
    console.error("[send-otp] error:", err);
    return fail(set, 500, errorMessage(err, "Terjadi kesalahan pada OTP"));
  }
}

function requireText(value: unknown, field: string, max = 500) {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`${field} wajib diisi`);
  return value.trim().slice(0, max);
}

function optText(value: unknown, max = 500): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

async function handleCreateServiceOrder(body: any, request: Request, set: any) {
  try {
    const user = await getAuthUser(request);
    if (!user) return fail(set, 401, "Sesi login tidak ditemukan");
    if (!user || !isApprovedStaff(user) || !hasAnyRole(user, ["owner", "admin"])) {
      return fail(set, 403, "Akun belum punya izin membuat tiket");
    }
    const orderId = typeof body?.order_id === "string" && body.order_id ? body.order_id : randomUUID();
    const unitChecks = body?.unit_checks && typeof body.unit_checks === "object" ? body.unit_checks : {};
    let assignedTech: string | null = optText(body?.assigned_technician, 64);
    const warrantyLinkedId = optText(body?.warranty_linked_ticket_id, 64);
    if (!assignedTech && warrantyLinkedId) {
      const [orig] = await sql<{ assigned_technician: string | null }[]>`
        SELECT assigned_technician FROM public.service_orders WHERE id = ${warrantyLinkedId} LIMIT 1
      `;
      if (orig?.assigned_technician) assignedTech = orig.assigned_technician;
    }
    const serviceType = requireText(body?.service_type, "Tipe servis", 80);
    const isInstallType = serviceType.includes("Install");
    const initialStatus = isInstallType ? "Perbaikan" : "Diterima";

    const result = await withUserContext(user.id, async (tx) => {
      const existing = await tx<{ id: string; ticket_number: string; created_by: string }[]>`
        SELECT id, ticket_number, created_by FROM public.service_orders WHERE id = ${orderId} LIMIT 1
      `;
      if (existing[0]) {
        if (existing[0].created_by === user.id) return { existing: existing[0] };
        throw new Error("Order ID sudah digunakan");
      }
      const [order] = await tx<{ id: string; ticket_number: string }[]>`
        INSERT INTO public.service_orders (
          id, ticket_number, customer_name, customer_phone, customer_email,
          device_type, device_brand, device_model, device_password, damage_description,
          unit_condition, unit_accessories, unit_checks, service_type, notes, serial_number,
          saved_customer_id, warranty_linked_ticket_id, assigned_technician, created_by
        ) VALUES (
          ${orderId}, '', ${requireText(body?.customer_name, "Nama pelanggan", 160)},
          ${requireText(body?.customer_phone, "Nomor HP", 60)}, ${optText(body?.customer_email, 160)},
          ${requireText(body?.device_type, "Jenis device", 120)}, ${requireText(body?.device_brand, "Brand", 120)},
          ${requireText(body?.device_model, "Model", 160)}, ${optText(body?.device_password, 160)},
          ${optText(body?.damage_description, 2000)}, ${requireText(body?.unit_condition, "Kondisi unit", 500)},
          ${optText(body?.unit_accessories, 1000)}, ${sql.json(unitChecks)}, ${serviceType},
          ${optText(body?.notes, 2000)}, ${optText(body?.serial_number, 160)},
          ${optText(body?.saved_customer_id, 64)}, ${warrantyLinkedId}, ${assignedTech}, ${user.id}
        )
        RETURNING id, ticket_number
      `;
      await tx`
        INSERT INTO public.service_updates (order_id, status, description, updated_by)
        VALUES (${order.id}, ${initialStatus}, ${isInstallType ? "Unit diterima untuk install" : "Unit diterima"}, ${user.id})
      `;
      return { order };
    });
    const out = (result as any).order || (result as any).existing;
    return { ok: true, order: { id: out.id, ticket_number: out.ticket_number } };
  } catch (err: any) {
    console.error("[create-service-order] error:", err);
    return fail(set, 500, errorMessage(err, "Gagal membuat tiket"));
  }
}

async function handleNotifyStaffUpdate(body: any, request: Request, set: any) {
  try {
    const user = await getAuthUser(request);
    if (!user || !isApprovedStaff(user)) return fail(set, 401, "Sesi login tidak valid");
    const action = body?.action || "stale_reminder";
    const orderId = typeof body?.order_id === "string" ? body.order_id : "";
    if (action === "stale_reminder") {
      if (!orderId) return fail(set, 400, "order_id wajib diisi");
      const [order] = await sql<
        { id: string; ticket_number: string; device_brand: string | null; device_model: string | null; assigned_technician: string | null; created_by: string | null }[]
      >`
        SELECT id, ticket_number, device_brand, device_model, assigned_technician, created_by
        FROM public.service_orders WHERE id = ${orderId} LIMIT 1
      `;
      if (!order) return fail(set, 404, "Tiket tidak ditemukan");
      const targets = new Set<string>();
      if (order.assigned_technician) targets.add(order.assigned_technician);
      if (order.created_by && order.created_by !== user.id) targets.add(order.created_by);
      if (targets.size === 0) return { success: true, notified: 0 };
      const title = "⚠️ Pengingat Tiket Tertunda";
      const message = `Tiket #${order.ticket_number} (${order.device_brand || ""} ${order.device_model || ""}) belum di-update lebih dari 24 jam. Mohon segera ditindaklanjuti.`;
      for (const target of targets) {
        await sql`
          INSERT INTO public.notifications (id, user_id, title, message, order_id, target_url, is_read)
          VALUES (${randomUUID()}, ${target}, ${title}, ${message}, ${order.id}, ${`/dashboard/orders/${order.ticket_number}`}, FALSE)
        `;
      }
      return { success: true, notified: targets.size };
    }
    const userIds = Array.isArray(body?.user_ids) ? body.user_ids.filter((x: unknown) => typeof x === "string") : [];
    if (userIds.length === 0) return fail(set, 400, "Aksi notifikasi tidak didukung");
    const title = typeof body?.title === "string" && body.title ? body.title : "Notifikasi Baru";
    const message = typeof body?.message === "string" ? body.message : "";
    for (const uid of userIds) {
      await sql`
        INSERT INTO public.notifications (id, user_id, title, message, order_id, target_url, is_read)
        VALUES (${randomUUID()}, ${uid}, ${title}, ${message}, ${body?.order_id || null}, ${body?.target_url || null}, FALSE)
      `;
    }
    return { success: true, notified: userIds.length };
  } catch (err: any) {
    return fail(set, 500, errorMessage(err, "Gagal mengirim notifikasi"));
  }
}

export async function runStaleReminder(db: Db = sql as unknown as Db) {
  const statuses = ["Diagnosa", "Disetujui Pelanggan", "Menunggu Sparepart", "Perbaikan"];
  const rows = await db<
    { id: string; ticket_number: string; device_brand: string | null; device_model: string | null; status: string; assigned_technician: string | null; updated_at: string | Date }[]
  >`
    SELECT id, ticket_number, device_brand, device_model, status, assigned_technician, updated_at
    FROM public.service_orders
    WHERE status = ANY(${statuses}::public.service_status[])
      AND assigned_technician IS NOT NULL
      AND deleted_at IS NULL
  `;
  const nowMs = Date.now();
  const stale = rows.filter((ord) => {
    const limitMs = ord.status === "Menunggu Sparepart" ? 72 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    return ord.updated_at && nowMs - new Date(ord.updated_at).getTime() > limitMs;
  });
  if (stale.length === 0) return { ok: true, stale_tickets: 0, technicians_notified: 0, notifications_created: 0 };
  const groups = new Map<string, typeof stale>();
  for (const ord of stale) {
    if (!ord.assigned_technician) continue;
    const list = groups.get(ord.assigned_technician) || [];
    list.push(ord);
    groups.set(ord.assigned_technician, list);
  }
  let created = 0;
  for (const [techId, orders] of groups.entries()) {
    for (const ord of orders) {
      await db`
        INSERT INTO public.notifications (id, user_id, title, message, order_id, target_url, is_read)
        VALUES (
          ${randomUUID()}, ${techId}, '⚠️ Pengingat Tiket Tertunda',
          ${`Tiket #${ord.ticket_number} (${ord.device_brand || ""} ${ord.device_model || ""}) belum di-update lebih dari 24 jam.`},
          ${ord.id}, ${`/dashboard/orders/${ord.ticket_number}`}, FALSE
        )
      `;
      created++;
    }
  }
  return {
    ok: true,
    stale_tickets: stale.length,
    technicians_notified: groups.size,
    notifications_created: created,
  };
}

async function handleCronStaleReminder(request: Request, set: any) {
  const user = await getAuthUser(request);
  if (!user || !isApprovedStaff(user)) return fail(set, 401, "Sesi login tidak valid");
  try {
    return await runStaleReminder();
  } catch (err: any) {
    return fail(set, 500, errorMessage(err, "Gagal memproses reminder otomatis."));
  }
}

export const functionRoutes = new Elysia().post(
  "/api/v1/functions/:name",
  async ({ params, body, request, set }: any) => {
    const name = String(params.name || "");
    switch (name) {
      case "send-otp":
        return handleSendOtp(body || {}, request, set);
      case "create-service-order":
        return handleCreateServiceOrder(body || {}, request, set);
      case "notify-staff-update":
        return handleNotifyStaffUpdate(body || {}, request, set);
      case "cron-stale-reminder":
        return handleCronStaleReminder(request, set);
      default:
        return fail(set, 404, `Fungsi tidak ditemukan: ${name}`);
    }
  },
  { body: t.Any(), detail: { tags: ["Functions"], summary: "Server-side functions (OTP, ticket creation, notifications, stale reminder)" } }
);
