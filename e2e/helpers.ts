import { expect, type Page } from "@playwright/test";
import path from "node:path";

export const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL || "08harismu@gmail.com";
export const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD || "SuperSecret2027!!";
export const PUBLIC_URL = process.env.E2E_PUBLIC_URL || "http://localhost:8080";
export const ADMIN_URL = process.env.E2E_ADMIN_URL || "http://localhost:8081";
export const TEST_IMAGE = path.resolve(process.cwd(), "public/images/landing/guide-thermal.jpg");

export async function loginAsOwner(page: Page) {
  await page.goto(`${ADMIN_URL}/login`);
  await page.getByLabel(/Email atau Username/i).fill(OWNER_EMAIL);
  await page.getByLabel(/^Password$/i).fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: /^Login$/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
}

export function uniqueSuffix() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
