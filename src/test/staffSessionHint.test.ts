import { beforeEach, describe, expect, it } from "vitest";
import {
  clearStaffSessionHintCookie,
  hasStaffSessionHintCookie,
  setStaffSessionHintCookie,
  STAFF_SESSION_HINT_COOKIE,
} from "@/lib/staffSessionHint";

describe("staff session hint cookie", () => {
  beforeEach(() => {
    document.cookie = `${STAFF_SESSION_HINT_COOKIE}=; Max-Age=0; Path=/`;
  });

  it("sets a readable non-sensitive marker cookie and clears it on logout", () => {
    expect(hasStaffSessionHintCookie()).toBe(false);
    setStaffSessionHintCookie();
    expect(hasStaffSessionHintCookie()).toBe(true);
    expect(document.cookie).toContain(`${STAFF_SESSION_HINT_COOKIE}=1`);
    expect(document.cookie).not.toContain("access_token");
    clearStaffSessionHintCookie();
    expect(hasStaffSessionHintCookie()).toBe(false);
  });
});
