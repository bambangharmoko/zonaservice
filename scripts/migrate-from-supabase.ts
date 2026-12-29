#!/usr/bin/env bun
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * One-shot data migration: Supabase PostgreSQL + Storage -> self-hosted PostgreSQL + local uploads.
 *
 * Required env:
 *   SOURCE_DATABASE_URL  Supabase Postgres connection string (with auth schema access)
 *   TARGET_DATABASE_URL  Target PostgreSQL connection string (or DATABASE_URL)
 * Optional env:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  for downloading unit-photos & ads-banners
 *   UPLOAD_DIR (default ./uploads)
 * Flags:
 *   --replace   Truncate target public tables before importing
 *   --dry-run   Only report source row counts
 */
import postgres from "postgres";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const sourceUrl = process.env.SOURCE_DATABASE_URL;
const targetUrl = process.env.TARGET_DATABASE_URL || process.env.DATABASE_URL;
const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const uploadDir = process.env.UPLOAD_DIR || "./uploads";
const replace = process.argv.includes("--replace");
const dryRun = process.argv.includes("--dry-run");

if (!sourceUrl) {
  console.error("SOURCE_DATABASE_URL wajib diisi");
  process.exit(1);
}
if (!dryRun && !targetUrl) {
  console.error("TARGET_DATABASE_URL atau DATABASE_URL wajib diisi");
  process.exit(1);
}

// FK-safe insertion order (all client-relevant tables except removed AI/push/OTP tables)
const DATA_TABLES = [
  "profiles",
  "user_roles",
  "saved_customers",
  "finance_products",
  "finance_stock_logs",
  "finance_invoices",
  "finance_invoice_items",
  "finance_expenses",
  "finance_quotations",
  "finance_quotation_items",
  "finance_delivery_orders",
  "finance_settings",
  "finance_employees",
  "finance_payroll_entries",
  "public_ads",
  "service_orders",
  "service_updates",
  "service_photos",
  "internal_notes",
  "notifications",
  "public_service_updates",
];

const source = postgres(sourceUrl, { max: 3, onnotice: () => {} });
const target = dryRun ? null : postgres(targetUrl!, { max: 3, onnotice: () => {} });

const q = (name: string) => `"${name}"`;

async function getSourceUsers() {
  return source.unsafe(`
    SELECT
      id,
      email,
      COALESCE(raw_user_meta_data->>'username', '') AS username,
      encrypted_password AS password_hash,
      raw_user_meta_data,
      email_confirmed_at,
      created_at,
      updated_at
    FROM auth.users
  `);
}

async function insertRows(tx: any, table: string, rows: Record<string, any>[]) {
  if (rows.length === 0) return 0;
  const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const colSql = columns.map(q).join(", ");
  let count = 0;
  for (const row of rows) {
    const values = columns.map((c) => (row[c] === undefined ? null : row[c]));
    const placeholders = values.map((_, idx) => `$${idx + 1}`).join(", ");
    await tx.unsafe(`INSERT INTO public.${q(table)} (${colSql}) VALUES (${placeholders})`, values as any[]);
    count++;
  }
  return count;
}

async function listStorageObjects(bucket: string, prefix = ""): Promise<{ name: string; path: string }[]> {
  if (!supabaseUrl || !serviceKey) return [];
  const res = await fetch(`${supabaseUrl}/storage/v1/object/list/${bucket}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
    },
    body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } }),
  });
  if (!res.ok) throw new Error(`Storage list ${bucket}/${prefix} gagal: ${res.status} ${await res.text()}`);
  const items = (await res.json()) as any[];
  const out: { name: string; path: string }[] = [];
  for (const item of items || []) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.id === null || item.id === undefined) {
      out.push(...(await listStorageObjects(bucket, fullPath)));
    } else {
      out.push({ name: item.name, path: fullPath });
    }
  }
  return out;
}

async function downloadStorage() {
  if (!supabaseUrl || !serviceKey) {
    console.warn("[storage] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY kosong — unduh file secara manual jika bucket tidak kosong.");
    return 0;
  }
  let total = 0;
  for (const bucket of ["unit-photos", "ads-banners"]) {
    const objects = await listStorageObjects(bucket);
    for (const obj of objects) {
      const url = `${supabaseUrl}/storage/v1/object/public/${bucket}/${obj.path
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const res = await fetch(url, { headers: { apikey: serviceKey } });
      if (!res.ok) {
        console.warn(`[storage] Gagal unduh ${bucket}/${obj.path}: ${res.status}`);
        continue;
      }
      const dest = path.join(uploadDir, bucket, obj.path);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, Buffer.from(await res.arrayBuffer()));
      total++;
    }
  }
  return total;
}

async function main() {
  console.log("[migrate] Membaca data dari Supabase...");
  const users = await getSourceUsers();
  const sourceData: Record<string, Record<string, any>[]> = {};
  for (const table of DATA_TABLES) {
    sourceData[table] = (await source.unsafe(`SELECT * FROM public.${q(table)}`)) as any[];
  }
  console.log("[migrate] Sumber:", {
    users: users.length,
    ...Object.fromEntries(DATA_TABLES.map((t) => [t, sourceData[t].length])),
  });

  if (dryRun) {
    console.log("[migrate] Dry run selesai — tidak ada perubahan pada target.");
    return;
  }

  console.log("[migrate] Menulis ke target PostgreSQL...");
  await target!.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`;
    if (replace) {
      const allTables = ["users", "refresh_tokens", "otp_verifications", ...DATA_TABLES];
      await tx.unsafe(`TRUNCATE TABLE ${allTables.map((t) => `public.${q(t)}`).join(", ")} CASCADE`);
    }
    await insertRows(tx, "users", users as any[]);
    for (const table of DATA_TABLES) {
      // Avoid duplicate finance_settings default row seed conflict if not using --replace
      if (table === "finance_settings") {
        const existing = await tx`SELECT id FROM public.finance_settings`;
        const existingIds = new Set(existing.map((r: any) => r.id));
        const filtered = sourceData[table].filter((r) => !existingIds.has(r.id));
        await insertRows(tx, table, filtered);
      } else {
        await insertRows(tx, table, sourceData[table]);
      }
    }
    // Rewrite Supabase Storage public URLs to local /uploads paths.
    await tx`
      UPDATE public.service_photos
      SET photo_url = regexp_replace(photo_url, '^https?://[^/]+/storage/v1/object/public/unit-photos/', '/uploads/unit-photos/')
      WHERE photo_url LIKE '%/storage/v1/object/public/unit-photos/%'
    `;
    await tx`
      UPDATE public.public_ads
      SET image_url = regexp_replace(image_url, '^https?://[^/]+/storage/v1/object/public/ads-banners/', '/uploads/ads-banners/')
      WHERE image_url LIKE '%/storage/v1/object/public/ads-banners/%'
    `;
  });

  const downloads = await downloadStorage();
  console.log(`[migrate] Selesai. Users=${users.length}, storage files downloaded=${downloads}`);
}

try {
  await main();
} catch (err) {
  console.error("[migrate] Gagal:", err);
  process.exitCode = 1;
} finally {
  await source.end({ timeout: 5 });
  if (target) await target.end({ timeout: 5 });
}
