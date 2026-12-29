import { describe, expect, test } from "bun:test";
import { canCallRpc } from "./rpc";

describe("public RPC whitelist", () => {
  test("allows the public order search and detail RPCs without authentication", () => {
    expect(canCallRpc(null, "get_public_orders_by_search")).toEqual({ ok: true });
    expect(canCallRpc(null, "get_public_orders_by_phone")).toEqual({ ok: true });
    expect(canCallRpc(null, "get_public_order_by_ticket")).toEqual({ ok: true });
    expect(canCallRpc(null, "get_public_updates_by_ticket")).toEqual({ ok: true });
    expect(canCallRpc(null, "get_public_photos_by_ticket")).toEqual({ ok: true });
  });

  test("still rejects non-public RPCs for anonymous callers", () => {
    expect(canCallRpc(null, "search_customers")).toMatchObject({ ok: false, status: 401 });
    expect(canCallRpc(null, "get_staff_identities")).toMatchObject({ ok: false, status: 401 });
  });
});
