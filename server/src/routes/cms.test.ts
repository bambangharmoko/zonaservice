import { describe, expect, test } from "bun:test";
import {
  estimateReadingMinutes,
  isValidUuid,
  sanitizeCmsHtml,
  sanitizeCmsUrl,
  sanitizeFolderName,
  slugify,
  validatePublishLifecycle,
} from "../cmsSanitize";
import { cmsRoutes } from "./cms";

describe("cmsSanitize helpers", () => {
  test("slugify normalizes accents, spaces, and punctuation", () => {
    expect(slugify("Kapan Ganti Thermal Paste? (2026!)")).toBe("kapan-ganti-thermal-paste-2026");
    expect(slugify("   Café & Laptop   ")).toBe("cafe-laptop");
    expect(slugify("---")).toBe("");
  });

  test("sanitizeCmsUrl allows safe schemes and blocks javascript/data/vbscript", () => {
    expect(sanitizeCmsUrl("https://wa.me/6285117081297")).toBe("https://wa.me/6285117081297");
    expect(sanitizeCmsUrl("/blog/tips-laptop")).toBe("/blog/tips-laptop");
    expect(sanitizeCmsUrl("#faq")).toBe("#faq");
    expect(sanitizeCmsUrl("mailto:test@example.com")).toBe("mailto:test@example.com");
    expect(sanitizeCmsUrl("tel:+6285117081297")).toBe("tel:+6285117081297");
    expect(sanitizeCmsUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeCmsUrl("vbscript:msgbox(1)")).toBe("");
    expect(sanitizeCmsUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(sanitizeCmsUrl("//evil.example.com")).toBe("");
  });

  test("sanitizeCmsHtml strips nested dangerous tags, formaction, srcdoc, and unsafe links", () => {
    const dirty =
      '<p onclick="alert(1)">Aman</p><scr<script>ipt>alert("xss")</script></script><button formaction="javascript:evil()">B</button><iframe srcdoc="<script>x</script>"></iframe><a href="javascript:evil()">Klik</a><a href="https://zonaservice.id">OK</a><img src="onerror=bad" srcset="https://evil.test/x.png 2x" onerror="alert(2)">';
    const clean = sanitizeCmsHtml(dirty);
    expect(clean).toContain("<p>Aman</p>");
    expect(clean).toContain('<a href="https://zonaservice.id">OK</a>');
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<button");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("formaction");
    expect(clean).not.toContain("srcdoc");
    expect(clean).not.toContain("srcset");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
  });

  test("estimateReadingMinutes calculates minimum 1 minute and scales by 200 wpm", () => {
    expect(estimateReadingMinutes("")).toBe(1);
    expect(estimateReadingMinutes("<p>Halo dunia</p>")).toBe(1);
    const words450 = Array.from({ length: 450 }, () => "servis").join(" ");
    expect(estimateReadingMinutes(`<p>${words450}</p>`)).toBe(3);
  });

  test("validatePublishLifecycle enforces scheduled published_at and auto-stamps published", () => {
    const missingDate = validatePublishLifecycle("scheduled", null);
    expect(missingDate.ok).toBe(false);

    const invalidDate = validatePublishLifecycle("scheduled", "not-a-date");
    expect(invalidDate.ok).toBe(false);

    const scheduled = validatePublishLifecycle("scheduled", "2026-12-30T10:00:00Z");
    expect(scheduled.ok).toBe(true);
    if (scheduled.ok) {
      expect(scheduled.value.status).toBe("scheduled");
      expect(scheduled.value.publishedAt).toBe("2026-12-30T10:00:00.000Z");
    }

    const published = validatePublishLifecycle("published", null);
    expect(published.ok).toBe(true);
    if (published.ok) {
      expect(published.value.status).toBe("published");
      expect(published.value.publishedAt).not.toBeNull();
    }

    const badStatus = validatePublishLifecycle("unknown", null);
    expect(badStatus.ok).toBe(false);
  });

  test("isValidUuid and sanitizeFolderName validate inputs safely", () => {
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(sanitizeFolderName("../../etc/passwd")).toBe("etcpasswd");
    expect(sanitizeFolderName("Landing_2026")).toBe("landing_2026");
    expect(sanitizeFolderName("")).toBe("general");
  });
});

describe("cmsRoutes auth guard", () => {
  test("returns 401 UNAUTHENTICATED (not FORBIDDEN) when calling admin endpoints without token", async () => {
    const mediaForm = new FormData();
    mediaForm.append(
      "file",
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "test.png", {
        type: "image/png",
      })
    );
    const endpoints = [
      new Request("http://localhost/api/v1/cms/admin/overview"),
      new Request("http://localhost/api/v1/cms/admin/settings/landing_settings"),
      new Request("http://localhost/api/v1/cms/admin/landing-items"),
      new Request("http://localhost/api/v1/cms/admin/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "landing_items", ids: [] }),
      }),
      new Request("http://localhost/api/v1/cms/admin/blog/posts"),
      new Request("http://localhost/api/v1/cms/admin/media"),
      new Request("http://localhost/api/v1/cms/admin/media", {
        method: "POST",
        body: mediaForm,
      }),
      new Request("http://localhost/api/v1/cms/admin/revisions/550e8400-e29b-41d4-a716-446655440000"),
    ];

    for (const req of endpoints) {
      const res = await cmsRoutes.handle(req);
      expect(res.status).toBe(401);
      const body = (await res.json()) as { data: null; error: { code: string; status: number } };
      expect(body.data).toBeNull();
      expect(body.error.code).toBe("UNAUTHENTICATED");
      expect(body.error.status).toBe(401);
    }
  });
});
