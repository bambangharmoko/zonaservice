import { describe, expect, test } from "bun:test";
import { buildSitemapXml, escapeXml } from "./seo";

describe("SEO sitemap builder", () => {
  test("includes landing, blog list, and published posts with escaped URLs", () => {
    const xml = buildSitemapXml(
      [
        { slug: "tips-thermal-paste", updated_at: "2026-12-29T00:00:00.000Z" },
        { slug: "a&b<script>", updated_at: "not-a-date" },
      ],
      "https://zonaservice.id/"
    );
    expect(xml).toContain("<loc>https://zonaservice.id/</loc>");
    expect(xml).toContain("<loc>https://zonaservice.id/blog</loc>");
    expect(xml).toContain("<loc>https://zonaservice.id/blog/tips-thermal-paste</loc>");
    expect(xml).toContain("<lastmod>2026-12-29T00:00:00.000Z</lastmod>");
    expect(xml).toContain("a%26b%3Cscript%3E");
    expect(xml).not.toContain("not-a-date");
  });

  test("escapeXml handles XML special characters", () => {
    expect(escapeXml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;");
  });
});
