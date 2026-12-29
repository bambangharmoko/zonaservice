import { describe, expect, test } from "bun:test";
import {
  lengthError,
  MAX_CONTENT_LEN,
  MAX_META_BYTES,
  MAX_TITLE_LEN,
} from "./cmsValidation";

describe("cmsValidation.lengthError", () => {
  test("accepts undefined/null and values exactly at the limit", () => {
    expect(lengthError(undefined, MAX_TITLE_LEN, "judul")).toBeNull();
    expect(lengthError(null, MAX_TITLE_LEN, "judul")).toBeNull();
    expect(lengthError("a".repeat(MAX_TITLE_LEN), MAX_TITLE_LEN, "judul")).toBeNull();
  });

  test("rejects values one character over the limit with field-specific message", () => {
    expect(lengthError("a".repeat(MAX_TITLE_LEN + 1), MAX_TITLE_LEN, "judul")).toBe(
      `judul maksimal ${MAX_TITLE_LEN} karakter`
    );
    expect(lengthError("a".repeat(MAX_CONTENT_LEN + 1), MAX_CONTENT_LEN, "content_html")).toBe(
      `content_html maksimal ${MAX_CONTENT_LEN} karakter`
    );
  });

  test("measures object fields by serialized JSON size", () => {
    const metaAtLimit = { value: "x".repeat(MAX_META_BYTES - 12) };
    expect(lengthError(metaAtLimit, MAX_META_BYTES, "meta")).toBeNull();
    const metaTooLarge = { value: "x".repeat(MAX_META_BYTES + 1) };
    expect(lengthError(metaTooLarge, MAX_META_BYTES, "meta")).toBe(
      `meta maksimal ${MAX_META_BYTES} karakter`
    );
  });
});
