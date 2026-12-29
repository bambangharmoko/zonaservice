import { hasAnyRole, isApprovedStaff, type AuthUser, type StaffRole } from "./auth";

export type DbAction = "select" | "insert" | "update" | "delete" | "upsert";

export const ALLOWED_TABLES = new Set([
  "service_orders",
  "service_updates",
  "service_photos",
  "internal_notes",
  "saved_customers",
  "profiles",
  "user_roles",
  "notifications",
  "public_ads",
  "public_service_updates",
  "finance_products",
  "finance_stock_logs",
  "finance_invoices",
  "finance_invoice_items",
  "finance_expenses",
  "finance_quotations",
  "finance_quotation_items",
  "finance_settings",
  "finance_delivery_orders",
  "finance_employees",
  "finance_payroll_entries",
]);

const PUBLIC_READ_TABLES = new Set(["public_ads", "public_service_updates"]);
const FINANCE_ONLY_TABLES = new Set([
  "finance_employees",
  "finance_payroll_entries",
  "finance_invoices",
  "finance_invoice_items",
  "finance_expenses",
]);
const FINANCE_DELETE_TABLES = new Set(["finance_products", "finance_stock_logs"]);
const FINANCE_UPDATE_TABLES = new Set(["finance_stock_logs"]);
const ADS_WRITER_ROLES: StaffRole[] = ["owner", "admin", "finance"];

export class PermissionError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 403, code = "FORBIDDEN") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Enforces table-level RBAC replacing the removed RLS policies.
 * Returns extra mandatory filters the caller must apply.
 */
export function assertTablePermission(
  user: AuthUser | null,
  table: string,
  action: DbAction
): { forceUserId?: string; forceProfileId?: string; forceActiveOnly?: boolean } {
  if (!ALLOWED_TABLES.has(table)) {
    throw new PermissionError(`Tabel tidak diizinkan: ${table}`, 403, "TABLE_FORBIDDEN");
  }

  if (!user) {
    if (action === "select" && PUBLIC_READ_TABLES.has(table)) {
      return { forceActiveOnly: table === "public_ads" };
    }
    throw new PermissionError("Sesi login tidak ditemukan", 401, "UNAUTHENTICATED");
  }

  if (!isApprovedStaff(user)) {
    // Pending/unapproved users may still read their own profile/roles so the login
    // flow can display the correct "waiting for Owner approval" message.
    if (action === "select" && table === "profiles") return { forceProfileId: user.id };
    if (action === "select" && table === "user_roles") return { forceUserId: user.id };
    throw new PermissionError("Akun belum disetujui atau tidak memiliki role staf aktif", 403, "NOT_APPROVED_STAFF");
  }

  if (FINANCE_ONLY_TABLES.has(table) && !hasAnyRole(user, ["owner", "finance"])) {
    throw new PermissionError("Hanya Owner/Finance yang dapat mengakses data ini", 403, "FINANCE_ONLY");
  }

  if (table === "public_ads" && action !== "select" && !hasAnyRole(user, ADS_WRITER_ROLES)) {
    throw new PermissionError("Hanya Owner/Admin/Finance yang dapat mengelola iklan", 403, "ADS_FORBIDDEN");
  }

  if (table === "public_service_updates" && action !== "select") {
    throw new PermissionError("Tabel update publik hanya dapat diubah oleh sistem", 403, "READ_ONLY_TABLE");
  }

  if (table === "user_roles" && action !== "select" && !hasAnyRole(user, ["owner"])) {
    throw new PermissionError("Hanya Owner yang dapat mengubah role pengguna", 403, "OWNER_ONLY");
  }

  if (action === "delete") {
    if (table === "service_orders" || table === "internal_notes") {
      if (!hasAnyRole(user, ["owner"])) {
        throw new PermissionError("Hanya Owner yang dapat menghapus data ini", 403, "OWNER_ONLY");
      }
    }
    if (table === "profiles" && !hasAnyRole(user, ["owner"])) {
      throw new PermissionError("Hanya Owner yang dapat menghapus profil", 403, "OWNER_ONLY");
    }
    if (FINANCE_DELETE_TABLES.has(table) && !hasAnyRole(user, ["owner", "finance"])) {
      throw new PermissionError("Hanya Owner/Finance yang dapat menghapus data ini", 403, "FINANCE_ONLY");
    }
  }

  if (action === "update" && FINANCE_UPDATE_TABLES.has(table) && !hasAnyRole(user, ["owner", "finance"])) {
    throw new PermissionError("Hanya Owner/Finance yang dapat mengubah data ini", 403, "FINANCE_ONLY");
  }

  if (table === "profiles" && action === "insert") {
    throw new PermissionError("Profil dibuat melalui proses registrasi", 403, "FORBIDDEN");
  }

  if (table === "notifications") {
    // Users can only read/update/delete their own notifications.
    if (action !== "insert") return { forceUserId: user.id };
    return {};
  }

  if (table === "profiles" && action === "update" && !hasAnyRole(user, ["owner"])) {
    return { forceUserId: user.id };
  }

  return {};
}
