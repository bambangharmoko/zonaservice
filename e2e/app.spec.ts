import { test, expect } from "@playwright/test";
import {
  ADMIN_URL,
  PUBLIC_URL,
  TEST_IMAGE,
  loginAsOwner,
  uniqueSuffix,
} from "./helpers";

test.describe("ZONTRA end-to-end smoke", () => {
  test("public landing page renders CMS content, blog list, SEO meta and sitemap", async ({ page }) => {
    await page.goto(`${PUBLIC_URL}/`);
    await expect(
      page.getByRole("heading", { name: /Lacak progres servis unit/i })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Lacak Service$/i }).first()).toBeVisible();

    // SEO: title, description, canonical, Open Graph, JSON-LD
    await expect(page).toHaveTitle(/Servis Laptop.*Balikpapan/i);
    const desc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(desc || "").toMatch(/Zona Service Balikpapan/i);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical || "").toMatch(new RegExp(`^${PUBLIC_URL}/?$`));
    const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(ogImage || "").toContain("/images/landing/");
    const ldRaw = await page.locator("script#seo-jsonld").textContent();
    expect(ldRaw || "").toContain("LocalBusiness");
    expect(ldRaw || "").toContain("WebSite");

    await page.goto(`${PUBLIC_URL}/blog`);
    await expect(
      page.getByRole("heading", { name: /Tips, Panduan & Berita Zona Service/i })
    ).toBeVisible();
    await expect(page).toHaveTitle(/Blog.*Zona Service/i);
    const canonicalBlog = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonicalBlog || "").toMatch(/\/blog$/);

    const sitemapRes = await page.request.get(`${PUBLIC_URL}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toContain("<urlset");
    expect(sitemapText).toContain("/blog");
  });

  test("owner can login and create a new staff account via Kelola User", async ({ page }) => {
    const suffix = uniqueSuffix();
    const fullName = `E2E Staff ${suffix}`;
    const username = `e2e_${suffix}`;
    const email = `e2e_${suffix}@zonaservice.test`;

    await loginAsOwner(page);
    await page.goto(`${ADMIN_URL}/dashboard/users`);
    await expect(page.getByRole("heading", { name: /Kelola User/i })).toBeVisible();

    await page.getByRole("button", { name: /Tambah User/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nama Lengkap").fill(fullName);
    await dialog.getByLabel("Username").fill(username);
    await dialog.getByLabel("Email").fill(email);
    await dialog.getByLabel("Password").fill("Password123!");
    await dialog.getByRole("button", { name: /Buat Akun/i }).click();

    await expect(page.getByText(/berhasil dibuat/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(fullName, { exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test("owner can create a service order with photo upload and customer can track it publicly", async ({ page, context }) => {
    const suffix = uniqueSuffix();
    const customerName = `E2E Customer ${suffix}`;
    const customerPhone = `0812${Date.now().toString().slice(-8)}`;

    await loginAsOwner(page);
    await page.goto(`${ADMIN_URL}/dashboard/orders/create`);
    await expect(page.getByRole("heading", { name: /Buat Pesanan/i })).toBeVisible();

    // Step 1 — service type
    await page.getByText("Non Garansi", { exact: true }).click();
    await page.getByRole("button", { name: /^Lanjut/i }).click();

    // Step 2 — customer
    await expect(page.getByText(/Step 2 — Kontak Pelanggan/i)).toBeVisible();
    await page.getByText("Nama *", { exact: true }).locator("..").locator("input").fill(customerName);
    await page.getByText("No HP *", { exact: true }).locator("..").locator("input").fill(customerPhone);
    await page.getByRole("button", { name: /^Lanjut/i }).click();

    // Step 3 — device
    await expect(page.getByText(/Step 3 — Detail Unit/i)).toBeVisible();
    await page.getByRole("combobox").first().click();
    await page.getByRole("option", { name: "Laptop", exact: true }).click();
    await page.getByText("Merk *", { exact: true }).locator("..").locator("input").fill("ASUS");
    await page.getByText("Tipe/Model *", { exact: true }).locator("..").locator("input").fill("VivoBook E2E");
    await page.getByRole("button", { name: /^Lanjut/i }).click();

    // Step 4 — condition, damage, photos
    await expect(page.getByText(/Step 4 — Kondisi Unit/i)).toBeVisible();
    await page.getByRole("combobox").first().click();
    await page.getByText("Bluescreen", { exact: true }).click();
    await page.keyboard.press("Escape");
    await page
      .getByPlaceholder(/Tuliskan detail keluhan konsumen/i)
      .fill("Laptop sering bluescreen saat booting (E2E)");
    await page.getByPlaceholder("Charger, tas, dll").fill("Charger original");

    const galleryInputs = page.locator('input[type="file"]:not([capture])');
    await expect(galleryInputs).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await galleryInputs.nth(i).setInputFiles(TEST_IMAGE);
    }
    await expect(page.locator('img[alt="Atas"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('img[alt="Bawah"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('img[alt="Kondisi Terbuka"]')).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /^Lanjut/i }).click();

    // Step 5 — submit
    await expect(page.getByText(/Step 5 — Preview/i)).toBeVisible();
    await page.getByRole("button", { name: /Buat Tiket Servis/i }).click();

    await expect(page).toHaveURL(/\/dashboard\/orders\/(?!create$)[A-Z0-9]+$/i, { timeout: 60_000 });
    const ticketNumber = page.url().split("/").pop()!.toUpperCase();
    expect(ticketNumber.length).toBeGreaterThan(2);
    await expect(page.getByText(ticketNumber).first()).toBeVisible({ timeout: 20_000 });

    // Public tracking page in a fresh browser context (guest, no staff session)
    const guestPage = await context.newPage();
    await guestPage.goto(`${PUBLIC_URL}/track/${ticketNumber}`);
    await expect(guestPage.getByText(customerName).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(guestPage.getByText(ticketNumber).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    await guestPage.close();
  });

  test("owner can create and publish a CMS blog post and guest can read it", async ({ page }) => {
    const suffix = uniqueSuffix();
    const title = `E2E Panduan Servis ${suffix}`;
    const content = `Konten artikel end-to-end ${suffix}`;

    await loginAsOwner(page);
    await page.goto(`${ADMIN_URL}/dashboard/cms/blog`);
    await page.getByRole("button", { name: /Artikel Baru/i }).click();
    await expect(page.getByLabel("Judul Artikel")).toBeVisible();

    await page.getByLabel("Judul Artikel").fill(title);
    await page.getByLabel("Ringkasan Singkat (Excerpt)").fill(`Ringkasan ${title}`);
    await page.locator(".ProseMirror").fill(content);

    await page.getByRole("combobox").filter({ hasText: /Draft/i }).first().click();
    await page.getByRole("option", { name: /Published \(Tayang\)/i }).click();
    await page.getByRole("button", { name: /^Simpan$/i }).click();

    await expect(page).toHaveURL(/\/dashboard\/cms\/blog\/[0-9a-f-]{36}/i, { timeout: 30_000 });

    const guestPage = await page.context().newPage();
    await guestPage.goto(`${PUBLIC_URL}/blog`);
    await expect(guestPage.getByText(title).first()).toBeVisible({ timeout: 20_000 });
    await guestPage.getByText(title).first().click();
    await expect(guestPage).toHaveURL(/\/blog\/e2e-panduan-servis-/i);
    await expect(guestPage.getByText(content)).toBeVisible({ timeout: 20_000 });

    // SEO for published article
    await expect(guestPage).toHaveTitle(new RegExp(title, "i"));
    const articleLdRaw = await guestPage.locator("script#seo-jsonld").textContent();
    expect(articleLdRaw || "").toContain("BlogPosting");
    expect(articleLdRaw || "").toContain("BreadcrumbList");
    const articleCanonical = await guestPage.locator('link[rel="canonical"]').getAttribute("href");
    expect(articleCanonical || "").toContain("/blog/e2e-panduan-servis-");
    expect(await guestPage.locator('meta[property="og:type"]').getAttribute("content")).toBe("article");
    await guestPage.close();
  });

  test("owner can upload a cropped image to CMS media library and it serves publicly", async ({ page }) => {
    await loginAsOwner(page);
    await page.goto(`${ADMIN_URL}/dashboard/cms/media`);
    await page.getByRole("button", { name: /Upload & Crop WebP/i }).click();

    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles(TEST_IMAGE);
    const saveBtn = dialog.getByRole("button", { name: /Crop & Simpan WebP/i });
    await expect(saveBtn).toBeEnabled({ timeout: 20_000 });
    await saveBtn.click();

    await expect(page.getByText(/Gambar terunggah/i)).toBeVisible({ timeout: 40_000 });
    const uploadedImage = page.locator('img[src*="/uploads/cms-media/"]').first();
    await expect(uploadedImage).toBeVisible({ timeout: 20_000 });
    const src = (await uploadedImage.getAttribute("src")) || "";
    expect(src).toContain("/uploads/cms-media/");

    const imageUrl = src.startsWith("http") ? src : `${ADMIN_URL}${src}`;
    const response = await page.request.get(imageUrl);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/^image\/(webp|png|jpeg)/);
  });
});
