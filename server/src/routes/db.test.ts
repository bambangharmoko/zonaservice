import { describe, expect, test } from "bun:test";
import { buildWhereSql, QueryError } from "./db";

describe("db query builder", () => {
  test("builds parameterized filters for equality and in", () => {
    const params: unknown[] = [];
    const where = buildWhereSql(
      [
        { column: "status", op: "eq", value: "Perbaikan" },
        { column: "id", op: "in", value: ["a", "b"] },
      ],
      params
    );
    expect(where).toBe('WHERE "status" = $1 AND "id" IN ($2, $3)');
    expect(params).toEqual(["Perbaikan", "a", "b"]);
  });

  test("supports null checks, not null and jsonb contains", () => {
    const params: unknown[] = [];
    const where = buildWhereSql(
      [
        { column: "deleted_at", op: "is", value: null },
        { column: "warranty_expiry", op: "not_is", value: null },
        { column: "unit_checks", op: "contains", value: { _is_linked_customer: true } },
      ],
      params
    );
    expect(where).toContain('"deleted_at" IS NULL');
    expect(where).toContain('"warranty_expiry" IS NOT NULL');
    expect(where).toContain('"unit_checks"::jsonb @> $1::jsonb');
    expect(params).toEqual([{ _is_linked_customer: true }]);
  });

  test("parses or expressions into grouped conditions", () => {
    const params: unknown[] = [];
    const where = buildWhereSql(
      [{ or: "ticket_number.ilike.%abc%,customer_name.ilike.%abc%" }],
      params
    );
    expect(where).toBe('WHERE ("ticket_number" ILIKE $1 OR "customer_name" ILIKE $2)');
    expect(params).toEqual(["%abc%", "%abc%"]);
  });

  test("applies forced filters and active-only public ads", () => {
    const params: unknown[] = [];
    const where = buildWhereSql([], params, { forceUserId: "u1", forceActiveOnly: true });
    expect(where).toBe('WHERE "user_id" = $1 AND "is_active" = TRUE');
    expect(params).toEqual(["u1"]);
  });

  test("rejects SQL injection in identifiers and unknown operators", () => {
    expect(() =>
      buildWhereSql([{ column: 'status"; DROP TABLE users; --', op: "eq", value: "x" }], [])
    ).toThrow(QueryError);
    expect(() => buildWhereSql([{ column: "status", op: "drop", value: "x" }], [])).toThrow(QueryError);
  });

  test("empty in list evaluates false and empty filters produce empty where", () => {
    const params: unknown[] = [];
    expect(buildWhereSql([{ column: "id", op: "in", value: [] }], params)).toBe("WHERE FALSE");
    expect(buildWhereSql([], params)).toBe("");
  });
});
