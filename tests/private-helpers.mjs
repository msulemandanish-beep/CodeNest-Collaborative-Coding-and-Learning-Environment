import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
export const base = "http://localhost:8787";
export const accounts = JSON.parse(await readFile("test-results/private-fixtures.local.json", "utf8"));
export async function openAccount(context, account) {
  const response = await context.request.post(base + "/api/v2/auth/password/login", {
    headers: { Origin: base },
    data: { email: account.email, password: account.password },
  });
  expect(response.status()).toBe(200);
  const page = await context.newPage();
  await page.goto(base + "/rooms");
  await expect(page.getByRole("heading", { name: /Welcome,/ })).toBeVisible({ timeout: 45000 });
  return page;
}
export async function post(context, path, data) {
  return context.request.post(base + "/api/v2" + path, { headers: { Origin: base }, data });
}
export async function plain(page) {
  const toggle = page.getByRole("button", { name: "Plain editor", exact: true });
  if (await toggle.isVisible()) {
    await toggle.click();
    await expect(page.locator(".cn-plain-code-area")).toBeVisible({ timeout: 15000 });
  }
  return page.locator(".cn-plain-code-area");
}
export async function skip(page) {
  await page.getByRole("button", { name: "Continue without AI" }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible({ timeout: 30000 });
}
