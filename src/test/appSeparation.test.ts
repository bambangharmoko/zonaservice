import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { getAdminUrl } from "@/lib/appUrls";

describe("public site and admin dashboard separation", () => {
  it("derives the admin dashboard origin/port from the public origin", () => {
    expect(getAdminUrl("/login")).toBe("http://localhost:8081/login");
    expect(getAdminUrl("dashboard/orders")).toBe("http://localhost:8081/dashboard/orders");
  });

  it("public app has no admin routes and redirects staff-only URLs to the admin origin", () => {
    const publicApp = fs.readFileSync(path.resolve(process.cwd(), "src/apps/PublicApp.tsx"), "utf8");
    expect(publicApp).toContain("<Index />");
    expect(publicApp).toContain("<Track />");
    expect(publicApp).not.toContain("pages/Dashboard");
    expect(publicApp).not.toContain("pages/Login");
    expect(publicApp).toContain('path="/dashboard/*" element={<AdminRedirect />}');
    expect(publicApp).toContain('path="/login" element={<AdminRedirect />}');
  });

  it("admin app protects dashboard routes and does not mount the public landing page", () => {
    const adminApp = fs.readFileSync(path.resolve(process.cwd(), "src/apps/AdminApp.tsx"), "utf8");
    expect(adminApp).toContain("<ProtectedRoute>");
    expect(adminApp).toContain('path="/login" element={<Login />}');
    expect(adminApp).toContain('path="/dashboard/orders"');
    expect(adminApp).not.toContain("pages/Index");
    expect(adminApp).not.toContain("pages/Track");
  });

  it("Caddyfile serves guest app on 8088 and admin app on 8089 with API proxy", () => {
    const caddy = fs.readFileSync(path.resolve(process.cwd(), "Caddyfile"), "utf8");
    expect(caddy).toContain(":8088");
    expect(caddy).toContain(":8089");
    expect(caddy).toMatch(/:8088[\s\S]*try_files \{path\} \/index\.html/);
    expect(caddy).toMatch(/:8089[\s\S]*try_files \{path\} \/admin\.html/);
    expect(caddy).toContain("reverse_proxy api:3001");
  });

  it("Vite builds both index.html and admin.html entries", () => {
    const viteConfig = fs.readFileSync(path.resolve(process.cwd(), "vite.config.ts"), "utf8");
    expect(viteConfig).toContain('path.resolve(__dirname, "index.html")');
    expect(viteConfig).toContain('path.resolve(__dirname, "admin.html")');
  });
});
