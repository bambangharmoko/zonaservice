import { describe, expect, test } from "bun:test";
import { detectImageFormat, mimeForImageFormat } from "./imageValidation";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("imageValidation.detectImageFormat", () => {
  test("detects JPEG, PNG, and WebP from actual magic bytes", () => {
    expect(detectImageFormat(jpeg)).toBe("jpg");
    expect(detectImageFormat(png)).toBe("png");
    expect(detectImageFormat(webp)).toBe("webp");
    expect(mimeForImageFormat("jpg")).toBe("image/jpeg");
    expect(mimeForImageFormat("png")).toBe("image/png");
    expect(mimeForImageFormat("webp")).toBe("image/webp");
  });

  test("rejects non-image content and truncated payloads", () => {
    expect(detectImageFormat(new TextEncoder().encode("<html>not an image</html>"))).toBeNull();
    expect(detectImageFormat(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectImageFormat(new Uint8Array())).toBeNull();
  });
});
