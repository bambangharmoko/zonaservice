import { describe, expect, test } from "bun:test";
import { assertTablePermission, PermissionError } from "./permissions";
import type { AuthUser, StaffRole } from "./auth";

const makeUser = (roles: StaffRole[], isApproved = true, id = "user-1"): AuthUser => ({
  id,
  email: "staff@test.local",
  username: "staff",
  roles,
  isApproved,
});

describe("table permissions (RBAC replacing RLS)", () => {
  test("anonymous users can only read public tables", () => {
    expect(assertTablePermission(null, "public_ads", "select")).toEqual({ forceActiveOnly: true });
    expect(assertTablePermission(null, "public_service_updates", "select")).toEqual({ forceActiveOnly: false });
    expect(() => assertTablePermission(null, "service_orders", "select")).toThrow(PermissionError);
    expect(() => assertTablePermission(null, "public_ads", "insert")).toThrow(PermissionError);
  });

  test("pending/unapproved users can only read their own profile/roles", () => {
    const pending = makeUser(["pending"], false, "pending-1");
    expect(assertTablePermission(pending, "profiles", "select")).toEqual({ forceProfileId: "pending-1" });
    expect(assertTablePermission(pending, "user_roles", "select")).toEqual({ forceUserId: "pending-1" });
    expect(() => assertTablePermission(pending, "service_orders", "select")).toThrow(PermissionError);
  });

  test("notifications are forced to the current user", () => {
    const tech = makeUser(["technician"], true, "tech-1");
    expect(assertTablePermission(tech, "notifications", "select")).toEqual({ forceUserId: "tech-1" });
    expect(assertTablePermission(tech, "notifications", "update")).toEqual({ forceUserId: "tech-1" });
    expect(assertTablePermission(tech, "notifications", "delete")).toEqual({ forceUserId: "tech-1" });
  });

  test("owner-only tables and role mutations are protected", () => {
    const admin = makeUser(["admin"]);
    const owner = makeUser(["owner"]);
    const finance = makeUser(["finance"]);
    expect(() => assertTablePermission(admin, "user_roles", "update")).toThrow(PermissionError);
    expect(() => assertTablePermission(admin, "service_orders", "delete")).toThrow(PermissionError);
    expect(assertTablePermission(owner, "service_orders", "delete")).toEqual({});
    expect(() => assertTablePermission(tech(), "finance_employees", "select")).toThrow(PermissionError);
    expect(assertTablePermission(finance, "finance_employees", "select")).toEqual({});
  });

  test("finance invoices/expenses/employees are owner/finance only, stock log updates too", () => {
    expect(() => assertTablePermission(makeUser(["admin"]), "finance_invoices", "insert")).toThrow(PermissionError);
    expect(() => assertTablePermission(makeUser(["technician"]), "finance_expenses", "select")).toThrow(PermissionError);
    expect(assertTablePermission(makeUser(["finance"]), "finance_invoices", "insert")).toEqual({});
    expect(() => assertTablePermission(makeUser(["technician"]), "finance_stock_logs", "update")).toThrow(PermissionError);
    expect(assertTablePermission(makeUser(["technician"]), "finance_stock_logs", "insert")).toEqual({});
  });

  test("public ads writes only allowed for owner/admin/finance", () => {
    expect(assertTablePermission(makeUser(["admin"]), "public_ads", "insert")).toEqual({});
    expect(() => assertTablePermission(makeUser(["technician"]), "public_ads", "insert")).toThrow(PermissionError);
  });

  test("profile updates are restricted to self for non-owners", () => {
    expect(assertTablePermission(makeUser(["technician"], true, "u2"), "profiles", "update")).toEqual({
      forceUserId: "u2",
    });
    expect(assertTablePermission(makeUser(["owner"], true, "owner1"), "profiles", "update")).toEqual({});
  });

  test("unknown tables are denied", () => {
    expect(() => assertTablePermission(makeUser(["owner"]), "users", "select")).toThrow(PermissionError);
  });
});

function tech() {
  return makeUser(["technician"]);
}
